using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;
using ScDataTunnel.Core.Setup;

namespace ScDataTunnel.App;

/// <summary>What the user ticked in <see cref="UninstallDialog"/>.</summary>
internal sealed record UninstallChoice(bool FirewallRule, bool GameSetup, bool AppData);

/// <summary>
/// The uninstaller's question: which of the firewall rule, the game setup changes and the app data to
/// remove too. A plain Win32 dialog built in memory, since the uninstall hook runs before anything
/// else of the app. Velopack ends the hook after 30 seconds, so the dialog closes itself before that
/// and keeps everything.
/// </summary>
[SupportedOSPlatform("windows")]
internal static unsafe partial class UninstallDialog
{
    /// <summary>Leaves a few seconds of the hook's 30 for the removing.</summary>
    public const int TimeoutSeconds = 22;

    private const int IdOk = 1, IdCancel = 2;
    private const int IdIntro = 100, IdFirewall = 101, IdGameSetup = 102, IdAppData = 103, IdWarning = 104, IdLayouts = 105, IdCountdown = 106;

    private const uint WmInitDialog = 0x0110, WmCommand = 0x0111, WmTimer = 0x0113, WmCtlColorStatic = 0x0138;
    private const uint BstChecked = 1, BnClicked = 0;
    private const nuint TimerId = 1;

    private const uint WsChild = 0x40000000, WsVisible = 0x10000000, WsTabStop = 0x00010000, WsGroup = 0x00020000;
    private const uint WsPopup = 0x80000000, WsCaption = 0x00C00000, WsSysMenu = 0x00080000;
    private const uint DsSetFont = 0x40, DsModalFrame = 0x80, DsSetForeground = 0x200, DsCenter = 0x800;
    private const uint BsPushButton = 0, BsDefPushButton = 1, BsAutoCheckBox = 3;
    private const uint SsLeft = 0;
    private const ushort ButtonClass = 0x0080, StaticClass = 0x0082;

    // The dialog's state: one dialog at a time, in the hook's single thread.
    private static UninstallFindings s_findings = new(false, false, false, 0);
    private static UninstallChoice s_choice = new(false, false, false);
    private static int s_secondsLeft;
    private static string s_backupDir = "";

    /// <summary>Shows the question and waits for it. Null when nothing is to be removed (closed, timed out, or nothing ticked).</summary>
    public static UninstallChoice? Ask(UninstallFindings findings, string backupDir)
    {
        if (!findings.FirewallRule && !findings.GameSetup && !findings.AppData) return null;
        s_findings = findings;
        s_backupDir = backupDir;
        s_choice = new UninstallChoice(false, false, false);
        s_secondsLeft = TimeoutSeconds;

        var template = BuildTemplate(findings);
        fixed (byte* bytes = template)
        {
            var result = DialogBoxIndirectParamW(IntPtr.Zero, bytes, IntPtr.Zero, &DialogProc, IntPtr.Zero);
            if (result == -1) throw new System.ComponentModel.Win32Exception(Marshal.GetLastPInvokeError());
            if (result != IdOk) return null;
        }
        return s_choice is { FirewallRule: false, GameSetup: false, AppData: false } ? null : s_choice;
    }

    [UnmanagedCallersOnly]
    private static nint DialogProc(IntPtr dialog, uint message, nint wParam, nint lParam)
    {
        switch (message)
        {
            case WmInitDialog:
                EnableWindow(GetDlgItem(dialog, IdFirewall), s_findings.FirewallRule ? 1 : 0);
                EnableWindow(GetDlgItem(dialog, IdGameSetup), s_findings.GameSetup ? 1 : 0);
                EnableWindow(GetDlgItem(dialog, IdAppData), s_findings.AppData ? 1 : 0);
                UpdateLayoutsLine(dialog);
                UpdateCountdown(dialog);
                SetTimer(dialog, TimerId, 1000, IntPtr.Zero);
                SetForegroundWindow(dialog);
                // Focus stays on the default button (Keep everything).
                return 1;

            case WmTimer:
                s_secondsLeft--;
                if (s_secondsLeft <= 0)
                {
                    KillTimer(dialog, TimerId);
                    EndDialog(dialog, IdCancel);
                }
                else
                {
                    UpdateCountdown(dialog);
                }
                return 1;

            case WmCommand:
                var id = (int)(wParam & 0xFFFF);
                var notification = (uint)((wParam >> 16) & 0xFFFF);
                if (id == IdAppData && notification == BnClicked)
                {
                    UpdateLayoutsLine(dialog);
                    return 1;
                }
                if (id == IdOk)
                {
                    s_choice = new UninstallChoice(
                        IsDlgButtonChecked(dialog, IdFirewall) == BstChecked,
                        IsDlgButtonChecked(dialog, IdGameSetup) == BstChecked,
                        IsDlgButtonChecked(dialog, IdAppData) == BstChecked);
                }
                if (id is IdOk or IdCancel)
                {
                    KillTimer(dialog, TimerId);
                    EndDialog(dialog, id);
                    return 1;
                }
                return 0;

            case WmCtlColorStatic:
                // The data warning in red.
                if (GetDlgCtrlID(lParam) == IdWarning)
                {
                    SetTextColor(wParam, 0x00_20_20_B0); // COLORREF is 0x00BBGGRR
                    SetBkMode(wParam, 1); // transparent
                    return GetSysColorBrush(15); // COLOR_BTNFACE, the dialog's background
                }
                return 0;
        }
        return 0;
    }

