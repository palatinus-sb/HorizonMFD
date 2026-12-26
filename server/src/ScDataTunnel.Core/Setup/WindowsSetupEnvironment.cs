using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using ScDataTunnel.Core.Game;

namespace ScDataTunnel.Core.Setup;

/// <summary>
/// <c>HKCU\Environment</c>, the <c>RSI Launcher</c> process and the Windows Firewall rules. No admin
/// rights needed, except for adding the firewall rule (UAC). Only reads process info (start time,
/// image path) and never touches the game process.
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

    private const int FwProfilePrivate = 2, FwDirectionIn = 1, FwActionAllow = 1, ErrorCancelled = 1223;

    /// <summary>
    /// Reads the rules through the firewall's COM API (<c>HNetCfg.FwPolicy2</c>), late-bound, so no
    /// interop assembly is needed. Reading needs no admin rights.
    /// </summary>
    public FirewallState? ReadFirewall(string exePath, int port)
    {
        try
        {
            if (Type.GetTypeFromProgID("HNetCfg.FwPolicy2") is not { } type) return null;
            dynamic policy = Activator.CreateInstance(type)!;
            try
            {
                bool privateEnabled = policy.FirewallEnabled[FwProfilePrivate];
                var rules = new List<FirewallRule>();
                foreach (dynamic rule in policy.Rules)
                {
                    try
                    {
                        if ((int)rule.Direction != FwDirectionIn) continue;
                        if (!Firewall.Applies((string?)rule.ApplicationName, (string?)rule.LocalPorts, (int)rule.Protocol, exePath, port)) continue;
                        rules.Add(new FirewallRule((string?)rule.Name ?? "", (bool)rule.Enabled, (int)rule.Action == FwActionAllow, (FirewallProfiles)((int)rule.Profiles & 7)));
                    }
                    finally
                    {
                        Marshal.FinalReleaseComObject(rule);
                    }
                }
                return new FirewallState(privateEnabled, rules);
            }
            finally
            {
                Marshal.FinalReleaseComObject(policy);
            }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or UnauthorizedAccessException or ArgumentException)
        {
            logger?.LogDebug(ex, "[setup] could not read the firewall rules");
            return null;
        }
    }

    /// <summary>Runs <see cref="Firewall.FixCommand"/> elevated: Windows shows the UAC prompt.</summary>
    public async Task<(bool Ok, string Message)> AllowThroughFirewallAsync(string exePath, int port, CancellationToken ct)
    {
        var start = new ProcessStartInfo(Firewall.Cmd, Firewall.FixCommand(exePath, port))
        {
            UseShellExecute = true,
            Verb = "runas",
            WindowStyle = ProcessWindowStyle.Hidden,
        };
        try
        {
            using var process = Process.Start(start);
            if (process is null) return (false, "Could not start netsh.");
            await process.WaitForExitAsync(ct).WaitAsync(TimeSpan.FromMinutes(2), ct);
            if (process.ExitCode != 0)
            {
                logger?.LogWarning("[setup] netsh exited with {Code} adding the firewall rule", process.ExitCode);
                return (false, $"netsh could not add the rule (exit code {process.ExitCode}).");
            }
            logger?.LogInformation("[setup] added the firewall rule {Rule} for {Exe}, TCP {Port}, private networks", Firewall.RuleName, exePath, port);
            return (true, "Devices on private networks can now connect.");
        }
        catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == ErrorCancelled)
        {
            return (false, "Cancelled: the firewall rule needs admin rights.");
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or TimeoutException)
        {
            logger?.LogWarning(ex, "[setup] could not add the firewall rule");
            return (false, $"Could not add the firewall rule: {ex.Message}");
        }
    }

    private static bool LauncherRunning()
    {
        var processes = Process.GetProcessesByName(LauncherProcessName);
        foreach (var p in processes) p.Dispose();
        return processes.Length > 0;
    }

    /// <summary>IPv4 and IPv6 listeners from <c>GetExtendedTcpTable</c>; no admin rights needed.</summary>
    public IReadOnlyList<int>? ListeningPorts(int pid)
    {
        var v4 = ReadListeners(AfInet, Tcp4RowSize, Tcp4PortOffset, Tcp4PidOffset, pid);
        var v6 = ReadListeners(AfInet6, Tcp6RowSize, Tcp6PortOffset, Tcp6PidOffset, pid);
        if (v4 is null && v6 is null) return null;
        return (v4 ?? []).Concat(v6 ?? []).Distinct().Order().ToArray();
    }

    // MIB_TCPROW_OWNER_PID: state, localAddr, localPort, remoteAddr, remotePort, owningPid (all DWORDs).
    private const int Tcp4RowSize = 24, Tcp4PortOffset = 8, Tcp4PidOffset = 20;

    // MIB_TCP6ROW_OWNER_PID: localAddr[16], localScopeId, localPort, remoteAddr[16], remoteScopeId, remotePort, state, owningPid.
    private const int Tcp6RowSize = 56, Tcp6PortOffset = 20, Tcp6PidOffset = 52;

    private const uint AfInet = 2, AfInet6 = 23, TcpTableOwnerPidListener = 3, ErrorInsufficientBuffer = 122;

    private static unsafe List<int>? ReadListeners(uint family, int rowSize, int portOffset, int pidOffset, int pid)
    {
        uint size = 0;
        // The table can grow between the size query and the read, so retry a few times.
        for (var attempt = 0; attempt < 3; attempt++)
        {
            var buffer = new byte[Math.Max(size, 4)];
            fixed (byte* p = buffer)
            {
                var result = GetExtendedTcpTable(p, ref size, false, family, TcpTableOwnerPidListener, 0);
                if (result == ErrorInsufficientBuffer) continue;
                if (result != 0) return null;

                var count = BitConverter.ToUInt32(buffer, 0);
                var ports = new List<int>();
                for (long i = 0; i < count; i++)
                {
                    var row = 4 + (int)(i * rowSize);
                    if (row + rowSize > buffer.Length) break;
                    if (BitConverter.ToUInt32(buffer, row + pidOffset) != (uint)pid) continue;
                    // The port is in network byte order in the low 16 bits.
                    var raw = BitConverter.ToUInt32(buffer, row + portOffset);
                    ports.Add((int)(((raw & 0xFF) << 8) | ((raw >> 8) & 0xFF)));
                }
                return ports;
            }
        }
        return null;
    }

    [LibraryImport("iphlpapi.dll")]
    private static unsafe partial uint GetExtendedTcpTable(
        byte* table, ref uint size, [MarshalAs(UnmanagedType.Bool)] bool order, uint family, uint tableClass, uint reserved);

    [LibraryImport("advapi32.dll", EntryPoint = "RegQueryInfoKeyW")]
    private static partial int RegQueryInfoKey(
        SafeRegistryHandle key, nint className, nint classNameLength, nint reserved, nint subKeys,
        nint maxSubKeyLength, nint maxClassLength, nint values, nint maxValueNameLength, nint maxValueLength,
        nint securityDescriptorLength, out long lastWriteTime);
}
