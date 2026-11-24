using System.Runtime.InteropServices;

namespace ScDataTunnel.App;

/// <summary>The few Win32 calls needed before (or without) Avalonia. No-ops on other platforms.</summary>
internal static partial class NativeMethods
{
    private const int AttachParentProcess = -1;
    private const uint MbIconInformation = 0x40;

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool AttachConsole(int processId);

    [LibraryImport("user32.dll", EntryPoint = "MessageBoxW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MessageBox(IntPtr hWnd, string text, string caption, uint type);

    /// <summary>A WinExe has no console; attach to the terminal it was started from, if any.</summary>
    public static void AttachParentConsole()
    {
        if (OperatingSystem.IsWindows()) AttachConsole(AttachParentProcess);
    }

    /// <summary>Shows a message without needing an Avalonia window (e.g. before Avalonia starts).</summary>
    public static void ShowMessage(string text)
    {
        if (OperatingSystem.IsWindows()) MessageBox(IntPtr.Zero, text, "sc-data-tunnel", MbIconInformation);
        else Console.Error.WriteLine(text);
    }
}
