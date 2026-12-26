using System.Runtime.Versioning;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Setup;

namespace ScDataTunnel.Tests;

/// <summary>A locator that returns whatever the test sets.</summary>
internal sealed class FakeLocator : IGameLocator
{
    public List<RunningGame> Running { get; set; } = [];
    public List<GameInstall> Installs { get; set; } = [];
    public int InstallScans;

    /// <summary>Every scan throws, as when a folder can't be read.</summary>
    public volatile bool Fail;
    public Action? OnScan { get; set; }

    public IReadOnlyList<RunningGame> FindRunning()
    {
        OnScan?.Invoke();
        if (Fail) throw new UnauthorizedAccessException("no access");
        return Running.ToArray();
    }

    public IReadOnlyList<GameInstall> FindInstalls(IEnumerable<string> extraRoots)
    {
        InstallScans++;
        return Installs.ToArray();
    }

    /// <summary>Game.log headers by channel.</summary>
    public Dictionary<string, GameLogHeader> Logs { get; } = [];
    public int LogReads;

    public GameLogHeader? ReadSessionLog(GameInstall install)
    {
        LogReads++;
        return Logs.GetValueOrDefault(install.Channel);
    }

    public static GameInstall Install(string channel, string build = "b1", int? port = null, string? exePath = null, string changelist = "13220821") =>
        new(channel, $@"D:\Games\StarCitizen\{channel}", exePath ?? $@"D:\Games\StarCitizen\{channel}\Bin64\StarCitizen.exe",
            new BuildManifest("sc-alpha-4.10.0", build, changelist, "4.10.201.48085", "public"), port);

    public static GameLogHeader Log(string changelist, DateTimeOffset startedAt, string? exePath = null) =>
        new(startedAt, changelist, "4.10.201.48085", exePath);
}

public class GameLogTests
{
    private const string LiveHeader = """
        <2026-11-24T20:10:31.452Z> BackupNameAttachment=" Build(13220821) 24 Nov 26 (21 10 24)"  -- used by backup system
        <2026-11-24T20:10:31.452Z> Log started on Tue Nov 24 20:10:31 2026
        <2026-11-24T20:10:31.452Z> Built on Nov 18 2026 13:20:14
        <2026-11-24T20:10:31.452Z> Running 64 bit version
        <2026-11-24T20:10:31.452Z> Executable: D:\Games\Star Citizen\StarCitizen\LIVE\Bin64\StarCitizen.exe
        <2026-11-24T20:10:31.452Z> FileVersion: 4.10.201.48085
        <2026-11-24T20:10:31.452Z> ProductVersion: 4.10.201.48085
        <2026-11-24T20:10:31.452Z> [Trace] @env_session:  'pub-sc-alpha-4100-13165946'
        """;

    [Fact]
    public void Parses_the_header()
    {
        var header = GameLogHeader.Parse(LiveHeader.Replace("\n", "\r\n"));
        Assert.Equal(new GameLogHeader(
            new DateTimeOffset(2026, 11, 24, 20, 10, 31, 452, TimeSpan.Zero),
            "13220821", "4.10.201.48085", @"D:\Games\Star Citizen\StarCitizen\LIVE\Bin64\StarCitizen.exe"), header);
    }

    [Fact]
    public void Parses_a_header_cut_short()
    {
        // The game is still writing it: only the first line so far.
        var header = GameLogHeader.Parse(LiveHeader.Split('\n')[0]);
        Assert.Equal("13220821", header?.Changelist);
        Assert.Null(header?.Version);
    }

    [Theory]
    [InlineData("")]
    [InlineData("<2026-11-24T20:10:31.452Z> Log started on Tue Nov 24 20:10:31 2026")]
    [InlineData("Build(13220821) without a timestamp")]
    public void Rejects_text_without_a_build(string text) => Assert.Null(GameLogHeader.Parse(text));

