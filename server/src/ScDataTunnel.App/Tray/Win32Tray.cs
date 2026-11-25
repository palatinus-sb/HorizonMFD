using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Serilog;

namespace ScDataTunnel.App.Tray;

/// <summary>
/// A notification-area icon with a native popup menu, on plain Win32 (<c>Shell_NotifyIconW</c>,
/// <c>TrackPopupMenuEx</c>). It owns a hidden window, which receives the icon's mouse events,
/// timers and work posted from other threads, and runs the message loop. No app logic here: see
/// <see cref="TrayApp"/>. One instance per process.
/// </summary>
[SupportedOSPlatform("windows")]
internal sealed unsafe partial class Win32Tray : IDisposable
{
    private const string ClassName = "sc-data-tunnel.tray";
    private const uint IconId = 1;
    private const uint CallbackMessage = WmApp + 1;
    private const uint PostedWorkMessage = WmApp + 2;

    private static Win32Tray? s_instance;

    private readonly ConcurrentQueue<Action> _posted = new();
    private readonly Dictionary<nint, Action> _timers = [];
    private readonly Dictionary<string, nint> _icons = new(StringComparer.OrdinalIgnoreCase);
    private readonly uint _taskbarCreated;
    private readonly nint _classNamePtr;
    private nint _hwnd;
    private nint _icon;
    private string _tooltip = "";
    private bool _iconAdded;
    private bool _disposed;
    private nint _nextTimerId = 1;

    /// <summary>The icon is in the notification area (Shell_NotifyIcon accepted it).</summary>
    public bool IsIconShown => _iconAdded;

    /// <summary>Left click (or Enter / Space on the focused icon).</summary>
    public event Action? Activated;

    /// <summary>Asked for the menu on every right click, so it always reflects the current state.</summary>
    public Func<IReadOnlyList<TrayMenuItem>>? MenuProvider { get; set; }

    public Win32Tray()
    {
        if (s_instance is not null) throw new InvalidOperationException("Only one tray icon per process.");
        s_instance = this;

        var module = GetModuleHandleW(null);
        _classNamePtr = Marshal.StringToHGlobalUni(ClassName);
        var wc = new WNDCLASSEXW
        {
            cbSize = (uint)sizeof(WNDCLASSEXW),
            lpfnWndProc = (nint)(delegate* unmanaged<nint, uint, nint, nint, nint>)&WndProc,
            hInstance = module,
            lpszClassName = _classNamePtr,
        };
        if (RegisterClassExW(&wc) == 0 && Marshal.GetLastPInvokeError() != ErrorClassAlreadyExists)
        {
            Cleanup();
            throw new InvalidOperationException($"RegisterClassEx failed ({Marshal.GetLastPInvokeError()}).");
        }
        // A hidden top-level window, not a message-only one: only top-level windows get the
        // TaskbarCreated broadcast, and the menu needs a window that can take the foreground.
        _hwnd = CreateWindowExW(WsExToolWindow, ClassName, "sc-data-tunnel", 0, 0, 0, 0, 0, 0, 0, module, 0);
        if (_hwnd == 0)
        {
            var error = Marshal.GetLastPInvokeError();
            Cleanup();
            throw new InvalidOperationException($"CreateWindowEx failed ({error}).");
        }
        _taskbarCreated = RegisterWindowMessageW("TaskbarCreated");
    }

    /// <summary>Shows or updates the icon. <paramref name="icoPath"/> is loaded once and cached.</summary>
    public void SetIcon(string icoPath)
    {
        if (!_icons.TryGetValue(icoPath, out var icon))
        {
            icon = LoadImageW(0, icoPath, ImageIcon, GetSystemMetrics(SmCxSmIcon), GetSystemMetrics(SmCySmIcon), LrLoadFromFile);
            if (icon == 0)
            {
                Log.Warning("Could not load the tray icon {Path} ({Error})", icoPath, Marshal.GetLastPInvokeError());
                return;
            }
            _icons[icoPath] = icon;
        }
        if (icon == _icon && _iconAdded) return;
        _icon = icon;
        Update();
    }

