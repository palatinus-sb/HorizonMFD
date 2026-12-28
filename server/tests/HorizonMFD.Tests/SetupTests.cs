using System.Text;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Setup;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Tests;

/// <summary>An environment that records what the assistant changes.</summary>
internal sealed class FakeSetupEnvironment : ISetupEnvironment
{
    public bool IsSupported { get; set; } = true;
    public Dictionary<string, string> Vars { get; } = [];
    public DateTimeOffset? LastWrite { get; set; }
    public LauncherProcess? Launcher { get; set; }
    public List<IReadOnlyDictionary<string, string>> Restarts { get; } = [];

    public string? GetUserEnvVar(string name) => Vars.GetValueOrDefault(name);

    public void SetUserEnvVar(string name, string? value)
    {
        if (value is null) Vars.Remove(name);
        else Vars[name] = value;
        LastWrite = DateTimeOffset.UtcNow;
    }

    public DateTimeOffset? UserEnvLastWrite() => LastWrite;
    public LauncherProcess? FindLauncher() => Launcher;

    /// <summary>Listening ports by PID; null makes <see cref="ListeningPorts"/> report "can't tell".</summary>
    public Dictionary<int, int[]>? Listening { get; set; } = [];

    public IReadOnlyList<int>? ListeningPorts(int pid) => Listening is null ? null : Listening.GetValueOrDefault(pid, []);

    public Task<(bool Ok, string Message)> RestartLauncherAsync(
        LauncherProcess launcher, IReadOnlyDictionary<string, string> environment, CancellationToken ct)
    {
        Restarts.Add(environment);
        Launcher = launcher with { StartedAt = DateTimeOffset.UtcNow };
        return Task.FromResult((true, "Restarted the RSI Launcher."));
    }

    /// <summary>Null makes <see cref="ReadFirewall"/> report "can't read".</summary>
    public FirewallState? Firewall { get; set; }

    public int FirewallReads { get; private set; }

    public List<(string Exe, int Port)> FirewallFixes { get; } = [];

    public FirewallState? ReadFirewall(string exePath, int port)
    {
        FirewallReads++;
        return Firewall;
    }

    public Task<(bool Ok, string Message)> AllowThroughFirewallAsync(string exePath, int port, CancellationToken ct)
    {
        FirewallFixes.Add((exePath, port));
        Firewall = new FirewallState(true, [new FirewallRule(HorizonMFD.Core.Setup.Firewall.RuleName, true, true, FirewallProfiles.Private)]);
        return Task.FromResult((true, "Added."));
    }
}

public class FirewallTests
{
    private static readonly FirewallTarget Target = new(@"C:\Apps\HorizonMFD\current\HorizonMFD.exe", 3000, LanEnabled: true);

    private static FirewallRule Rule(bool allow, FirewallProfiles profiles, bool enabled = true) => new("rule", enabled, allow, profiles);

    private static SetupCheck Check(params FirewallRule[] rules) =>
        SetupChecker.CheckFirewall(Target, supported: true, new FirewallState(true, rules));

    [Fact]
    public void No_rule_is_not_confirmed_yet_and_offers_the_fix()
    {
        // Security software or policies outside the rules may still let devices in, so it isn't a failure.
        var check = Check();
        Assert.Equal(CheckStatus.Waiting, check.Status);
        Assert.StartsWith("Not confirmed yet", check.Detail, StringComparison.Ordinal);
        Assert.Equal(SetupFixIds.Firewall, check.Fix?.Id);
    }

    [Fact]
    public void A_device_that_connected_proves_it_even_against_the_rules()
    {
        var client = new LanClient(System.Net.IPAddress.Parse("192.168.0.50"), DateTimeOffset.UtcNow);
        var check = SetupChecker.CheckFirewall(Target, true, new FirewallState(true, [Rule(false, FirewallProfiles.Private)]), client);
        Assert.Equal(CheckStatus.Ok, check.Status);
        Assert.Contains("192.168.0.50", check.Detail, StringComparison.Ordinal);
        Assert.Null(check.Fix);
        // Also when the rules can't be read.
        Assert.Equal(CheckStatus.Ok, SetupChecker.CheckFirewall(Target, true, null, client).Status);
    }