    [Fact]
    public void Reads_only_the_start_of_a_large_log()
    {
        var dir = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, GameLogHeader.FileName);
        File.WriteAllText(path, LiveHeader + "\n" + new string('x', GameLogHeader.MaxHeaderBytes * 2));
        // The game holds the log open for writing.
        using var writer = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite);
        Assert.Equal("13220821", GameLogHeader.TryRead(dir)?.Changelist);
        Assert.Null(GameLogHeader.TryRead(Path.Combine(dir, "missing")));
    }

    [Fact]
    public void Belongs_only_to_a_session_started_before_it()
    {
        var start = new DateTimeOffset(2026, 11, 24, 20, 10, 0, TimeSpan.Zero);
        var exe = @"D:\Games\StarCitizen\LIVE\Bin64\StarCitizen.exe";
        var running = new RunningGame(1, exe, "LIVE", start);

        Assert.True(FakeLocator.Log("1", start.AddSeconds(20), exe.ToUpperInvariant()).BelongsTo(running));
        Assert.True(FakeLocator.Log("1", start.AddSeconds(-30)).BelongsTo(running)); // clock slack
        Assert.False(FakeLocator.Log("1", start.AddHours(-2)).BelongsTo(running)); // previous session's log
        Assert.False(FakeLocator.Log("1", start.AddSeconds(20), @"E:\Other\StarCitizen.exe").BelongsTo(running));
        Assert.True(FakeLocator.Log("1", start.AddHours(-2)).BelongsTo(running with { StartedAt = null }));
    }
}

public class GamePathsTests
{
    [Fact]
    public void Parses_the_build_manifest()
    {
        var manifest = BuildManifest.Parse("""
            {
                "Data": {
                    "Branch": "sc-alpha-4.10.0",
                    "BuildDateStamp": "Wed Nov 18 2026",
                    "BuildId": "80cee23f-e14a-4ecd-8ed8-3b32b208fcd0",
                    "RequestedP4ChangeNum": "13220821",
                    "Shelved_Change": "",
                    "Tag": "public",
                    "Version": "4.10.201.48085"
                }
            }
            """);
        Assert.Equal(new BuildManifest("sc-alpha-4.10.0", "80cee23f-e14a-4ecd-8ed8-3b32b208fcd0", "13220821", "4.10.201.48085", "public"), manifest);
        Assert.Null(BuildManifest.Parse("not json"));
        Assert.Null(BuildManifest.Parse("""{"Other":{}}"""));
    }

    [Theory]
    [InlineData("grpc.client.server.port = 2942\ngrpc.client.server.external = 0", 2942)]
    [InlineData("GRPC.CLIENT.SERVER.PORT 50051\r\n", 50051)]
    [InlineData("-- grpc.client.server.port = 1\ngrpc.client.server.port=3000 -- note", 3000)]
    [InlineData("grpc.client.server.port = 1\ngrpc.client.server.port = 2", 2)]
    [InlineData("server.game.telemetry.enabled = 1", null)]
    [InlineData("grpc.client.server.port = 99999", null)]
    [InlineData("grpc.client.server.port2942", null)]
    [InlineData("grpc.client.server.port = 2942 ; note\ngrpc.client.server.port = nope", 2942)]
    public void Reads_the_port_from_user_cfg(string text, int? expected)
    {
        Assert.Equal(expected, GamePaths.ParseUserCfgPort(text));
        // The setup page reads the same file, and must see the same port.
        Assert.Equal(expected, UserCfgFile.Check(text, null).Port);
    }

    [Theory]
    [InlineData("server.game.telemetry.passphrase = alpha-bravo-charlie\n", "alpha-bravo-charlie")]
    [InlineData("SERVER.GAME.TELEMETRY.PASSPHRASE two words  \r\n", "two words")]
    [InlineData("server.game.telemetry.passphrase=a--b;c -- note", "a--b;c")]
    [InlineData("server.game.telemetry.passphrase = one\nserver.game.telemetry.passphrase = two", "two")]
    [InlineData("-- server.game.telemetry.passphrase = commented", null)]
    [InlineData("server.game.telemetry.passphrase =", null)]
    [InlineData("server.game.telemetry.enabled = 1", null)]
    public void Reads_the_passphrase_from_user_cfg(string text, string? expected) =>
        Assert.Equal(expected, GamePaths.ParseUserCfgPassphrase(text));

