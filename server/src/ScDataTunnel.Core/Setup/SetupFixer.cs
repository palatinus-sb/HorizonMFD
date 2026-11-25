using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Game;

namespace ScDataTunnel.Core.Setup;

/// <summary>
/// Applies the setup assistant's fixes (docs/PLAN.md 2.9). Only called after the user confirmed one
/// on the setup page; every change is logged.
/// </summary>
public sealed class SetupFixer(
    SetupChecker checker,
    ISetupEnvironment environment,
    GameMonitor game,
    ILogger<SetupFixer>? logger = null,
    FirewallTarget? firewall = null)
{
    private readonly SemaphoreSlim _gate = new(1, 1);

    public static readonly IReadOnlyList<string> FixIds =
        [SetupFixIds.EnvVar, SetupFixIds.UserCfg, SetupFixIds.RestartLauncher, SetupFixIds.Firewall, SetupFixIds.Disable];

    /// <summary>Null for an unknown fix id. One fix runs at a time.</summary>
    public async Task<SetupFixResult?> ApplyAsync(string id, CancellationToken ct)
    {
        if (!FixIds.Contains(id)) return null;
        if (!environment.IsSupported) return new SetupFixResult(false, "Not supported on this platform.", checker.Check());

        await _gate.WaitAsync(ct);
        try
        {
            var (ok, message) = id switch
            {
                SetupFixIds.EnvVar => SetEnvVar(),
                SetupFixIds.UserCfg => AddUserCfgLines(),
                SetupFixIds.RestartLauncher => await RestartLauncherAsync(ct),
                SetupFixIds.Firewall => await AllowThroughFirewallAsync(ct),
                _ => Disable(),
            };
            return new SetupFixResult(ok, message, checker.Check());
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            logger?.LogWarning(ex, "[setup] fix {Fix} failed", id);
            return new SetupFixResult(false, ex.Message, checker.Check());
        }
        finally
        {
            _gate.Release();
        }
    }

    private (bool, string) SetEnvVar()
    {
        environment.SetUserEnvVar(SetupChecker.EnvVar, "true");
        logger?.LogInformation("[setup] set the user environment variable {Name}=true", SetupChecker.EnvVar);
        return (true, $"Set {SetupChecker.EnvVar}=true. Restart the RSI Launcher so it picks it up.");
    }

    private (bool, string) AddUserCfgLines()
    {
        var changed = new List<string>();
        var state = game.Current;
        foreach (var install in state.Installs)
        {
            var before = UserCfgFile.Read(install.Dir);
            var after = UserCfgFile.Apply(before, GamePaths.DefaultGrpcPort(install.Channel), checker.RequiredPortFor(install, state));
            if (after == before) continue;
            UserCfgFile.Write(install.Dir, after);
            changed.Add(install.Channel);
            logger?.LogInformation("[setup] added the telemetry lines to user.cfg in {Dir}", install.Dir);
        }
        // The gRPC address follows the port in user.cfg.
        game.Refresh(rescanInstalls: true);
        return changed.Count > 0
            ? (true, $"Updated user.cfg for {string.Join(", ", changed)}. A running game needs a restart to read it.")
            : (true, "user.cfg already had everything it could add.");
    }

    private async Task<(bool, string)> RestartLauncherAsync(CancellationToken ct)
    {
        if (environment.FindLauncher() is not { } launcher) return (false, "The RSI Launcher isn't running. Start it, and it picks up the variable.");
        logger?.LogInformation("[setup] restarting the RSI Launcher (pid {Pid})", launcher.Pid);
        var env = new Dictionary<string, string>();
        if (environment.GetUserEnvVar(SetupChecker.EnvVar) is { } value) env[SetupChecker.EnvVar] = value;
        return await environment.RestartLauncherAsync(launcher, env, ct);
    }

    private async Task<(bool, string)> AllowThroughFirewallAsync(CancellationToken ct)
    {
        if (firewall is not { LanEnabled: true, ExePath: { } exe }) return (false, "LAN access is off, so no firewall rule is needed.");
        try
        {
            return await environment.AllowThroughFirewallAsync(exe, firewall.Port, ct);
        }
        finally
        {
            checker.InvalidateFirewall();
        }
    }

    /// <summary>Undo: removes the variable and only the user.cfg lines this app added. The firewall rule stays, it is for the LAN, not the game.</summary>
    private (bool, string) Disable()
    {
        environment.SetUserEnvVar(SetupChecker.EnvVar, null);
        logger?.LogInformation("[setup] removed the user environment variable {Name}", SetupChecker.EnvVar);
        foreach (var install in game.Current.Installs)
        {
            var before = UserCfgFile.Read(install.Dir);
            var after = UserCfgFile.Remove(before);
            if (after == before) continue;
            UserCfgFile.Write(install.Dir, after);
            logger?.LogInformation("[setup] removed the added telemetry lines from user.cfg in {Dir}", install.Dir);
        }
        game.Refresh(rescanInstalls: true);
        return (true, "Telemetry disabled: removed the environment variable and the user.cfg lines sc-data-tunnel added. Restart the RSI Launcher to apply it.");
    }
}
