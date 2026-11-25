using System.Diagnostics;

namespace ScDataTunnel.App;

/// <summary>
/// Time since the process was launched, for the <c>[startup]</c> log lines. They show where a slow
/// start goes: before <c>Main</c> (<c>dotnet run</c> building, antivirus scanning new binaries),
/// the web host and first game scan, or the tray.
/// </summary>
internal static class StartupClock
{
    private static readonly DateTime Launched = ReadStartTime();

    public static int ElapsedMs => (int)(DateTime.Now - Launched).TotalMilliseconds;

    private static DateTime ReadStartTime()
    {
        try
        {
            using var self = Process.GetCurrentProcess();
            return self.StartTime;
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
        {
            return DateTime.Now;
        }
    }
}