    /// <summary>Windows shows at most 127 characters.</summary>
    public void SetTooltip(string text)
    {
        text = text.Length > 127 ? text[..127] : text;
        if (text == _tooltip && _iconAdded) return;
        _tooltip = text;
        Update();
    }

    /// <summary>Runs <paramref name="tick"/> on the message thread every <paramref name="interval"/>. Returns an id for <see cref="StopTimer"/>.</summary>
    public nint StartTimer(TimeSpan interval, Action tick)
    {
        var id = _nextTimerId++;
        _timers[id] = tick;
        SetTimer(_hwnd, id, (uint)Math.Max(10, interval.TotalMilliseconds), 0);
        return id;
    }

    public void StopTimer(nint id)
    {
        KillTimer(_hwnd, id);
        _timers.Remove(id);
    }

    /// <summary>Runs <paramref name="action"/> once after <paramref name="delay"/>.</summary>
    public void RunOnce(TimeSpan delay, Action action)
    {
        nint id = 0;
        id = StartTimer(delay, () =>
        {
            StopTimer(id);
            action();
        });
    }

    /// <summary>Runs <paramref name="action"/> on the message thread. Safe to call from any thread.</summary>
    public void Post(Action action)
    {
        _posted.Enqueue(action);
        PostMessageW(_hwnd, PostedWorkMessage, 0, 0);
    }

    /// <summary>Puts text on the clipboard (owned by the tray window, which SetClipboardData needs).</summary>
    public bool SetClipboardText(string text)
    {
        var opened = false;
        for (var i = 0; i < 5 && !(opened = OpenClipboard(_hwnd)); i++) Thread.Sleep(20); // another app may hold it briefly
        if (!opened) return false;
        try
        {
            EmptyClipboard();
            var bytes = (nuint)((text.Length + 1) * sizeof(char));
            var memory = GlobalAlloc(GmemMoveable, bytes);
            if (memory == 0) return false;
            var target = (char*)GlobalLock(memory);
            if (target == null)
            {
                GlobalFree(memory);
                return false;
            }
            text.AsSpan().CopyTo(new Span<char>(target, text.Length));
            target[text.Length] = '\0';
            GlobalUnlock(memory);
            if (SetClipboardData(CfUnicodeText, memory) == 0)
            {
                GlobalFree(memory);
                return false;
            }
            return true; // the clipboard owns the memory now
        }
        finally
        {
            CloseClipboard();
        }
    }

