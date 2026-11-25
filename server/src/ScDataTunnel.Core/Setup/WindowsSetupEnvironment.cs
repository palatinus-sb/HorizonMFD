using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using ScDataTunnel.Core.Game;

namespace ScDataTunnel.Core.Setup;

/// <summary>
/// <c>HKCU\Environment</c> and the <c>RSI Launcher</c> process. No admin rights needed. Only reads
/// process info (start time, image path) and never touches the game process.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed partial class WindowsSetupEnvironment(ILogger<WindowsSetupEnvironment>? logger = null) : ISetupEnvironment
{
    public const string LauncherProcessName = "RSI Launcher";
    private const string EnvironmentKey = "Environment";

    /// <summary>How long the launcher gets to close by itself before it is ended.</summary>
    internal static readonly TimeSpan CloseTimeout = TimeSpan.FromSeconds(5);

    public bool IsSupported => true;

    public string? GetUserEnvVar(string name) => Environment.GetEnvironmentVariable(name, EnvironmentVariableTarget.User);

    /// <summary>
    /// Writes <c>HKCU\Environment</c> and broadcasts <c>WM_SETTINGCHANGE</c> (both done by .NET), so
    /// Explorer, and programs it starts from now on, see the change.
    /// </summary>
    public void SetUserEnvVar(string name, string? value) =>
        Environment.SetEnvironmentVariable(name, value, EnvironmentVariableTarget.User);

    public DateTimeOffset? UserEnvLastWrite()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(EnvironmentKey);
            if (key is null) return null;
            return RegQueryInfoKey(key.Handle, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, out var fileTime) == 0
                ? DateTimeOffset.FromFileTime(fileTime).ToUniversalTime()
                : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            return null;
        }
    }

    /// <summary>The launcher is an Electron app with several processes; the oldest one is the main process.</summary>
    public LauncherProcess? FindLauncher()
    {
        LauncherProcess? oldest = null;
        foreach (var process in Process.GetProcessesByName(LauncherProcessName))
        {
            using (process)
            {
                var started = WindowsProcessInfo.TryGetStartTime(process);
                if (oldest is null || (started is { } s && (oldest.StartedAt is not { } o || s < o)))
                {
                    oldest = new LauncherProcess(process.Id, WindowsProcessInfo.TryGetImagePath(process.Id), started);
                }
            }
        }
        return oldest;
    }

    public async Task<(bool Ok, string Message)> RestartLauncherAsync(
        LauncherProcess launcher, IReadOnlyDictionary<string, string> environment, CancellationToken ct)
    {
        var exe = launcher.ExePath ?? FindLauncher()?.ExePath;
        if (exe is null || !File.Exists(exe)) return (false, "Could not find the RSI Launcher's exe. Close it from its tray icon and start it again.");

        // Closing the window only hides it to the tray, so ask first, then end what is left.
        foreach (var process in Process.GetProcessesByName(LauncherProcessName))
        {
            using (process) process.CloseMainWindow();
        }
        var deadline = DateTime.UtcNow + CloseTimeout;
        while (DateTime.UtcNow < deadline && LauncherRunning())
        {
            await Task.Delay(250, ct);
        }
        foreach (var process in Process.GetProcessesByName(LauncherProcessName))
        {
            using (process)
            {
                try
                {
                    process.Kill(entireProcessTree: true);
                    await process.WaitForExitAsync(ct).WaitAsync(CloseTimeout, ct);
                }
                catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or TimeoutException)
                {
                    logger?.LogDebug(ex, "[setup] launcher process {Pid} did not end", process.Id);
                }
            }
        }
        if (LauncherRunning())
        {
            return (false, "The RSI Launcher did not close. Quit it from its tray icon, then start it again.");
        }

        // Started from here it would inherit this process's environment, read when this app
        // started and possibly before the variable was set. Pass the values explicitly.
        var start = new ProcessStartInfo(exe)
        {
            UseShellExecute = false,
            WorkingDirectory = Path.GetDirectoryName(exe)!,
        };
        foreach (var (name, value) in environment) start.Environment[name] = value;
        try
        {
            using var started = Process.Start(start);
            logger?.LogInformation("[setup] restarted the RSI Launcher ({Exe})", exe);
            return (true, "Restarted the RSI Launcher.");
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            logger?.LogWarning(ex, "[setup] could not start the RSI Launcher");
            return (false, $"Closed the RSI Launcher, but could not start it again: {ex.Message}");
        }
    }

    private static bool LauncherRunning()
    {
        var processes = Process.GetProcessesByName(LauncherProcessName);
        foreach (var p in processes) p.Dispose();
        return processes.Length > 0;
    }

    [LibraryImport("advapi32.dll", EntryPoint = "RegQueryInfoKeyW")]
    private static partial int RegQueryInfoKey(
        SafeRegistryHandle key, nint className, nint classNameLength, nint reserved, nint subKeys,
        nint maxSubKeyLength, nint maxClassLength, nint values, nint maxValueNameLength, nint maxValueLength,
        nint securityDescriptorLength, out long lastWriteTime);
}