    [Fact]
    public void The_title_does_not_claim_a_result()
    {
        Assert.DoesNotContain("can connect", Check().Title, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void An_allow_rule_for_private_networks_passes()
    {
        Assert.Equal(CheckStatus.Ok, Check(Rule(true, FirewallProfiles.Private | FirewallProfiles.Public)).Status);
    }

    [Fact]
    public void Public_only_or_disabled_rules_do_not_count()
    {
        Assert.Equal(CheckStatus.Waiting, Check(Rule(true, FirewallProfiles.Public), Rule(true, FirewallProfiles.Private, enabled: false)).Status);
    }

    [Fact]
    public void A_block_rule_wins_over_an_allow_rule()
    {
        var check = Check(Rule(true, FirewallProfiles.Private), Rule(false, FirewallProfiles.Private | FirewallProfiles.Public));
        Assert.Equal(CheckStatus.Failed, check.Status);
        Assert.StartsWith("Blocked", check.Detail, StringComparison.Ordinal);
        Assert.NotNull(check.Fix);
    }

    [Fact]
    public void A_firewall_that_is_off_passes()
    {
        Assert.Equal(CheckStatus.Ok, SetupChecker.CheckFirewall(Target, true, new FirewallState(false, [])).Status);
    }

    [Fact]
    public void Skipped_when_lan_is_off_unsupported_or_unreadable()
    {
        Assert.Equal(CheckStatus.Skipped, SetupChecker.CheckFirewall(Target with { LanEnabled = false }, true, new FirewallState(true, [])).Status);
        Assert.Equal(CheckStatus.Skipped, SetupChecker.CheckFirewall(null, true, null).Status);
        Assert.Equal(CheckStatus.Skipped, SetupChecker.CheckFirewall(Target, false, null).Status);
        Assert.Equal(CheckStatus.Skipped, SetupChecker.CheckFirewall(Target, true, null).Status);
    }

    [Theory]
    [InlineData(@"C:\Apps\HorizonMFD\current\HorizonMFD.exe", null, 6, true)]
    [InlineData(@"c:\apps\HORIZONMFD\current\horizonmfd.exe", "*", 256, true)]
    [InlineData(@"C:\Other\app.exe", "3000", 6, false)]
    [InlineData(null, "3000", 6, true)]
    [InlineData("", "80,2990-3010", 6, true)]
    [InlineData(null, "*", 6, false)]
    [InlineData(null, "3001", 6, false)]
    [InlineData(@"C:\Apps\HorizonMFD\current\HorizonMFD.exe", null, 17, false)]
    public void Rules_apply_to_the_exe_or_an_explicit_port(string? program, string? ports, int protocol, bool expected) =>
        Assert.Equal(expected, Firewall.Applies(program, ports, protocol, Target.ExePath!, Target.Port));

    [Fact]
    public void The_fix_replaces_the_apps_rules_with_one_for_private_networks()
    {
        var command = Firewall.FixCommand(Target.ExePath!, 3000);
        Assert.Contains("delete rule name=all program=\"C:\\Apps\\HorizonMFD\\current\\HorizonMFD.exe\"", command, StringComparison.Ordinal);
        Assert.EndsWith("dir=in action=allow program=\"C:\\Apps\\HorizonMFD\\current\\HorizonMFD.exe\" protocol=TCP localport=3000 profile=private", command, StringComparison.Ordinal);
    }

    [Fact]
    public void The_firewall_can_be_read_on_windows()
    {
        if (!OperatingSystem.IsWindows())
        {
            Assert.Skip("Windows only");
            return;
        }
        var state = new WindowsSetupEnvironment().ReadFirewall(Environment.ProcessPath!, 3000);
        Assert.NotNull(state);
    }
}

public class UserCfgFileTests
{
    [Fact]
    public void Adds_the_lines_to_an_empty_file_with_markers()
    {
        var text = UserCfgFile.Apply("", defaultPort: 2942, requiredPort: null);
        Assert.Equal(
            "-- added by HorizonMFD\r\ngrpc.client.server.port = 2942\r\n-- added by HorizonMFD\r\nserver.game.telemetry.enabled = 1\r\n"
            + "-- added by HorizonMFD\r\nserver.game.telemetry.trigger.actions.enabled = 1\r\n",
            text);
        Assert.True(UserCfgFile.Check(text, null).Ok);
        Assert.Equal(2942, GamePaths.ParseUserCfgPort(text));
    }

    [Fact]
    public void Keeps_user_lines_and_their_newline_style()
    {
        const string original = "r_DisplayInfo = 2\n-- my own comment\nsys_maxFPS 120\n\n";
        var text = UserCfgFile.Apply(original, 50051, null);
        Assert.StartsWith("r_DisplayInfo = 2\n-- my own comment\nsys_maxFPS 120\n-- added", text);
        Assert.DoesNotContain("\r\n", text);
        Assert.Equal(50051, UserCfgFile.Check(text, null).Port);
    }

    [Fact]
    public void Is_idempotent_and_keeps_a_user_port_in_auto_mode()
    {
        const string original = "grpc.client.server.port 4000\r\n";
        var once = UserCfgFile.Apply(original, 2942, requiredPort: null);
        Assert.Equal(once, UserCfgFile.Apply(once, 2942, null));
        var state = UserCfgFile.Check(once, null);
        Assert.Equal(4000, state.Port);
        Assert.False(state.PortIsOurs);
        Assert.True(state.Ok);
        Assert.DoesNotContain("= 2942", once);
    }

    [Fact]
    public void Reports_a_conflicting_user_port_without_changing_it()
    {
        const string original = "grpc.client.server.port = 4000\r\nserver.game.telemetry.enabled = 1\r\n";
        var state = UserCfgFile.Check(original, requiredPort: 2942);
        Assert.True(state.PortConflict);
        Assert.False(state.Ok);
        Assert.Equal(original, UserCfgFile.Apply(original, 2942, 2942));
    }

    [Fact]
    public void Replaces_its_own_port_line_when_the_required_port_changes()
    {
        var first = UserCfgFile.Apply("", 2942, null);
        var second = UserCfgFile.Apply(first, 2942, requiredPort: 50051);
        Assert.Equal(50051, UserCfgFile.Check(second, 50051).Port);
        Assert.Equal(3, second.Split(UserCfgFile.Marker).Length - 1);
    }

    [Fact]
    public void Leaves_game_actions_as_the_user_set_them()
    {
        const string original = "server.game.telemetry.trigger.actions.enabled = 0\n";
        var text = UserCfgFile.Apply(original, 2942, null);
        Assert.True(UserCfgFile.Check(text, null).Ok);
        Assert.Equal("0", UserCfgFile.Check(text, null).Actions);
        Assert.Equal(text, UserCfgFile.Apply(text, 2942, null));
    }

    [Fact]
    public void Adds_only_the_game_actions_line_where_telemetry_is_on()
    {
        const string telemetry = "grpc.client.server.port = 2942\nserver.game.telemetry.enabled = 1\n";
        var state = UserCfgFile.Check(telemetry, null);
        Assert.True(state.TelemetryOk);
        Assert.False(state.Ok);
        var text = UserCfgFile.Apply(telemetry, 2942, null);
        Assert.Equal(telemetry + "-- added by HorizonMFD\nserver.game.telemetry.trigger.actions.enabled = 1\n", text);
        Assert.True(UserCfgFile.Check(text, null).Ok);

        // Allowed in the game's own options: nothing to add.
        Assert.True(UserCfgFile.Check(telemetry, null, actionsInGame: true).Ok);
        Assert.Equal(telemetry, UserCfgFile.Apply(telemetry, 2942, null, actionsInGame: true));
    }

    [Fact]
    public void Allows_game_actions_on_request_with_only_that_line()
    {
        const string original = "server.game.telemetry.trigger.actions.enabled = 0\n";
        var text = UserCfgFile.AllowActions(original);
        Assert.Equal(original + "-- added by HorizonMFD\nserver.game.telemetry.trigger.actions.enabled = 1\n", text);
        Assert.Equal("1", UserCfgFile.Check(text, null).Actions);
        Assert.Equal(text, UserCfgFile.AllowActions(text));
        Assert.Equal(original, UserCfgFile.Remove(text));
    }

    [Fact]
    public void Enables_telemetry_when_the_user_turned_it_off()
    {
        var text = UserCfgFile.Apply("server.game.telemetry.enabled = 0\n", 2942, null);
        Assert.True(UserCfgFile.Check(text, null).TelemetryEnabled);
        Assert.StartsWith("server.game.telemetry.enabled = 0\n", text);
    }

    [Fact]
    public void Remove_drops_only_the_lines_it_added()
    {
        const string original = "r_DisplayInfo = 2\r\ngrpc.client.server.port 4000\r\n";
        var applied = UserCfgFile.Apply(original, 2942, null);
        Assert.Equal(original, UserCfgFile.Remove(applied));
        Assert.Equal("", UserCfgFile.Remove(UserCfgFile.Apply("", 2942, null)));
        Assert.Same(original, UserCfgFile.Remove(original));
    }

    [Fact]
    public void Reads_and_writes_the_existing_file_regardless_of_case()
    {
        var dir = TempDir.Create();
        File.WriteAllText(Path.Combine(dir, "USER.cfg"), "a = 1\r\n");
        Assert.Equal("a = 1\r\n", UserCfgFile.Read(dir));
        UserCfgFile.Write(dir, "b = 2\r\n");
        Assert.Equal("b = 2\r\n", File.ReadAllText(Path.Combine(dir, "USER.cfg")));
        Assert.Equal(["USER.cfg", "USER.cfg" + UserCfgFile.BackupSuffix], Directory.GetFiles(dir).Select(Path.GetFileName).Order());

        var empty = TempDir.Create();
        Assert.Equal("", UserCfgFile.Read(empty));
        UserCfgFile.Write(empty, "c = 3\r\n");
        Assert.True(File.Exists(Path.Combine(empty, "user.cfg")));
    }

    public static TheoryData<string, byte[]> Encodings()
    {
        const string line = "-- hangerő\r\n";
        return new()
        {
            { "Windows-1250", [.. "-- hanger"u8, 0xF5, .. "\r\n"u8] },
            { "UTF-8", Encoding.UTF8.GetBytes(line) },
            { "UTF-8 with a mark", [.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(line)] },
            { "UTF-16", [.. Encoding.Unicode.Preamble, .. Encoding.Unicode.GetBytes(line)] },
        };
    }

    [Theory]
    [MemberData(nameof(Encodings))]
    public void Keeps_the_bytes_of_accented_letters(string encoding, byte[] original)
    {
        var dir = TempDir.Create();
        var path = Path.Combine(dir, "USER.cfg");
        File.WriteAllBytes(path, original);

        UserCfgFile.Write(dir, UserCfgFile.Apply(UserCfgFile.Read(dir), 2942, null));
        var changed = File.ReadAllBytes(path);
        Assert.True(changed.AsSpan().StartsWith(original), encoding);
        Assert.True(UserCfgFile.Check(UserCfgFile.Read(dir), null).Ok);

        UserCfgFile.Write(dir, UserCfgFile.Remove(UserCfgFile.Read(dir)));
        Assert.Equal(original, File.ReadAllBytes(path));
        UserCfgFile.DropBackup(dir);
        Assert.Equal([path], Directory.GetFiles(dir));
    }

    [Fact]
    public void Reads_a_setting_right_after_a_byte_order_mark()
    {
        var dir = TempDir.Create();
        File.WriteAllText(Path.Combine(dir, "USER.cfg"), "grpc.client.server.port = 4000\r\n", Encoding.UTF8);
        Assert.Equal(4000, UserCfgFile.Check(UserCfgFile.Read(dir), null).Port);
    }

    [Fact]
    public void Remove_keeps_a_line_the_user_wrote_after_our_marker()
    {
        Assert.Equal("r_DisplayInfo = 2\r\nb = 1\r\n",
            UserCfgFile.Remove($"{UserCfgFile.Marker}\r\nr_DisplayInfo = 2\r\n{UserCfgFile.Marker}\r\ngrpc.client.server.port = 2942\r\nb = 1\r\n"));
    }

    [Fact]
    public void Keeps_a_copy_of_the_file_before_the_first_change()
    {
        var dir = TempDir.Create();
        var path = Path.Combine(dir, "USER.cfg");
        File.WriteAllText(path, "a = 1");
        UserCfgFile.Write(dir, UserCfgFile.Apply("a = 1", 2942, null));
        UserCfgFile.Write(dir, "b = 2\r\n");
        Assert.Equal("a = 1", File.ReadAllText(path + UserCfgFile.BackupSuffix));

        // Different from the copy: kept. The same again: not needed any more.
        UserCfgFile.DropBackup(dir);
        Assert.True(File.Exists(path + UserCfgFile.BackupSuffix));
        UserCfgFile.Write(dir, "a = 1\r\n");
        UserCfgFile.DropBackup(dir);
        Assert.Equal([path], Directory.GetFiles(dir));
    }
}

public class GameLogScannerTests
{
    private static readonly DateTimeOffset Session = new(2026, 11, 24, 20, 10, 31, TimeSpan.Zero);

    [Fact]
    public void Finds_the_line_across_appends()
    {
        var dir = TempDir.Create();
        var log = Path.Combine(dir, GameLogHeader.FileName);
        File.WriteAllText(log, "<2026-11-24T20:10:31.452Z> Log started\n<2026-11-24T20:10:35.000Z> [Notice] Service 'sc.game.tele");
        var scanner = new GameLogScanner();
        Assert.False(scanner.HasRegistered(dir, Session));

        File.AppendAllText(log, "metry.v1.GameTelemetryService' registered\n");
        Assert.True(scanner.HasRegistered(dir, Session));

        // Stays found without reading again, until a new session starts.
        File.WriteAllText(log, "<2026-11-24T21:00:00.000Z> Log started\n");
        Assert.True(scanner.HasRegistered(dir, Session));
        Assert.False(scanner.HasRegistered(dir, Session.AddHours(1)));
    }

    [Fact]
    public void Starts_over_when_the_log_is_rewritten()
    {
        var dir = TempDir.Create();
        var log = Path.Combine(dir, GameLogHeader.FileName);
        File.WriteAllText(log, new string('x', 10_000));
        var scanner = new GameLogScanner();
        Assert.False(scanner.HasRegistered(dir, Session));

        File.WriteAllText(log, GameLogScanner.RegisteredLine);
        Assert.True(scanner.HasRegistered(dir, Session));
    }

    [Fact]
    public void Missing_log_is_not_registered() => Assert.False(new GameLogScanner().HasRegistered(TempDir.Create(), Session));
}

public class SetupCheckerTests
{
    private readonly FakeLocator _locator = new();
    private readonly FakeSetupEnvironment _env = new();
    private readonly GameMonitor _monitor;
    private readonly TelemetryStore _store = new(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 100);
    private readonly string _live = TempDir.Create();

    public SetupCheckerTests() => _monitor = new GameMonitor(_locator, "auto");

    private SetupChecker Checker(string grpcAddress = "auto") =>
        new(_monitor, _env, _store, new TelemetryTarget(grpcAddress, _monitor), new GameLogScanner());

    private GameInstall LiveInstall() =>
        new("LIVE", _live, Path.Combine(_live, "Bin64", "StarCitizen.exe"), null, null);

    private void SetInstalled() => SetGame(running: false);

    private void SetGame(bool running, DateTimeOffset? sessionStart = null, int pid = 42)
    {
        var install = LiveInstall();
        _locator.Installs = [install];
        _locator.Running = running ? [new RunningGame(pid, install.ExePath, "LIVE", sessionStart?.AddSeconds(-5))] : [];
        _locator.Logs.Clear();
        if (sessionStart is { } start) _locator.Logs["LIVE"] = FakeLocator.Log("13220821", start, install.ExePath);
        _monitor.Refresh(rescanInstalls: true);
    }

    private static SetupCheck Get(SetupReport report, string id) => report.Checks.Single(c => c.Id == id);

    [Fact]
    public void Lists_the_checks_in_order()
    {
        var report = Checker().Check();
        Assert.Equal(
            [SetupIds.Install, SetupIds.EnvVar, SetupIds.LauncherRestarted, SetupIds.UserCfg, SetupIds.GameActions, SetupIds.GameRunning,
             SetupIds.ServiceRegistered, SetupIds.PortReachable, SetupIds.FramesFlowing, SetupIds.Firewall],
            report.Checks.Select(c => c.Id));
        Assert.True(report.Supported);
    }

    [Fact]
    public void Nothing_set_up_fails_with_fixes_and_skips_what_depends_on_it()
    {
        var report = Checker().Check();
        Assert.Equal(SetupIds.Install, report.FirstProblem);
        Assert.Equal(CheckStatus.Failed, Get(report, SetupIds.Install).Status);
        Assert.Equal(SetupFixIds.EnvVar, Get(report, SetupIds.EnvVar).Fix?.Id);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.LauncherRestarted).Status);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.UserCfg).Status);
        Assert.Equal(CheckStatus.Waiting, Get(report, SetupIds.GameRunning).Status);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.ServiceRegistered).Status);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.PortReachable).Status);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.FramesFlowing).Status);
    }

    [Fact]
    public void Launcher_started_before_the_variable_needs_a_restart()
    {
        SetInstalled();
        _env.Vars[SetupChecker.EnvVar] = "true";
        _env.LastWrite = DateTimeOffset.UtcNow;
        _env.Launcher = new LauncherProcess(7, @"C:\RSI Launcher.exe", DateTimeOffset.UtcNow.AddHours(-1));

        var check = Get(Checker().Check(), SetupIds.LauncherRestarted);
        Assert.Equal(CheckStatus.Failed, check.Status);
        Assert.Equal(SetupFixIds.RestartLauncher, check.Fix?.Id);

        _env.Launcher = _env.Launcher with { StartedAt = DateTimeOffset.UtcNow.AddMinutes(1) };
        Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.LauncherRestarted).Status);

        _env.Launcher = null;
        Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.LauncherRestarted).Status);
    }

    [Fact]
    public void A_registered_service_overrides_the_restart_hint()
    {
        var start = DateTimeOffset.UtcNow.AddMinutes(-1);
        SetGame(running: true, sessionStart: start);
        File.WriteAllText(Path.Combine(_live, GameLogHeader.FileName), GameLogScanner.RegisteredLine);
        _env.Vars[SetupChecker.EnvVar] = "true";
        _env.LastWrite = DateTimeOffset.UtcNow;
        _env.Launcher = new LauncherProcess(7, null, DateTimeOffset.UtcNow.AddHours(-1));

        var report = Checker().Check();
        Assert.Equal(CheckStatus.Ok, Get(report, SetupIds.LauncherRestarted).Status);
        Assert.Equal(CheckStatus.Ok, Get(report, SetupIds.ServiceRegistered).Status);
        // Registered, but the port only opens once the player has loaded in.
        Assert.Equal(CheckStatus.Waiting, Get(report, SetupIds.PortReachable).Status);
    }

    /// <summary>Game 42 running on LIVE, service registered, not connected.</summary>
    private SetupCheck PortCheck(string grpcAddress = "auto")
    {
        SetGame(running: true, sessionStart: DateTimeOffset.UtcNow.AddMinutes(-1));
        File.WriteAllText(Path.Combine(_live, GameLogHeader.FileName), GameLogScanner.RegisteredLine);
        _env.Vars[SetupChecker.EnvVar] = "true";
        if (grpcAddress != "auto") _store.SetGrpcAddress(grpcAddress);
        return Get(Checker(grpcAddress).Check(), SetupIds.PortReachable);
    }

    [Fact]
    public void Port_not_open_yet_is_waiting_not_failed()
    {
        var check = PortCheck();
        Assert.Equal(CheckStatus.Waiting, check.Status);
        Assert.Contains("2942", check.Detail);
        Assert.Contains("loaded in", check.Detail);
    }

    [Fact]
    public void Unrelated_listeners_and_unknown_tables_are_waiting()
    {
        _env.Listening = new() { [42] = [61234] };
        Assert.Equal(CheckStatus.Waiting, PortCheck().Status);

        _env.Listening = null;
        Assert.Equal(CheckStatus.Waiting, PortCheck().Status);
    }

    [Fact]
    public void Open_port_waits_for_frames_even_after_an_earlier_refusal()
    {
        _env.Listening = new() { [42] = [2942] };
        var fresh = PortCheck();
        Assert.Equal(CheckStatus.Waiting, fresh.Status);
        Assert.Contains("spawned", fresh.Detail);

        // Left over from before the port opened; the client retries shortly.
        _store.MarkDisconnected("Unavailable: Error connecting to subchannel. (refused)");
        Assert.Equal(CheckStatus.Waiting, PortCheck().Status);
    }

    [Fact]
    public void Open_port_that_rejects_the_stream_fails()
    {
        _env.Listening = new() { [42] = [2942] };
        _store.MarkDisconnected("Unimplemented: Method not found");
        var check = PortCheck();
        Assert.Equal(CheckStatus.Failed, check.Status);
        Assert.Contains("Unimplemented: Method not found", check.Detail);
    }

    [Fact]
    public void Listening_on_another_telemetry_port_is_a_mismatch()
    {
        _env.Listening = new() { [42] = [61234, 50051] };
        var check = PortCheck("127.0.0.1:2942");
        Assert.Equal(CheckStatus.Failed, check.Status);
        Assert.Contains("50051", check.Detail);
        Assert.Contains("127.0.0.1:2942", check.Detail);
    }

    [Fact]
    public void Service_not_registered_waits_then_fails()
    {
        _env.Vars[SetupChecker.EnvVar] = "true";
        SetGame(running: true, sessionStart: DateTimeOffset.UtcNow.AddSeconds(-10));
        Assert.Equal(CheckStatus.Waiting, Get(Checker().Check(), SetupIds.ServiceRegistered).Status);
        Assert.Equal(CheckStatus.Waiting, Get(Checker().Check(), SetupIds.PortReachable).Status);

        // A new process: the monitor keeps the session of a PID it already tracks.
        SetGame(running: true, sessionStart: DateTimeOffset.UtcNow - SetupChecker.RegisterTimeout - TimeSpan.FromMinutes(1), pid: 43);
        Assert.Equal(CheckStatus.Failed, Get(Checker().Check(), SetupIds.ServiceRegistered).Status);
    }

    [Fact]
    public void User_cfg_check_offers_the_fix_or_reports_a_conflict()
    {
        SetInstalled();
        var missing = Get(Checker().Check(), SetupIds.UserCfg);
        Assert.Equal(CheckStatus.Failed, missing.Status);
        Assert.Equal(SetupFixIds.UserCfg, missing.Fix?.Id);
        Assert.Contains("LIVE", missing.Detail);

        File.WriteAllText(Path.Combine(_live, "user.cfg"), "grpc.client.server.port = 4000\nserver.game.telemetry.enabled = 1\nserver.game.telemetry.trigger.actions.enabled = 1\n");
        Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.UserCfg).Status);

        var conflict = Get(Checker("127.0.0.1:2942").Check(), SetupIds.UserCfg);
        Assert.Equal(CheckStatus.Failed, conflict.Status);
        Assert.Null(conflict.Fix);
        Assert.Contains("4000", conflict.Detail);
    }

    /// <summary>Set up before the app knew game actions: the same step and fix as for telemetry.</summary>
    [Fact]
    public void User_cfg_check_asks_for_the_game_actions_line_where_telemetry_is_on()
    {
        SetInstalled();
        _env.Vars[SetupChecker.EnvVar] = "true";
        const string telemetry = "grpc.client.server.port = 2942\nserver.game.telemetry.enabled = 1\n";
        File.WriteAllText(Path.Combine(_live, "user.cfg"), telemetry);
        var report = Checker().Check();
        Assert.Equal(SetupIds.UserCfg, report.FirstProblem);
        var check = Get(report, SetupIds.UserCfg);
        Assert.Equal(CheckStatus.Failed, check.Status);
        Assert.Equal(SetupFixIds.UserCfg, check.Fix?.Id);
        Assert.Contains("Telemetry is on for LIVE", check.Detail);
        // Only the line that is missing.
        var step = Assert.Single(check.Manual);
        Assert.Contains(UserCfgFile.ActionsKey, step);
        Assert.DoesNotContain(UserCfgFile.PortKey, step);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.GameActions).Status);

        foreach (var value in new[] { "0", "1" })
        {
            File.WriteAllText(Path.Combine(_live, "user.cfg"), $"{telemetry}{UserCfgFile.ActionsKey} = {value}\n");
            Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.UserCfg).Status);
        }
    }

    [Fact]
    public void Game_actions_can_stay_off()
    {
        SetInstalled();
        _env.Vars[SetupChecker.EnvVar] = "true";
        File.WriteAllText(Path.Combine(_live, "user.cfg"), "grpc.client.server.port = 2942\nserver.game.telemetry.enabled = 1\nserver.game.telemetry.trigger.actions.enabled = 0\n");
        var report = Checker().Check();
        var off = Get(report, SetupIds.GameActions);
        Assert.Equal(CheckStatus.Waiting, off.Status);
        Assert.Equal(SetupFixIds.GameActions, off.Fix?.Id);
        Assert.Contains("LIVE", off.Detail);
        // Not the thing to fix next: launching the game is.
        Assert.Equal(SetupIds.GameRunning, report.FirstProblem);

        // Turned on in the game's own options: no line needed.
        File.WriteAllText(Path.Combine(_live, "user.cfg"), "grpc.client.server.port = 2942\nserver.game.telemetry.enabled = 1\n");
        var profile = Path.Combine(_live, GamePaths.ProfileAttributesPath);
        Directory.CreateDirectory(Path.GetDirectoryName(profile)!);
        File.WriteAllText(profile, """<Attributes><Attr name="GameTelemetryTriggerActions" value="1"/></Attributes>""");
        Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.GameActions).Status);
        Assert.Equal(CheckStatus.Ok, Get(Checker().Check(), SetupIds.UserCfg).Status);
    }

    [Fact]
    public void A_fixed_address_only_constrains_the_active_channel()
    {
        var ptuDir = TempDir.Create();
        File.WriteAllText(Path.Combine(_live, "user.cfg"), "grpc.client.server.port = 2942\nserver.game.telemetry.enabled = 1\nserver.game.telemetry.trigger.actions.enabled = 1\n");
        File.WriteAllText(Path.Combine(ptuDir, "USER.cfg"), "grpc.client.server.port = 50051\nserver.game.telemetry.enabled = 1\nserver.game.telemetry.trigger.actions.enabled = 1\n");
        _locator.Installs = [LiveInstall(), new("PTU", ptuDir, Path.Combine(ptuDir, "Bin64", "StarCitizen.exe"), null, null)];
        _monitor.Refresh(rescanInstalls: true);

        Assert.Equal(CheckStatus.Ok, Get(Checker("127.0.0.1:2942").Check(), SetupIds.UserCfg).Status);
    }
    [Fact]
    public void Frames_flowing_once_connected()
    {
        _store.Ingest(Frames.Decode(Frames.Actor()));
        var report = Checker().Check();
        Assert.Equal(CheckStatus.Ok, Get(report, SetupIds.PortReachable).Status);
        Assert.Equal(CheckStatus.Ok, Get(report, SetupIds.FramesFlowing).Status);
    }

    [Fact]
    public void Unsupported_platform_skips_the_environment_checks()
    {
        _env.IsSupported = false;
        var report = Checker().Check();
        Assert.False(report.Supported);
        Assert.Equal(CheckStatus.Skipped, Get(report, SetupIds.EnvVar).Status);
    }
}