    /// <summary>Pumps messages until <see cref="Exit"/>.</summary>
    public void Run()
    {
        MSG msg;
        while (GetMessageW(&msg, 0, 0, 0) > 0)
        {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    /// <summary>Removes the icon and ends <see cref="Run"/>. Call on the message thread.</summary>
    public void Exit()
    {
        RemoveIcon();
        PostQuitMessage(0);
    }

    private void Update()
    {
        if (_icon == 0) return; // nothing to show until the first icon is set
        var data = NewData(NifIcon | NifTip | NifShowTip | NifMessage);
        if (_iconAdded)
        {
            if (Shell_NotifyIconW(NimModify, &data)) return;
            _iconAdded = false; // e.g. Explorer restarted: add it again
        }
        if (!Shell_NotifyIconW(NimAdd, &data)) return; // the taskbar may not exist yet; TaskbarCreated retries
        data.uVersion = NotifyIconVersion4;
        Shell_NotifyIconW(NimSetVersion, &data);
        _iconAdded = true;
    }

    private NOTIFYICONDATAW NewData(uint flags)
    {
        var data = new NOTIFYICONDATAW
        {
            cbSize = (uint)sizeof(NOTIFYICONDATAW),
            hWnd = _hwnd,
            uID = IconId,
            uFlags = flags,
            uCallbackMessage = CallbackMessage,
            hIcon = _icon,
        };
        _tooltip.AsSpan().CopyTo(new Span<char>(data.szTip, 127));
        return data;
    }

    private void RemoveIcon()
    {
        if (!_iconAdded) return;
        var data = NewData(0);
        Shell_NotifyIconW(NimDelete, &data);
        _iconAdded = false;
    }

    private void ShowMenu(int x, int y)
    {
        if (MenuProvider?.Invoke() is not { Count: > 0 } items) return;
        var menu = CreatePopupMenu();
        if (menu == 0) return;
        try
        {
            for (var i = 0; i < items.Count; i++)
            {
                var item = items[i];
                if (item.IsSeparator)
                {
                    AppendMenuW(menu, MfSeparator, 0, null);
                    continue;
                }
                var flags = MfString | (item.Enabled && item.OnClick is not null ? 0 : MfGrayed) | (item.Checked ? MfChecked : 0);
                // "&" marks a keyboard shortcut in menus; show it literally.
                AppendMenuW(menu, flags, (nuint)(i + 1), item.Text.Replace("&", "&&", StringComparison.Ordinal));
                if (item.IsDefault) SetMenuDefaultItem(menu, (uint)(i + 1), 0);
            }
            // Without the foreground, the menu wouldn't close when clicking elsewhere.
            SetForegroundWindow(_hwnd);
            var chosen = TrackPopupMenuEx(menu, TpmReturnCmd | TpmRightButton, x, y, _hwnd, 0);
            PostMessageW(_hwnd, WmNull, 0, 0);
            if (chosen > 0 && chosen <= items.Count) items[chosen - 1].OnClick?.Invoke();
        }
        finally
        {
            DestroyMenu(menu);
        }
    }

    private nint HandleMessage(nint hwnd, uint msg, nint wParam, nint lParam)
    {
        if (msg == CallbackMessage)
        {
            // NOTIFYICON_VERSION_4: the event is in the low word of lParam, the anchor point in wParam.
            switch ((uint)(lParam & 0xFFFF))
            {
                case NinSelect or NinKeySelect:
                    Activated?.Invoke();
                    break;
                case WmContextMenu:
                    ShowMenu((short)(wParam & 0xFFFF), (short)((wParam >> 16) & 0xFFFF));
                    break;
            }
            return 0;
        }
        if (msg == PostedWorkMessage)
        {
            while (_posted.TryDequeue(out var action)) action();
            return 0;
        }
        if (msg == WmTimer)
        {
            if (_timers.TryGetValue(wParam, out var tick)) tick();
            return 0;
        }
        if (msg == _taskbarCreated && _taskbarCreated != 0)
        {
            _iconAdded = false;
            Update();
            return 0;
        }
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    [UnmanagedCallersOnly]
    private static nint WndProc(nint hwnd, uint msg, nint wParam, nint lParam)
    {
        try
        {
            if (s_instance is { } tray && (tray._hwnd == hwnd || tray._hwnd == 0)) return tray.HandleMessage(hwnd, msg, wParam, lParam);
        }
        catch (Exception ex)
        {
            // An exception must not cross into native code: that would end the process.
            Log.Error(ex, "Tray message {Message:X} failed", msg);
            return 0;
        }
        return DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        RemoveIcon();
        foreach (var id in _timers.Keys.ToArray()) StopTimer(id);
        foreach (var icon in _icons.Values) DestroyIcon(icon);
        _icons.Clear();
        Cleanup();
    }

    private void Cleanup()
    {
        if (_hwnd != 0) DestroyWindow(_hwnd);
        _hwnd = 0;
        UnregisterClassW(ClassName, GetModuleHandleW(null));
        if (_classNamePtr != 0) Marshal.FreeHGlobal(_classNamePtr);
        if (ReferenceEquals(s_instance, this)) s_instance = null;
    }

    // ---- Win32 ----

    private const uint WmNull = 0x0000, WmTimer = 0x0113, WmContextMenu = 0x007B, WmApp = 0x8000;
    private const uint NinSelect = 0x0400, NinKeySelect = 0x0401;
    private const uint NimAdd = 0, NimModify = 1, NimDelete = 2, NimSetVersion = 4, NotifyIconVersion4 = 4;
    private const uint NifMessage = 0x01, NifIcon = 0x02, NifTip = 0x04, NifShowTip = 0x80;
    private const uint MfString = 0x0000, MfGrayed = 0x0001, MfChecked = 0x0008, MfSeparator = 0x0800;
    private const uint TpmRightButton = 0x0002, TpmReturnCmd = 0x0100;
    private const uint ImageIcon = 1, LrLoadFromFile = 0x0010, WsExToolWindow = 0x00000080;
    private const int SmCxSmIcon = 49, SmCySmIcon = 50, ErrorClassAlreadyExists = 1410;
    private const uint CfUnicodeText = 13, GmemMoveable = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    private struct WNDCLASSEXW
    {
        public uint cbSize;
        public uint style;
        public nint lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public nint hInstance;
        public nint hIcon;
        public nint hCursor;
        public nint hbrBackground;
        public nint lpszMenuName;
        public nint lpszClassName;
        public nint hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NOTIFYICONDATAW
    {
        public uint cbSize;
        public nint hWnd;
        public uint uID;
        public uint uFlags;
        public uint uCallbackMessage;
        public nint hIcon;
        public fixed char szTip[128];
        public uint dwState;
        public uint dwStateMask;
        public fixed char szInfo[256];
        public uint uVersion; // union with uTimeout
        public fixed char szInfoTitle[64];
        public uint dwInfoFlags;
        public Guid guidItem;
        public nint hBalloonIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public nint hwnd;
        public uint message;
        public nint wParam;
        public nint lParam;
        public uint time;
        public int ptX;
        public int ptY;
        public uint lPrivate;
    }

    [LibraryImport("kernel32.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint GetModuleHandleW(string? moduleName);

    [LibraryImport("user32.dll", SetLastError = true)]
    private static partial ushort RegisterClassExW(WNDCLASSEXW* wc);

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool UnregisterClassW(string className, nint instance);

    [LibraryImport("user32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint CreateWindowExW(
        uint exStyle, string className, string windowName, uint style, int x, int y, int width, int height,
        nint parent, nint menu, nint instance, nint param);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyWindow(nint hwnd);

    [LibraryImport("user32.dll")]
    private static partial nint DefWindowProcW(nint hwnd, uint msg, nint wParam, nint lParam);

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial uint RegisterWindowMessageW(string name);

    [LibraryImport("user32.dll")]
    private static partial int GetMessageW(MSG* msg, nint hwnd, uint filterMin, uint filterMax);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool TranslateMessage(MSG* msg);

    [LibraryImport("user32.dll")]
    private static partial nint DispatchMessageW(MSG* msg);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PostMessageW(nint hwnd, uint msg, nint wParam, nint lParam);

    [LibraryImport("user32.dll")]
    private static partial void PostQuitMessage(int exitCode);

    [LibraryImport("user32.dll")]
    private static partial nuint SetTimer(nint hwnd, nint id, uint elapseMs, nint timerProc);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool KillTimer(nint hwnd, nint id);

    [LibraryImport("shell32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool Shell_NotifyIconW(uint message, NOTIFYICONDATAW* data);

    [LibraryImport("user32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint LoadImageW(nint instance, string name, uint type, int cx, int cy, uint flags);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyIcon(nint icon);

    [LibraryImport("user32.dll")]
    private static partial int GetSystemMetrics(int index);

    [LibraryImport("user32.dll")]
    private static partial nint CreatePopupMenu();

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool AppendMenuW(nint menu, uint flags, nuint id, string? text);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetMenuDefaultItem(nint menu, uint item, uint byPosition);

    [LibraryImport("user32.dll")]
    private static partial int TrackPopupMenuEx(nint menu, uint flags, int x, int y, nint hwnd, nint tpmParams);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool DestroyMenu(nint menu);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(nint hwnd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenClipboard(nint owner);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool EmptyClipboard();

    [LibraryImport("user32.dll")]
    private static partial nint SetClipboardData(uint format, nint memory);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseClipboard();

    [LibraryImport("kernel32.dll")]
    private static partial nint GlobalAlloc(uint flags, nuint bytes);

    [LibraryImport("kernel32.dll")]
    private static partial void* GlobalLock(nint memory);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GlobalUnlock(nint memory);

    [LibraryImport("kernel32.dll")]
    private static partial nint GlobalFree(nint memory);
}
