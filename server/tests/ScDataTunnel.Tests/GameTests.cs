using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;

namespace ScDataTunnel.Tests;

/// <summary>A locator that returns whatever the test sets.</summary>
internal sealed class FakeLocator : IGameLocator
{
    public List<RunningGame> Running { get; set; } = [];
    public List<GameInstall> Installs { get; set; } = [];
    public int InstallScans;

    public IReadOnlyList<RunningGame> FindRunning() => Running.ToArray();

    public IReadOnlyList<GameInstall> FindInstalls(IEnumerable<string> extraRoots)
    {
        InstallScans++;
        return Installs.ToArray();
    }

    public static GameInstall Install(string channel, string build = "b1", int? port = null, string? exePath = null) =>
        new(channel, $@"D:\Games\StarCitizen\{channel}", exePath ?? $@"D:\Games\StarCitizen\{channel}\Bin64\StarCitizen.exe",
            new BuildManifest("sc-alpha-4.10.0", build, "13220821", "4.10.201.48085", "public"), port);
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
    public void Reads_the_port_from_user_cfg(string text, int? expected) =>
        Assert.Equal(expected, GamePaths.ParseUserCfgPort(text));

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
    public void Real_locator_finds_this_machine_when_installed()
    {
        // Read-only smoke test of the Windows locator. Skips on machines without the game.
        var installs = new WindowsGameLocator(null).FindInstalls([]);
        if (installs.Count == 0) Assert.Skip("no Star Citizen install found");
        Assert.All(installs, i => Assert.True(File.Exists(i.ExePath)));
        TestContext.Current.SendDiagnosticMessage(string.Join("; ", installs.Select(i => $"{i.Channel} {i.Manifest?.Branch} port {i.GrpcPort}")));
    }
}