    private static void UpdateLayoutsLine(IntPtr dialog)
    {
        var ticked = IsDlgButtonChecked(dialog, IdAppData) == BstChecked;
        var layouts = s_findings.Layouts;
        var text = ticked
            ? $"{layouts} layout{(layouts == 1 ? "" : "s")} will be deleted. Backups in {s_backupDir} are kept."
            : $"Backups in {s_backupDir} are always kept.";
        SetDlgItemTextW(dialog, IdLayouts, text);
    }

    private static void UpdateCountdown(IntPtr dialog) =>
        SetDlgItemTextW(dialog, IdCountdown, $"Closes in {s_secondsLeft} s and keeps everything, unless you choose.");

    /// <summary>The dialog as a DLGTEMPLATE with its items, in dialog units.</summary>
    private static byte[] BuildTemplate(UninstallFindings findings)
    {
        static string Label(string text, bool found) => found ? text : text + " (none found)";

        var items = new List<Item>
        {
            new(IdIntro, StaticClass, SsLeft, 7, 7, 286, 10, "sc-data-tunnel is being uninstalled. Also remove these? Anything not ticked stays on this PC."),
            new(IdFirewall, ButtonClass, BsAutoCheckBox | WsTabStop | WsGroup, 7, 24, 286, 10,
                Label("The firewall rule that lets phones and tablets connect (asks for admin rights)", findings.FirewallRule)),
            new(IdGameSetup, ButtonClass, BsAutoCheckBox | WsTabStop, 7, 38, 286, 10,
                Label("The game setup: the GRPC_CLIENT_SERVER_ENABLED variable and the user.cfg lines", findings.GameSetup)),
            new(IdAppData, ButtonClass, BsAutoCheckBox | WsTabStop, 7, 52, 286, 10,
                Label("The app data: layouts, images, settings, paired devices and logs", findings.AppData)),
            new(IdWarning, StaticClass, SsLeft, 19, 64, 274, 18,
                "Deletes all your layouts, images and settings for good. Leave it unticked to keep them for a later install."),
            new(IdLayouts, StaticClass, SsLeft, 19, 84, 274, 10, ""),
            new(IdCountdown, StaticClass, SsLeft, 7, 104, 286, 10, ""),
            new(IdOk, ButtonClass, BsPushButton | WsTabStop | WsGroup, 159, 120, 64, 14, "Remove ticked"),
            new(IdCancel, ButtonClass, BsDefPushButton | WsTabStop, 229, 120, 64, 14, "Keep everything"),
        };

        var w = new TemplateWriter();
        w.UInt32(WsPopup | WsCaption | WsSysMenu | DsSetFont | DsModalFrame | DsSetForeground | DsCenter);
        w.UInt32(0); // extended style
        w.UInt16((ushort)items.Count);
        w.Int16(0);
        w.Int16(0);
        w.Int16(300);
        w.Int16(142);
        w.UInt16(0); // no menu
        w.UInt16(0); // default class
        w.String("Uninstall sc-data-tunnel");
        w.UInt16(9); // font size, points
        w.String("Segoe UI");
        foreach (var item in items)
        {
            w.Align(4);
            w.UInt32(WsChild | WsVisible | item.Style);
            w.UInt32(0);
            w.Int16(item.X);
            w.Int16(item.Y);
            w.Int16(item.Cx);
            w.Int16(item.Cy);
            w.UInt16((ushort)item.Id);
            w.UInt16(0xFFFF);
            w.UInt16(item.Class);
            w.String(item.Text);
            w.UInt16(0); // no creation data
        }
        return w.ToArray();
    }

    private sealed record Item(int Id, ushort Class, uint Style, short X, short Y, short Cx, short Cy, string Text);

    private sealed class TemplateWriter
    {
        private readonly MemoryStream _out = new();

        public void UInt32(uint value) => _out.Write(BitConverter.GetBytes(value));

        public void UInt16(ushort value) => _out.Write(BitConverter.GetBytes(value));

        public void Int16(short value) => _out.Write(BitConverter.GetBytes(value));

        public void String(string value)
        {
            _out.Write(Encoding.Unicode.GetBytes(value));
            UInt16(0);
        }

        public void Align(int boundary)
        {
            while (_out.Length % boundary != 0) _out.WriteByte(0);
        }

        public byte[] ToArray() => _out.ToArray();
    }

    [LibraryImport("user32.dll", SetLastError = true)]
    private static partial nint DialogBoxIndirectParamW(IntPtr instance, byte* template, IntPtr parent, delegate* unmanaged<IntPtr, uint, nint, nint, nint> dialogProc, IntPtr initParam);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool EndDialog(IntPtr dialog, nint result);

    [LibraryImport("user32.dll")]
    private static partial IntPtr GetDlgItem(IntPtr dialog, int id);

    [LibraryImport("user32.dll")]
    private static partial int GetDlgCtrlID(nint control);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool EnableWindow(IntPtr window, int enable);

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetDlgItemTextW(IntPtr dialog, int id, string text);

    [LibraryImport("user32.dll")]
    private static partial uint IsDlgButtonChecked(IntPtr dialog, int id);

    [LibraryImport("user32.dll")]
    private static partial nuint SetTimer(IntPtr window, nuint id, uint milliseconds, IntPtr callback);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool KillTimer(IntPtr window, nuint id);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(IntPtr window);

    [LibraryImport("user32.dll")]
    private static partial nint GetSysColorBrush(int index);

    [LibraryImport("gdi32.dll")]
    private static partial uint SetTextColor(nint dc, uint color);

    [LibraryImport("gdi32.dll")]
    private static partial int SetBkMode(nint dc, int mode);
}