public class WindowsSetupEnvironmentTests
{
    [Fact]
    public void Lists_the_ports_a_process_listens_on()
    {
        if (!OperatingSystem.IsWindows())
        {
            Assert.Skip("Windows only");
            return;
        }
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
            var ports = new WindowsSetupEnvironment().ListeningPorts(Environment.ProcessId);
            Assert.NotNull(ports);
            Assert.Contains(port, ports);
            Assert.DoesNotContain(port, new WindowsSetupEnvironment().ListeningPorts(int.MaxValue - 1) ?? []);
        }
        finally
        {
            listener.Stop();
        }
    }
}
internal static class TempDir
{
    public static string Create()
    {
        var dir = Path.Combine(Path.GetTempPath(), "horizonmfd-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }
}

public class SetupFixerTests
{
    private readonly FakeLocator _locator = new();
    private readonly FakeSetupEnvironment _env = new();
    private readonly GameMonitor _monitor;
    private readonly SetupFixer _fixer;
    private readonly string _live = TempDir.Create();
    private readonly string _ptu = TempDir.Create();

    public SetupFixerTests()
    {
        _locator.Installs =
        [
            new("LIVE", _live, Path.Combine(_live, "Bin64", "StarCitizen.exe"), null, null),
            new("PTU", _ptu, Path.Combine(_ptu, "Bin64", "StarCitizen.exe"), null, null),
        ];
        _monitor = new GameMonitor(_locator, "auto");
        _monitor.Refresh(rescanInstalls: true);
        var store = new TelemetryStore(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 100);
        var checker = new SetupChecker(_monitor, _env, store, new TelemetryTarget("auto", _monitor), new GameLogScanner(), Firewall);
        _fixer = new SetupFixer(checker, _env, _monitor, firewall: Firewall);
    }

    private static readonly FirewallTarget Firewall = new(@"C:\Apps\HorizonMFD.exe", 3000, LanEnabled: true);

    [Fact]
    public async Task Allows_the_app_through_the_firewall_and_rereads_the_rules()
    {
        _env.Firewall = new FirewallState(true, []);
        var before = await _fixer.ApplyAsync(SetupFixIds.EnvVar, TestContext.Current.CancellationToken);
        Assert.Equal(CheckStatus.Waiting, Get(before!.Report, SetupIds.Firewall).Status);

        var result = await _fixer.ApplyAsync(SetupFixIds.Firewall, TestContext.Current.CancellationToken);
        Assert.True(result!.Ok);
        Assert.Equal((Firewall.ExePath!, 3000), Assert.Single(_env.FirewallFixes));
        // The cached "no rule" result is dropped, so the report shows the new rule.
        Assert.Equal(CheckStatus.Ok, Get(result.Report, SetupIds.Firewall).Status);
        Assert.Equal(2, _env.FirewallReads);
    }

    private static SetupCheck Get(SetupReport report, string id) => report.Checks.Single(c => c.Id == id);

    [Fact]
    public async Task Sets_the_variable()
    {
        var result = await _fixer.ApplyAsync(SetupFixIds.EnvVar, TestContext.Current.CancellationToken);
        Assert.True(result!.Ok);
        Assert.Equal("true", _env.Vars[SetupChecker.EnvVar]);
        Assert.Equal(CheckStatus.Ok, Get(result.Report, SetupIds.EnvVar).Status);
    }

    [Fact]
    public async Task Adds_user_cfg_lines_with_each_channels_port_and_rescans()
    {
        File.WriteAllText(Path.Combine(_ptu, "USER.cfg"), "r_DisplayInfo = 2\r\n");
        var scans = _locator.InstallScans;

        var result = await _fixer.ApplyAsync(SetupFixIds.UserCfg, TestContext.Current.CancellationToken);
        Assert.True(result!.Ok);
        Assert.Equal(2942, GamePaths.ParseUserCfgPort(File.ReadAllText(Path.Combine(_live, "user.cfg"))));
        var ptu = File.ReadAllText(Path.Combine(_ptu, "USER.cfg"));
        Assert.StartsWith("r_DisplayInfo = 2\r\n", ptu);
        Assert.Equal(50051, GamePaths.ParseUserCfgPort(ptu));
        Assert.Equal(CheckStatus.Ok, Get(result.Report, SetupIds.UserCfg).Status);
        Assert.True(_locator.InstallScans > scans);
    }

    [Fact]
    public async Task Adds_the_game_actions_line_to_an_earlier_setup()
    {
        var ct = TestContext.Current.CancellationToken;
        const string telemetry = "grpc.client.server.port = 2942\r\nserver.game.telemetry.enabled = 1\r\n";
        const string off = telemetry + "server.game.telemetry.trigger.actions.enabled = 0\r\n";
        File.WriteAllText(Path.Combine(_live, "user.cfg"), telemetry);
        File.WriteAllText(Path.Combine(_ptu, "user.cfg"), off);

        var result = await _fixer.ApplyAsync(SetupFixIds.UserCfg, ct);
        Assert.True(result!.Ok);
        Assert.Contains("LIVE", result.Message);
        Assert.Equal(CheckStatus.Ok, Get(result.Report, SetupIds.UserCfg).Status);
        Assert.True(GamePaths.ReadTriggerActions(_live));
        Assert.Equal(off, File.ReadAllText(Path.Combine(_ptu, "user.cfg")));

        await _fixer.ApplyAsync(SetupFixIds.Disable, ct);
        Assert.Equal(telemetry, File.ReadAllText(Path.Combine(_live, "user.cfg")));
    }

    [Fact]
    public async Task Allows_game_actions_only_where_they_are_off()
    {
        var ct = TestContext.Current.CancellationToken;
        const string telemetry = "grpc.client.server.port = 2942\r\nserver.game.telemetry.enabled = 1\r\n";
        File.WriteAllText(Path.Combine(_live, "user.cfg"), telemetry);
        const string allowed = "server.game.telemetry.trigger.actions.enabled = 1";
        File.WriteAllText(Path.Combine(_ptu, "user.cfg"), allowed);

        var result = await _fixer.ApplyAsync(SetupFixIds.GameActions, ct);
        Assert.True(result!.Ok);
        Assert.Contains("LIVE", result.Message);
        Assert.DoesNotContain("PTU", result.Message);
        Assert.Equal(CheckStatus.Ok, Get(result.Report, SetupIds.GameActions).Status);
        Assert.Equal(allowed, File.ReadAllText(Path.Combine(_ptu, "user.cfg")));

        await _fixer.ApplyAsync(SetupFixIds.Disable, ct);
        Assert.Equal(telemetry, File.ReadAllText(Path.Combine(_live, "user.cfg")));
        Assert.Equal(allowed, File.ReadAllText(Path.Combine(_ptu, "user.cfg")));
    }

    [Fact]
    public async Task Disable_undoes_only_its_own_changes()
    {
        var ct = TestContext.Current.CancellationToken;
        File.WriteAllText(Path.Combine(_live, "user.cfg"), "r_DisplayInfo = 2\r\n");
        await _fixer.ApplyAsync(SetupFixIds.EnvVar, ct);
        await _fixer.ApplyAsync(SetupFixIds.UserCfg, ct);

        var result = await _fixer.ApplyAsync(SetupFixIds.Disable, ct);
        Assert.True(result!.Ok);
        Assert.False(_env.Vars.ContainsKey(SetupChecker.EnvVar));
        Assert.Equal("r_DisplayInfo = 2\r\n", File.ReadAllText(Path.Combine(_live, "user.cfg")));
        Assert.Equal("", File.ReadAllText(Path.Combine(_ptu, "user.cfg")));
        Assert.Single(Directory.GetFiles(_live));
    }

    [Fact]
    public async Task Restarts_the_launcher_with_the_variable()
    {
        var ct = TestContext.Current.CancellationToken;
        var none = await _fixer.ApplyAsync(SetupFixIds.RestartLauncher, ct);
        Assert.False(none!.Ok);

        _env.Vars[SetupChecker.EnvVar] = "true";
        _env.Launcher = new LauncherProcess(7, @"C:\RSI\RSI Launcher.exe", DateTimeOffset.UtcNow.AddHours(-1));
        var result = await _fixer.ApplyAsync(SetupFixIds.RestartLauncher, ct);
        Assert.True(result!.Ok);
        Assert.Equal("true", Assert.Single(_env.Restarts)[SetupChecker.EnvVar]);
    }

    [Fact]
    public async Task Unknown_fix_is_null() => Assert.Null(await _fixer.ApplyAsync("format-c", TestContext.Current.CancellationToken));
}