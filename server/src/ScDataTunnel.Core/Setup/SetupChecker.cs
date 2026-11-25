using System.Globalization;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Setup;

/// <summary>
/// Runs the setup checks from docs/PLAN.md 2.9, in order. Only reads: the user environment, process
/// info, <c>user.cfg</c>, <c>Game.log</c> and the telemetry status.
/// </summary>
public sealed class SetupChecker(
    GameMonitor game,
    ISetupEnvironment environment,
    TelemetryStore store,
    TelemetryTarget target,
    GameLogScanner gameLog,
    TimeProvider? time = null)
{
    public const string EnvVar = "GRPC_CLIENT_SERVER_ENABLED";

    /// <summary>The game registers the service within seconds of launch; after this long it isn't coming.</summary>
    public static readonly TimeSpan RegisterTimeout = TimeSpan.FromMinutes(3);

    /// <summary>Same threshold as the tray's amber state.</summary>
    public static readonly TimeSpan FramesStaleAfter = TimeSpan.FromSeconds(5);

    private readonly TimeProvider _time = time ?? TimeProvider.System;

    /// <summary>The port the app connects to when <c>grpcAddress</c> is fixed; null in <c>auto</c> mode, where any port in <c>user.cfg</c> is used.</summary>
    public int? RequiredPort => target.IsAuto ? null : PortOf(target.Address);

    /// <summary>
    /// The port <paramref name="install"/>'s <c>user.cfg</c> must set: <see cref="RequiredPort"/> for the
    /// active channel (the one the app connects to), any port for the others.
    /// </summary>
    public int? RequiredPortFor(GameInstall install, GameState state) =>
        state.Active?.Channel == install.Channel ? RequiredPort : null;

    public SetupReport Check()
    {
        var state = game.Current;
        var status = store.Status;
        var now = _time.GetUtcNow();
        var checks = new List<SetupCheck>();

        var registered = state is { Running: not null, Session: { } session, Active: { } active } && gameLog.HasRegistered(active.Dir, session.StartedAt);

        checks.Add(CheckInstall(state));
        var envVar = CheckEnvVar();
        checks.Add(envVar);
        checks.Add(CheckRestarts(state, envVar.Status == CheckStatus.Ok, registered));
        checks.Add(CheckUserCfg(state));
        checks.Add(CheckRunning(state));
        checks.Add(CheckRegistered(state, registered, now));
        checks.Add(CheckPort(state, status, registered));
        checks.Add(CheckFrames(status, now));

        var problem = checks.FirstOrDefault(c => c.Status is CheckStatus.Failed or CheckStatus.Waiting);
        return new SetupReport(checks, problem?.Id, environment.IsSupported);
    }

    private static SetupCheck CheckInstall(GameState state)
    {
        const string title = "Star Citizen install found";
        if (state.Installs.Count == 0)
        {
            return new(SetupIds.Install, CheckStatus.Failed, title,
                "No StarCitizen folder with LIVE, PTU or EPTU was found. Start the game once from the RSI Launcher, or set the folder in the settings.",
                ["Set \"gameDir\" in %APPDATA%\\sc-data-tunnel\\settings.json to your StarCitizen folder (the one holding LIVE), then restart sc-data-tunnel."]);
        }
        var channels = string.Join(", ", state.Installs.Select(i => i.Channel));
        var root = GamePaths.RootFromExe(state.Installs[0].ExePath) ?? state.Installs[0].Dir;
        return new(SetupIds.Install, CheckStatus.Ok, title, $"{channels} in {root}", []);
    }

    private SetupCheck CheckEnvVar()
    {
        const string title = $"{EnvVar} is set";
        string[] manual =
        [
            "Open PowerShell and run: [Environment]::SetEnvironmentVariable('GRPC_CLIENT_SERVER_ENABLED', 'true', 'User')",
            "Or: Settings → System → About → Advanced system settings → Environment Variables → New (user variable).",
        ];
        if (!environment.IsSupported)
        {
            return new(SetupIds.EnvVar, CheckStatus.Skipped, title, "Can't be checked on this platform yet.", manual);
        }
        var value = environment.GetUserEnvVar(EnvVar);
        if (string.Equals(value?.Trim(), "true", StringComparison.OrdinalIgnoreCase))
        {
            return new(SetupIds.EnvVar, CheckStatus.Ok, title, "Set to true in your user environment.", []);
        }
        return new(SetupIds.EnvVar, CheckStatus.Failed, title,
            value is null
                ? "The game only starts its telemetry server when this user environment variable is true."
                : $"It is \"{value}\", but must be true.",
            manual,
            new SetupFix(SetupFixIds.EnvVar, "Set it", $"Set the user environment variable {EnvVar}=true? No admin rights are needed."));
    }

    /// <summary>The launcher, and the game it starts, only see the variable if started after it was set.</summary>
    private SetupCheck CheckRestarts(GameState state, bool envVarOk, bool registered)
    {
        const string title = "RSI Launcher restarted since then";
        string[] manual = ["Quit the RSI Launcher from its tray icon (closing the window is not enough), then start it again."];
        if (!envVarOk) return new(SetupIds.LauncherRestarted, CheckStatus.Skipped, title, "Needs the environment variable first.", manual);
        if (registered) return new(SetupIds.LauncherRestarted, CheckStatus.Ok, title, "The running game has its telemetry server enabled.", []);

        var setAt = environment.UserEnvLastWrite();
        var launcher = environment.FindLauncher();
        if (launcher?.StartedAt is { } launcherStart && setAt is { } set && launcherStart < set)
        {
            return new(SetupIds.LauncherRestarted, CheckStatus.Failed, title,
                $"The RSI Launcher was started before the environment last changed ({Local(set)}), so it doesn't have the variable.",
                manual,
                new SetupFix(SetupFixIds.RestartLauncher, "Restart the launcher",
                    "Close the RSI Launcher (including its tray icon) and start it again? A running download or patch will be interrupted."));
        }
        if (state.Running?.StartedAt is { } gameStart && setAt is { } setBefore && gameStart < setBefore)
        {
            return new(SetupIds.LauncherRestarted, CheckStatus.Failed, title,
                "The game was started before the environment variable was set. Quit the game, then launch it again.",
                ["Quit Star Citizen and launch it again from the RSI Launcher."]);
        }
        return new(SetupIds.LauncherRestarted, CheckStatus.Ok, title,
            launcher is null ? "The RSI Launcher isn't running; it picks up the variable when started." : "Started after the variable was set.", []);
    }

    private SetupCheck CheckUserCfg(GameState state)
    {
        const string title = "Telemetry enabled in user.cfg";
        if (state.Installs.Count == 0) return new(SetupIds.UserCfg, CheckStatus.Skipped, title, "Needs the game install first.", []);

        var missing = new List<string>();
        var conflicts = new List<string>();
        var manual = new List<string>();
        foreach (var install in state.Installs)
        {
            var required = RequiredPortFor(install, state);
            var cfg = UserCfgFile.Check(ReadCfg(install.Dir), required);
            if (cfg.Ok) continue;
            var port = required ?? cfg.Port ?? GamePaths.DefaultGrpcPort(install.Channel);
            manual.Add($"Add to {Path.Combine(install.Dir, "user.cfg")}: \"{UserCfgFile.PortKey} = {port}\" and \"{UserCfgFile.TelemetryKey} = 1\"");
            if (cfg.PortConflict) conflicts.Add($"{install.Channel} sets port {cfg.Port}, but grpcAddress uses {required}");
            else missing.Add(install.Channel);
        }
        if (missing.Count == 0 && conflicts.Count == 0)
        {
            return new(SetupIds.UserCfg, CheckStatus.Ok, title, $"Set for {string.Join(", ", state.Installs.Select(i => i.Channel))}.", []);
        }
        var detail = string.Join(". ", new[]
        {
            missing.Count > 0 ? $"Missing for {string.Join(", ", missing)}" : null,
            conflicts.Count > 0 ? $"{string.Join("; ", conflicts)}: change one of them" : null,
        }.OfType<string>()) + ".";
        return new(SetupIds.UserCfg, CheckStatus.Failed, title, detail, manual,
            missing.Count > 0
                ? new SetupFix(SetupFixIds.UserCfg, "Add the lines",
                    $"Add the telemetry lines to user.cfg for {string.Join(", ", missing)}? Existing lines are kept, and the added ones are marked so they can be removed again.")
                : null);
    }

    private static SetupCheck CheckRunning(GameState state)
    {
        const string title = "Game running";
        if (state.Running is not { } running)
        {
            return new(SetupIds.GameRunning, CheckStatus.Waiting, title, "Launch Star Citizen from the RSI Launcher.", []);
        }
        var channel = running.Channel ?? state.Active?.Channel ?? "unknown channel";
        return new(SetupIds.GameRunning, CheckStatus.Ok, title, $"{channel}, process {running.Pid}.", []);
    }

    private static SetupCheck CheckRegistered(GameState state, bool registered, DateTimeOffset now)
    {
        const string title = "Telemetry service started";
        if (state.Running is null) return new(SetupIds.ServiceRegistered, CheckStatus.Skipped, title, "Needs the game running.", []);
        if (registered) return new(SetupIds.ServiceRegistered, CheckStatus.Ok, title, "Game.log shows the telemetry service registered.", []);
        if (state.Session is not { } session)
        {
            return new(SetupIds.ServiceRegistered, CheckStatus.Waiting, title, "Waiting for the game to write its Game.log.", []);
        }
        if (now - session.StartedAt > RegisterTimeout)
        {
            return new(SetupIds.ServiceRegistered, CheckStatus.Failed, title,
                "The game has been running for a while without starting its telemetry server. Check the steps above, then restart the launcher and the game.",
                [$"Game.log should contain: {GameLogScanner.RegisteredLine}"]);
        }
        return new(SetupIds.ServiceRegistered, CheckStatus.Waiting, title, "Waiting for the game to start its telemetry server.", []);
    }

    private SetupCheck CheckPort(GameState state, TelemetryStatus status, bool registered)
    {
        const string title = "Connected to the game";
        if (status.Connected) return new(SetupIds.PortReachable, CheckStatus.Ok, title, $"Connected to {status.GrpcAddress}.", []);
        if (state.Running is null) return new(SetupIds.PortReachable, CheckStatus.Skipped, title, "Needs the game running.", []);
        if (!registered)
        {
            return new(SetupIds.PortReachable, CheckStatus.Waiting, title, $"Will connect to {status.GrpcAddress} once the telemetry server is up.", []);
        }
        // The game registers the service at launch but only opens the port once the player has
        // loaded in, so until it listens a refused connection is expected, not a failure.
        var targetPort = PortOf(status.GrpcAddress);
        var listening = environment.ListeningPorts(state.Running.Pid) ?? [];
        if (targetPort is { } wanted && listening.Contains(wanted))
        {
            // The port is open. "Connected" only turns true with the first frame, so an open stream
            // waiting for frames (menus, not spawned) looks the same as a pending connection. An
            // Unavailable error can be left over from before the port opened (the client retries
            // within 15 s). Only an answer from the game that rejects the call is a real failure.
            if (status.LastError is { } error && !error.StartsWith("Unavailable", StringComparison.Ordinal) && error != "target changed")
            {
                return new(SetupIds.PortReachable, CheckStatus.Failed, title,
                    $"The game listens on port {wanted}, but rejects the telemetry stream: {error}.", []);
            }
            return new(SetupIds.PortReachable, CheckStatus.Waiting, title,
                $"The game is listening on port {wanted}. Telemetry starts once you've spawned in.", []);
        }
        // The game may listen on unrelated ports too, so only a known telemetry port counts as a mismatch.
        int[] telemetryPorts = [GamePaths.LiveGrpcPort, GamePaths.TestGrpcPort, .. state.Active?.GrpcPort is { } cfg ? [cfg] : Array.Empty<int>()];
        if (listening.FirstOrDefault(telemetryPorts.Contains) is var other and > 0)
        {
            return new(SetupIds.PortReachable, CheckStatus.Failed, title,
                $"The game listens on port {other}, but sc-data-tunnel connects to {status.GrpcAddress}. Set grpcAddress to \"auto\", or make the port in user.cfg match.",
                [$"In %APPDATA%\\sc-data-tunnel\\settings.json, set \"grpcAddress\" to \"auto\" or \"127.0.0.1:{other}\", then restart sc-data-tunnel."]);
        }
        var port = targetPort is { } p ? $" ({p})" : "";
        return new(SetupIds.PortReachable, CheckStatus.Waiting, title,
            $"The game opens its telemetry port{port} once you've loaded in. sc-data-tunnel connects then.", []);
    }

    private static SetupCheck CheckFrames(TelemetryStatus status, DateTimeOffset now)
    {
        const string title = "Telemetry flowing";
        if (!status.Connected) return new(SetupIds.FramesFlowing, CheckStatus.Skipped, title, "Needs a connection first.", []);
        if (status.LastFrameAt is { } last && now - last <= FramesStaleAfter)
        {
            return new(SetupIds.FramesFlowing, CheckStatus.Ok, title, $"{status.FramesReceived.ToString("N0", CultureInfo.InvariantCulture)} frames received.", []);
        }
        return new(SetupIds.FramesFlowing, CheckStatus.Waiting, title,
            status.FramesReceived == 0 ? "Connected. Frames start once you have spawned in the game." : "No recent frames (in a menu or loading?).", []);
    }

    private static string ReadCfg(string channelDir)
    {
        try
        {
            return UserCfgFile.Read(channelDir);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return "";
        }
    }

    internal static int? PortOf(string address)
    {
        var colon = address.LastIndexOf(':');
        return colon >= 0 && int.TryParse(address[(colon + 1)..], NumberStyles.None, CultureInfo.InvariantCulture, out var port) ? port : null;
    }

    private static string Local(DateTimeOffset at) => at.ToLocalTime().ToString("g", CultureInfo.CurrentCulture);
}

/// <summary>Check ids, in order.</summary>
public static class SetupIds
{
    public const string Install = "install";
    public const string EnvVar = "envVar";
    public const string LauncherRestarted = "launcherRestarted";
    public const string UserCfg = "userCfg";
    public const string GameRunning = "gameRunning";
    public const string ServiceRegistered = "serviceRegistered";
    public const string PortReachable = "portReachable";
    public const string FramesFlowing = "framesFlowing";
}

/// <summary>Fix ids for <c>POST /setup/fixes/{id}</c>.</summary>
public static class SetupFixIds
{
    public const string EnvVar = "envVar";
    public const string UserCfg = "userCfg";
    public const string RestartLauncher = "restartLauncher";

    /// <summary>Undo: removes the variable and the user.cfg lines this app added.</summary>
    public const string Disable = "disable";
}
