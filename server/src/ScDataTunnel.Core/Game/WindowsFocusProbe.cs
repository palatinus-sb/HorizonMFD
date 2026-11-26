using System.Runtime.InteropServices;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Game;

/// <summary>
/// <c>GetForegroundWindow</c> → <c>GetWindowThreadProcessId</c> for the focus guard, and a
/// <c>SetWinEventHook(EVENT_SYSTEM_FOREGROUND)</c> on its own message-loop thread for the live
/// indicator. The thread belongs to this class, not the tray, so headless runs behave the same.
/// </summary>
public sealed unsafe partial class WindowsFocusProbe(ILogger<WindowsFocusProbe>? logger = null) : IFocusProbe
{
    private const uint EventSystemForeground = 0x0003;
    private const uint WinEventOutOfContext = 0x0000;
    private const uint WmQuit = 0x0012;
    private const int SwRestore = 9;

    private readonly ILogger<WindowsFocusProbe>? _logger = logger;
    private readonly Lock _gate = new();
    private Thread? _thread;
    private uint _threadId;
    private bool _disposed;

    // Only one probe per process registers the hook; it forwards to the instance that started it.
    private static WindowsFocusProbe? _hooked;

    public bool IsSupported => OperatingSystem.IsWindows();

    public event Action? ForegroundChanged;

    public int? ForegroundPid()
    {
        if (!IsSupported) return null;
        var hwnd = GetForegroundWindow();
        if (hwnd == 0) return null;
        uint pid;
        return GetWindowThreadProcessId(hwnd, &pid) == 0 || pid == 0 ? null : (int)pid;
    }

    public bool TryBringToFront(int pid)
    {
        if (!IsSupported) return false;
        var hwnd = FindMainWindow(pid);
        if (hwnd == 0) return false;
        if (IsIconic(hwnd)) ShowWindow(hwnd, SwRestore);
        var ok = SetForegroundWindow(hwnd);
        _logger?.LogDebug("[focus] SetForegroundWindow for {Pid}: {Ok}", pid, ok);
        return ok && ForegroundPid() == pid;
    }

    public void Start()
    {
        if (!IsSupported) return;
        lock (_gate)
        {
            if (_thread is not null || _disposed) return;
            using var ready = new ManualResetEventSlim();
            _thread = new Thread(() => Loop(ready)) { IsBackground = true, Name = "Focus watcher" };
            _thread.Start();
            ready.Wait(TimeSpan.FromSeconds(5));
        }
    }

    private void Loop(ManualResetEventSlim ready)
    {
        _threadId = GetCurrentThreadId();
        _hooked = this;
        var hook = SetWinEventHook(EventSystemForeground, EventSystemForeground, 0, &OnWinEvent, 0, 0,
            WinEventOutOfContext);
        ready.Set();
        if (hook == 0)
        {
            _logger?.LogWarning("[focus] SetWinEventHook failed; the focus indicator only updates with the status heartbeat");
            return;
        }
        try
        {
            Msg msg;
            while (GetMessageW(&msg, 0, 0, 0) > 0)
            {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        finally
        {
            UnhookWinEvent(hook);
            if (_hooked == this) _hooked = null;
        }
    }

    [UnmanagedCallersOnly]
    private static void OnWinEvent(nint hook, uint eventType, nint hwnd, int idObject, int idChild, uint thread, uint time)
    {
        var probe = _hooked;
        if (probe is null) return;
        try
        {
            probe.ForegroundChanged?.Invoke();
        }
        catch (Exception ex)
        {
            probe._logger?.LogError(ex, "[focus] listener failed");
        }
    }

    /// <summary>The process's first visible, unowned top-level window: its main window.</summary>
    private static nint FindMainWindow(int pid)
    {
        var state = new FindState { Pid = (uint)pid };
        EnumWindows(&OnEnumWindow, (nint)(&state));
        return state.Found;
    }

    [UnmanagedCallersOnly]
    private static int OnEnumWindow(nint hwnd, nint param)
    {
        var state = (FindState*)param;
        uint pid;
        GetWindowThreadProcessId(hwnd, &pid);
        if (pid != state->Pid || !IsWindowVisible(hwnd) || GetWindow(hwnd, GwOwner) != 0) return 1;
        state->Found = hwnd;
        return 0;
    }

    private const uint GwOwner = 4;

    private struct FindState
    {
        public uint Pid;
        public nint Found;
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            if (_thread is not null && _threadId != 0) PostThreadMessageW(_threadId, WmQuit, 0, 0);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Msg
    {
        public nint Hwnd;
        public uint Message;
        public nint WParam;
        public nint LParam;
        public uint Time;
        public int PtX;
        public int PtY;
        public uint Private;
    }

    [LibraryImport("user32.dll")]
    private static partial nint GetForegroundWindow();

    [LibraryImport("user32.dll")]
    private static partial uint GetWindowThreadProcessId(nint hwnd, uint* processId);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(nint hwnd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsIconic(nint hwnd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ShowWindow(nint hwnd, int cmd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindowVisible(nint hwnd);

    [LibraryImport("user32.dll")]
    private static partial nint GetWindow(nint hwnd, uint cmd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool EnumWindows(delegate* unmanaged<nint, nint, int> callback, nint param);

    [LibraryImport("user32.dll")]
    private static partial nint SetWinEventHook(uint eventMin, uint eventMax, nint module,
        delegate* unmanaged<nint, uint, nint, int, int, uint, uint, void> callback, uint processId, uint threadId, uint flags);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool UnhookWinEvent(nint hook);

    [LibraryImport("user32.dll")]
    private static partial int GetMessageW(Msg* msg, nint hwnd, uint min, uint max);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool TranslateMessage(Msg* msg);

    [LibraryImport("user32.dll")]
    private static partial nint DispatchMessageW(Msg* msg);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool PostThreadMessageW(uint threadId, uint msg, nint wParam, nint lParam);

    [LibraryImport("kernel32.dll")]
    private static partial uint GetCurrentThreadId();
}
