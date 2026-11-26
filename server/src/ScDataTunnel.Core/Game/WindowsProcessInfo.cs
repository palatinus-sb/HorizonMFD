using System.Diagnostics;
using System.Runtime.InteropServices;

namespace ScDataTunnel.Core.Game;

/// <summary>
/// Process details that need only limited query access, so they work for the game (EAC) and the
/// RSI Launcher alike. Never opens a process for reading its memory.
/// </summary>
internal static partial class WindowsProcessInfo
{
    private const uint ProcessQueryLimitedInformation = 0x1000;

    /// <summary>
    /// Limited query access is granted even for protected/anti-cheat processes, unlike
    /// <see cref="Process.MainModule"/> which needs PROCESS_VM_READ.
    /// </summary>
    public static unsafe string? TryGetImagePath(int pid)
    {
        if (!OperatingSystem.IsWindows()) return null;
        var handle = OpenProcess(ProcessQueryLimitedInformation, false, (uint)pid);
        if (handle == IntPtr.Zero) return null;
        try
        {
            var buffer = new char[32768];
            var size = (uint)buffer.Length;
            fixed (char* p = buffer)
            {
                return QueryFullProcessImageName(handle, 0, p, ref size) ? new string(buffer, 0, (int)size) : null;
            }
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    /// <summary>
    /// Whether the process runs elevated (as administrator), from its token. Needs only limited
    /// query access plus TOKEN_QUERY. Null when it can't be read.
    /// </summary>
    public static unsafe bool? TryIsElevated(int pid)
    {
        if (!OperatingSystem.IsWindows()) return null;
        var handle = OpenProcess(ProcessQueryLimitedInformation, false, (uint)pid);
        if (handle == IntPtr.Zero) return null;
        try
        {
            if (!OpenProcessToken(handle, TokenQuery, out var token)) return null;
            try
            {
                int elevated;
                return GetTokenInformation(token, TokenElevation, &elevated, sizeof(int), out _) ? elevated != 0 : null;
            }
            finally
            {
                CloseHandle(token);
            }
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    private const uint TokenQuery = 0x0008;
    private const int TokenElevation = 20;

    /// <summary>Needs only limited query access (GetProcessTimes), like the image path.</summary>
    public static DateTimeOffset? TryGetStartTime(Process process)
    {
        try
        {
            return new DateTimeOffset(process.StartTime.ToUniversalTime(), TimeSpan.Zero);
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
        {
            return null;
        }
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    private static partial IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inheritHandle, uint processId);

    [LibraryImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool QueryFullProcessImageName(IntPtr process, uint flags, char* exeName, ref uint size);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(IntPtr handle);

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

    [LibraryImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool GetTokenInformation(IntPtr token, int infoClass, void* info, int length, out int returnLength);
}
