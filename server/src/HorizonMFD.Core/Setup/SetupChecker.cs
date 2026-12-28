using System.Globalization;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Setup;

/// <summary>
/// Runs the setup checks in order. Only reads: the user environment, process
/// info, <c>user.cfg</c>, <c>Game.log</c> and the telemetry status.
/// </summary>
public sealed class SetupChecker(
    GameMonitor game,
    ISetupEnvironment environment,
    TelemetryStore store,
    TelemetryTarget target,
    GameLogScanner gameLog,
    FirewallTarget? firewall = null,
    TimeProvider? time = null,
    LanActivity? lanActivity = null)
{
    public const string EnvVar = "GRPC_CLIENT_SERVER_ENABLED";

    /// <summary>Reading the firewall rules takes a moment, and the page polls, so the result is kept this long.</summary>
    public static readonly TimeSpan FirewallCacheFor = TimeSpan.FromSeconds(30);

    private readonly Lock _firewallLock = new();
    private (DateTimeOffset At, FirewallState? State)? _firewallCache;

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
        var userCfg = CheckUserCfg(state);
        checks.Add(userCfg);
        checks.Add(CheckGameActions(state, linesMissing: userCfg.Fix is not null));
        checks.Add(CheckRunning(state));
        checks.Add(CheckRegistered(state, registered, now));
        checks.Add(CheckPort(state, status, registered));
        checks.Add(CheckFrames(status, now));
        checks.Add(CheckFirewall(
            firewall,
            environment.IsSupported,
            firewall is { LanEnabled: true, ExePath: { } exe } ? ReadFirewall(exe, firewall.Port, now) : null,
            lanActivity?.Last));

        // Someone who turned game actions off may keep them off: everything else works without them.
        var problem = checks.FirstOrDefault(c => c.Status is CheckStatus.Failed or CheckStatus.Waiting && c.Id != SetupIds.GameActions);
        return new SetupReport(checks, problem?.Id, environment.IsSupported);
    }

    private static SetupCheck CheckInstall(GameState state)
    {
        const string title = "Star Citizen install found";
        if (state.Installs.Count == 0)
        {
            return new(SetupIds.Install, CheckStatus.Failed, title,
                "No StarCitizen folder with LIVE, PTU or EPTU was found. Start the game once from the RSI Launcher, or set the folder in the settings.",
                ["Set \"gameDir\" in %APPDATA%\\HorizonMFD\\settings.json to your StarCitizen folder (the one holding LIVE), then restart HorizonMFD."]);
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
        const string title = "Telemetry and game actions set in user.cfg";
        if (state.Installs.Count == 0) return new(SetupIds.UserCfg, CheckStatus.Skipped, title, "Needs the game install first.", []);

        var missing = new List<string>();
        var noActions = new List<string>();
        var conflicts = new List<string>();
        var manual = new List<string>();
        foreach (var install in state.Installs)
        {
            var required = RequiredPortFor(install, state);
            var cfg = UserCfgFile.Check(ReadCfg(install.Dir), required, GamePaths.ReadTriggerActions(install.Dir) == true);
            if (cfg.Ok) continue;
            var port = required ?? cfg.Port ?? GamePaths.DefaultGrpcPort(install.Channel);
            string[] lines =
            [
                .. cfg.TelemetryOk ? Array.Empty<string>() : [$"\"{UserCfgFile.PortKey} = {port}\"", $"\"{UserCfgFile.TelemetryKey} = 1\""],
                .. cfg.ActionsOk ? Array.Empty<string>() : [$"\"{UserCfgFile.ActionsKey} = 1\" (or 0 to keep buttons from triggering game actions)"],
            ];
            manual.Add($"Add to {Path.Combine(install.Dir, "user.cfg")}: {string.Join(", ", lines)}");
            if (cfg.PortConflict) conflicts.Add($"{install.Channel} sets port {cfg.Port}, but grpcAddress uses {required}");
            else if (cfg.TelemetryOk) noActions.Add(install.Channel);
            else missing.Add(install.Channel);
        }
        if (missing.Count == 0 && noActions.Count == 0 && conflicts.Count == 0)
        {
            return new(SetupIds.UserCfg, CheckStatus.Ok, title, $"Set for {string.Join(", ", state.Installs.Select(i => i.Channel))}.", []);
        }
        var detail = string.Join(". ", new[]
        {
            missing.Count > 0 ? $"Missing for {string.Join(", ", missing)}" : null,
            noActions.Count > 0 ? $"Telemetry is on for {string.Join(", ", noActions)}, but the line that lets buttons trigger game actions is missing" : null,
            conflicts.Count > 0 ? $"{string.Join("; ", conflicts)}: change one of them" : null,
        }.OfType<string>()) + ".";
        return new(SetupIds.UserCfg, CheckStatus.Failed, title, detail, manual,
            missing.Count + noActions.Count > 0
                ? new SetupFix(SetupFixIds.UserCfg, "Add the lines",
                    $"Add the missing lines to user.cfg for {string.Join(", ", missing.Concat(noActions))}? They turn on telemetry and let buttons trigger game actions. Existing lines are kept, and the added ones are marked so they can be removed again.")
                : null);
    }

    /// <summary>
    /// Whether the game lets buttons trigger its actions: a line in <c>user.cfg</c>, or the same setting
    /// in the game's own options. The lines <see cref="CheckUserCfg"/> asks for turn it on, so this is only
    /// off for someone who turned it off. Never failed: buttons can press keys instead.
    /// </summary>
    private static SetupCheck CheckGameActions(GameState state, bool linesMissing)
    {
        const string title = "Game actions allowed (optional)";
        if (state.Installs.Count == 0) return new(SetupIds.GameActions, CheckStatus.Skipped, title, "Needs the game install first.", []);
        var off = state.Installs.Where(i => GamePaths.ReadTriggerActions(i.Dir) != true).ToList();
        if (off.Count == 0)
        {
            return new(SetupIds.GameActions, CheckStatus.Ok, title, $"Buttons can trigger game actions in {string.Join(", ", state.Installs.Select(i => i.Channel))}.", []);
        }
        if (linesMissing) return new(SetupIds.GameActions, CheckStatus.Skipped, title, "Needs the user.cfg lines first.", []);
        var channels = string.Join(", ", off.Select(i => i.Channel));
        return new(SetupIds.GameActions, CheckStatus.Waiting, title,
            $"Off for {channels}. Buttons can press keys; turn this on for buttons that trigger a game action directly, without a keybind or the game being in front.",
            [.. off.Select(i => $"Add to {Path.Combine(i.Dir, "user.cfg")}: \"{UserCfgFile.ActionsKey} = 1\"")],
            new SetupFix(SetupFixIds.GameActions, "Allow game actions",
                $"Add a line to user.cfg for {channels} that lets programs connected to the game's telemetry trigger game actions? It is marked so it can be removed again."));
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
                $"The game listens on port {other}, but HorizonMFD connects to {status.GrpcAddress}. Set grpcAddress to \"auto\", or make the port in user.cfg match.",
                [$"In %APPDATA%\\HorizonMFD\\settings.json, set \"grpcAddress\" to \"auto\" or \"127.0.0.1:{other}\", then restart HorizonMFD."]);
        }
        var port = targetPort is { } p ? $" ({p})" : "";
        return new(SetupIds.PortReachable, CheckStatus.Waiting, title,
            $"The game opens its telemetry port{port} once you've loaded in. HorizonMFD connects then.", []);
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

    /// <summary>Forgets the cached firewall rules, after the fix changed them.</summary>
    public void InvalidateFirewall()
    {
        lock (_firewallLock) _firewallCache = null;
    }

    private FirewallState? ReadFirewall(string exePath, int port, DateTimeOffset now)
    {
        lock (_firewallLock)
        {
            if (_firewallCache is { } cached && now - cached.At < FirewallCacheFor) return cached.State;
            var state = environment.ReadFirewall(exePath, port);
            _firewallCache = (now, state);
            return state;
        }
    }

    /// <summary>
    /// Whether devices on the LAN get through Windows Firewall. A device that has connected settles
    /// it: rules alone can mislead, since security software and policies outside them also decide.
    /// Without one, only a block rule counts as failed; no rule is "not confirmed yet" (Windows
    /// may still let it through, or ask). Only rules for private networks count: the app never
    /// asks to be reachable on public ones (café or hotel Wi-Fi).
    /// </summary>
    internal static SetupCheck CheckFirewall(FirewallTarget? target, bool supported, FirewallState? state, LanClient? lastClient = null)
    {
        // Neutral, unlike the other titles: the detail says whether it is the case.
        const string title = "Windows Firewall for devices on your network";
        string[] manual =
        [
            "Windows Security → Firewall & network protection → Allow an app through firewall → Change settings → Allow another app → pick HorizonMFD.exe, and tick Private.",
            "Your Wi-Fi or Ethernet network must be set to Private: Settings → Network & internet → (your network) → Network profile type → Private network.",
        ];
        if (!supported) return new(SetupIds.Firewall, CheckStatus.Skipped, title, "Can't be checked on this platform yet.", []);
        if (target is not { LanEnabled: true })
        {
            return new(SetupIds.Firewall, CheckStatus.Skipped, title, "LAN access is off (\"httpHost\" is a loopback address), so only this PC can connect.", []);
        }
        if (lastClient is not null)
        {
            return new(SetupIds.Firewall, CheckStatus.Ok, title,
                $"Devices can connect: {lastClient.Address} reached HorizonMFD at {Local(lastClient.At)}.", []);
        }
        if (target.ExePath is null || state is null)
        {
            return new(SetupIds.Firewall, CheckStatus.Skipped, title, "Could not read the Windows Firewall rules.", manual);
        }
        if (!state.PrivateEnabled)
        {
            return new(SetupIds.Firewall, CheckStatus.Ok, title, "Windows Firewall is off for private networks.", []);
        }

        var fix = new SetupFix(SetupFixIds.Firewall, "Allow on private networks",
            $"Add a Windows Firewall rule that lets devices on private networks reach HorizonMFD (TCP port {target.Port})? Windows asks for admin rights.");
        if (state.Rules.FirstOrDefault(r => r is { Enabled: true, Allow: false } && r.Profiles.HasFlag(FirewallProfiles.Private)) is { } block)
        {
            return new(SetupIds.Firewall, CheckStatus.Failed, title,
                $"Blocked: the rule \"{block.Name}\" stops phones and tablets on private networks from connecting (Windows adds it when its own prompt is cancelled).",
                manual, fix);
        }
        if (state.Rules.Any(r => r is { Enabled: true, Allow: true } && r.Profiles.HasFlag(FirewallProfiles.Private)))
        {
            return new(SetupIds.Firewall, CheckStatus.Ok, title, $"Allowed: a rule lets devices on private networks reach port {target.Port}.", []);
        }
        return new(SetupIds.Firewall, CheckStatus.Waiting, title,
            "Not confirmed yet: no device on your network has connected since HorizonMFD started, and there is no firewall rule for it. If a phone can't open the address, allow it.",
            manual, fix);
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
    public const string GameActions = "gameActions";
    public const string GameRunning = "gameRunning";
    public const string ServiceRegistered = "serviceRegistered";
    public const string PortReachable = "portReachable";
    public const string FramesFlowing = "framesFlowing";
    public const string Firewall = "firewall";
}

/// <summary>Fix ids for <c>POST /setup/fixes/{id}</c>.</summary>
public static class SetupFixIds
{
    public const string EnvVar = "envVar";
    public const string UserCfg = "userCfg";
    public const string GameActions = "gameActions";
    public const string RestartLauncher = "restartLauncher";
    public const string Firewall = "firewall";

    /// <summary>Undo: removes the variable and the user.cfg lines this app added.</summary>
    public const string Disable = "disable";
}