    [Theory]
    [InlineData("""<Attributes Version="35"><Attr name="A" value="1"/><Attr name="GameTelemetryPassphrase" value="alpha-bravo-charlie"/></Attributes>""", "alpha-bravo-charlie")]
    [InlineData("""<Attributes Version="35"><Attr name="GameTelemetryPassphrase" value=""/></Attributes>""", null)]
    [InlineData("""<Attributes Version="35"><Attr name="A" value="1"/></Attributes>""", null)]
    [InlineData("not xml", null)]
    public void Reads_the_passphrase_from_the_profile(string xml, string? expected) =>
        Assert.Equal(expected, GamePaths.ParseProfilePassphrase(xml));

    [Fact]
    public void User_cfg_passphrase_wins_over_the_profile()
    {
        var dir = Directory.CreateTempSubdirectory("scdt-pass-").FullName;
        try
        {
            Assert.Null(GamePaths.ReadTelemetryPassphrase(dir));

            var attributes = Path.Combine(dir, GamePaths.ProfileAttributesPath);
            Directory.CreateDirectory(Path.GetDirectoryName(attributes)!);
            File.WriteAllText(attributes, """<Attributes Version="35"><Attr name="GameTelemetryPassphrase" value="from-profile"/></Attributes>""");
            File.WriteAllText(Path.Combine(dir, "USER.cfg"), "grpc.client.server.port = 2942\n");
            Assert.Equal("from-profile", GamePaths.ReadTelemetryPassphrase(dir));

            File.WriteAllText(Path.Combine(dir, "USER.cfg"), "server.game.telemetry.passphrase = from-cfg\n");
            Assert.Equal("from-cfg", GamePaths.ReadTelemetryPassphrase(dir));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Finds_install_roots_in_the_launcher_log()
    {
        var log = """
            { "t":"2026-04-07 20:20:30.368", "[main][info] ": "[Installer] Installing Star Citizen LIVE 4.7.0-live.11576750 at D:\\Games\\Star Citizen\\StarCitizen (force DP: false)"  },
            { "t":"2026-04-07 20:20:30.368", "[main][info] ": "[LauncherSupport::validateNonExistantDirectories] D:\\Games\\Star Citizen,D:\\Games\\Star Citizen\\StarCitizen,D:\\Games\\Star Citizen\\StarCitizen\\LIVE"  },
            { "t":"2026-04-08 10:00:00.000", "[main][info] ": "something at E:\\RSI\\StarCitizen\\PTU"  },
            """;
        Assert.Equal([@"D:\Games\Star Citizen\StarCitizen", @"E:\RSI\StarCitizen"], GamePaths.ParseLauncherLog(log));
    }

    [Theory]
    [InlineData(@"D:\Games\Star Citizen\StarCitizen\LIVE\Bin64\StarCitizen.exe", "LIVE")]
    [InlineData(@"C:\RSI\StarCitizen\ptu\Bin64\StarCitizen.exe", "PTU")]
    [InlineData(@"C:\elsewhere\StarCitizen.exe", null)]
    [InlineData(null, null)]
    public void Gets_the_channel_from_the_exe_path(string? path, string? channel) =>
        Assert.Equal(channel, GamePaths.ChannelFromExe(path));

    [Fact]
    public void Build_key_falls_back_to_the_exe_size_and_time()
    {
        var exe = Path.Combine(Path.GetTempPath(), $"sc-dt-{Guid.NewGuid():N}.exe");
        File.WriteAllBytes(exe, new byte[123]);
        try
        {
            var install = new GameInstall("LIVE", Path.GetDirectoryName(exe)!, exe, null, null);
            Assert.StartsWith("123-", install.BuildKey());
            Assert.Equal("b1", FakeLocator.Install("LIVE").BuildKey());
        }
        finally
        {
            File.Delete(exe);
        }
    }

    [Fact]
    public void Describes_the_build()
    {
        var status = GameStatus.From(new GameState([FakeLocator.Install("LIVE")], null, FakeLocator.Install("LIVE")));
        Assert.Equal("LIVE 4.10.0 (13220821)", status.Describe());
        Assert.False(status.Running);
        Assert.Null(GameStatus.From(GameState.Empty).Describe());
    }

    [Theory]
    [InlineData("[]")]
    [InlineData("1")]
    [InlineData("null")]
    [InlineData("{ broken")]
    [InlineData("""{ "Data": { "Branch": "\ud800" } }""")]
    public void A_manifest_that_is_not_one_is_ignored(string json) => Assert.Null(BuildManifest.Parse(json));

    [Fact]
    [SupportedOSPlatform("windows")]
    public void A_manifest_it_may_not_read_is_ignored()
    {
        var dir = TempDir.Create();
        var path = Path.Combine(dir, BuildManifest.FileName);
        File.WriteAllText(path, """{ "Data": { "Branch": "b" } }""");
        using (FileFaults.DenyRead(path)) Assert.Null(BuildManifest.TryRead(dir));
        Assert.NotNull(BuildManifest.TryRead(dir));
    }
}

public class GameMonitorTests
{
    [Fact]
    public void Prefers_the_running_channel_then_live()
    {
        var locator = new FakeLocator { Installs = [FakeLocator.Install("PTU"), FakeLocator.Install("LIVE")] };
        var monitor = new GameMonitor(locator, "auto");
        var changes = new List<GameState>();
        monitor.Changed += changes.Add;

        monitor.Refresh(rescanInstalls: true);
        Assert.Equal("LIVE", monitor.Current.Active?.Channel);
        Assert.Null(monitor.Current.Running);

        locator.Running = [new RunningGame(42, @"D:\Games\StarCitizen\PTU\Bin64\StarCitizen.exe", "PTU")];
        monitor.Refresh(rescanInstalls: false);
        Assert.Equal("PTU", monitor.Current.Active?.Channel);
        Assert.Equal(42, monitor.Current.Running?.Pid);

        var scans = locator.InstallScans;
        monitor.Refresh(rescanInstalls: false);
        Assert.Equal(scans, locator.InstallScans); // nothing changed: no rescan, no event
        Assert.Equal(2, changes.Count);
    }

    [Fact]
    public void A_configured_channel_wins()
    {
        var locator = new FakeLocator
        {
            Installs = [FakeLocator.Install("PTU"), FakeLocator.Install("LIVE")],
            Running = [new RunningGame(1, null, "LIVE")],
        };
        var monitor = new GameMonitor(locator, "ptu");
        monitor.Refresh(rescanInstalls: true);
        Assert.Equal("PTU", monitor.Current.Active?.Channel);
    }

    [Fact]
    public void Auto_target_follows_the_active_channel()
    {
        var locator = new FakeLocator { Installs = [FakeLocator.Install("LIVE"), FakeLocator.Install("PTU", port: 50052)] };
        var monitor = new GameMonitor(locator, "auto");
        monitor.Refresh(rescanInstalls: true);
        var target = new TelemetryTarget("auto", monitor);
        Assert.Equal("127.0.0.1:2942", target.Address);

        string? changed = null;
        target.Changed += a => changed = a;
        locator.Running = [new RunningGame(7, null, "PTU")];
        monitor.Refresh(rescanInstalls: false);
        Assert.Equal("127.0.0.1:50052", target.Address);
        Assert.Equal("127.0.0.1:50052", changed);
    }

    [Fact]
    public void Reads_the_session_log_once_it_belongs_to_the_running_game()
    {
        var start = DateTimeOffset.UtcNow.AddMinutes(-1);
        var locator = new FakeLocator { Installs = [FakeLocator.Install("LIVE")] };
        locator.Logs["LIVE"] = FakeLocator.Log("13000000", start.AddHours(-3)); // left over from yesterday
        var monitor = new GameMonitor(locator, "auto");
        monitor.Refresh(rescanInstalls: true);
        Assert.Equal(0, locator.LogReads); // not running: not read

        locator.Running = [new RunningGame(5, null, "LIVE", start)];
        monitor.Refresh(rescanInstalls: false);
        Assert.Null(monitor.Current.Session);

        locator.Logs["LIVE"] = FakeLocator.Log("13220821", start.AddSeconds(3));
        monitor.Refresh(rescanInstalls: false);
        Assert.Equal("13220821", monitor.Current.Session?.Changelist);
        var status = GameStatus.From(monitor.Current);
        Assert.Equal("13220821", status.SessionChangelist);
        Assert.False(status.PatchedSinceLaunch);

        var reads = locator.LogReads;
        monitor.Refresh(rescanInstalls: false);
        Assert.Equal(reads, locator.LogReads); // known: not read again

        locator.Running = [];
        monitor.Refresh(rescanInstalls: false);
        Assert.Null(monitor.Current.Session);
    }

    [Fact]
    public void Reports_a_patch_applied_while_the_game_runs()
    {
        var start = DateTimeOffset.UtcNow.AddMinutes(-10);
        var locator = new FakeLocator
        {
            Installs = [FakeLocator.Install("LIVE")],
            Running = [new RunningGame(5, null, "LIVE", start)],
        };
        locator.Logs["LIVE"] = FakeLocator.Log("13220821", start);
        var monitor = new GameMonitor(locator, "auto");
        monitor.Refresh(rescanInstalls: true);
        Assert.False(monitor.Current.PatchedSinceLaunch);

        locator.Installs = [FakeLocator.Install("LIVE", "b2", changelist: "13230000")];
        monitor.Refresh(rescanInstalls: true);
        Assert.True(monitor.Current.PatchedSinceLaunch);
        var status = GameStatus.From(monitor.Current);
        Assert.Equal("13230000", status.Changelist);
        Assert.Equal("13220821", status.SessionChangelist);
        Assert.Equal("LIVE 4.10.201.48085 (13220821), restart for 13230000", status.Describe());
    }

    [Fact]
    public void Real_locator_finds_this_machine_when_installed()
    {
        // Read-only smoke test of the Windows locator. Skips on machines without the game.
        var installs = new WindowsGameLocator(null).FindInstalls([]);
        if (installs.Count == 0) Assert.Skip("no Star Citizen install found");
        Assert.All(installs, i => Assert.True(File.Exists(i.ExePath)));
        TestContext.Current.SendDiagnosticMessage(string.Join("; ", installs.Select(i => $"{i.Channel} {i.Manifest?.Branch} port {i.GrpcPort}")));
    }

    [Fact]
    public void Real_game_logs_parse_when_installed()
    {
        var locator = new WindowsGameLocator(null);
        var logs = locator.FindInstalls([])
            .Where(i => File.Exists(Path.Combine(i.Dir, GameLogHeader.FileName)))
            .Select(i => (i.Channel, Header: locator.ReadSessionLog(i)))
            .ToArray();
        if (logs.Length == 0) Assert.Skip("no Game.log found");
        Assert.All(logs, l => Assert.NotNull(l.Header?.Changelist));
        TestContext.Current.SendDiagnosticMessage(string.Join("; ", logs.Select(l => $"{l.Channel} {l.Header}")));
    }

    [Fact]
    public async Task A_failed_first_scan_does_not_stop_the_app_and_is_retried()
    {
        var ct = TestContext.Current.CancellationToken;
        var locator = new FakeLocator { Installs = [FakeLocator.Install("LIVE")], Fail = true };
        using var monitor = new GameMonitor(locator, "auto");
        var found = new TaskCompletionSource();
        monitor.Changed += _ => found.TrySetResult();
        await monitor.StartAsync(ct);
        locator.Fail = false;
        await found.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        await monitor.StopAsync(ct);
        Assert.Equal("LIVE", monitor.Current.Active?.Channel);
    }

    [Fact]
    public async Task Scans_run_one_at_a_time()
    {
        var ct = TestContext.Current.CancellationToken;
        var running = 0;
        var most = 0;
        var locator = new FakeLocator
        {
            OnScan = () =>
            {
                var now = Interlocked.Increment(ref running);
                InterlockedMax(ref most, now);
                Thread.Sleep(50);
                Interlocked.Decrement(ref running);
            },
        };
        using var monitor = new GameMonitor(locator, "auto");
        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(() => monitor.Refresh(rescanInstalls: true), ct)));
        Assert.Equal(1, most);
    }

    private static void InterlockedMax(ref int target, int value)
    {
        int seen;
        while ((seen = Volatile.Read(ref target)) < value && Interlocked.CompareExchange(ref target, value, seen) != seen)
        {
        }
    }
}
