using ScDataTunnel.App;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Tests;

public class SettingsTests
{
    private static readonly Func<string, string?> NoEnv = _ => null;

    [Fact]
    public void Creates_the_file_with_defaults_and_reads_it_back()
    {
        var dir = Path.Combine(Path.GetTempPath(), "sc-data-tunnel-tests", Guid.NewGuid().ToString("N"));
        try
        {
            var first = SettingsLoader.Load(dir, NoEnv);
            Assert.Equal(new AppSettings(), first);
            var json = File.ReadAllText(Path.Combine(dir, SettingsLoader.FileName));
            Assert.Contains("\"grpcAddress\": \"auto\"", json);
            Assert.Contains("\"gameDir\": null", json);

            File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "httpPort": 4000, /* comment */ }""");
            Assert.Equal(4000, SettingsLoader.Load(dir, NoEnv).HttpPort);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Environment_variables_override_the_file()
    {
        var env = new Dictionary<string, string?> { ["GRPC_ADDRESS"] = "127.0.0.1:50051", ["HTTP_PORT"] = "8080", ["HTTP_HOST"] = "" };
        var settings = SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault);
        Assert.Equal("127.0.0.1:50051", settings.GrpcAddress);
        Assert.Equal(8080, settings.HttpPort);
        Assert.Equal("127.0.0.1", settings.HttpHost);
    }

    [Fact]
    public void Null_or_blank_strings_in_the_file_fall_back_to_the_defaults()
    {
        var dir = Path.Combine(Path.GetTempPath(), "sc-data-tunnel-tests", Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName),
                """{ "webDir": null, "channel": " ", "httpHost": null, "grpcAddress": "", "gameDir": "" }""");
            Assert.Equal(new AppSettings(), SettingsLoader.Load(dir, NoEnv));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Theory]
    [InlineData("httpPort", 0)]
    [InlineData("httpPort", 70000)]
    [InlineData("eventsBuffer", -1)]
    [InlineData("protoCacheBuilds", 0)]
    public void Out_of_range_numbers_in_the_file_are_rejected(string name, int value)
    {
        var settings = name switch
        {
            "httpPort" => new AppSettings { HttpPort = value },
            "eventsBuffer" => new AppSettings { EventsBuffer = value },
            _ => new AppSettings { ProtoCacheBuilds = value },
        };
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.Validate(settings, "settings.json"));
        Assert.Contains(name, ex.Message);
    }

    [Fact]
    public void Invalid_numbers_are_rejected()
    {
        var env = new Dictionary<string, string?> { ["EVENTS_BUFFER"] = "-1" };
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault));
        Assert.Contains("EVENTS_BUFFER", ex.Message);
    }

    [Theory]
    [InlineData("false", false)]
    [InlineData("0", false)]
    [InlineData(" TRUE ", true)]
    [InlineData("", true)]
    public void Update_checks_can_be_turned_off_from_the_environment(string value, bool expected)
    {
        var env = new Dictionary<string, string?> { ["CHECK_FOR_UPDATES"] = value };
        Assert.Equal(expected, SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault).CheckForUpdates);
        Assert.Throws<InvalidOperationException>(() =>
            SettingsLoader.ApplyEnvironment(new AppSettings(), new Dictionary<string, string?> { ["CHECK_FOR_UPDATES"] = "maybe" }.GetValueOrDefault));
    }
}

public class TrayStatusTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 24, 12, 0, 0, TimeSpan.Zero);

    private static TelemetryStatus Status(bool connected, DateTimeOffset? lastFrame = null, string? error = null) => new()
    {
        Connected = connected,
        GrpcAddress = "127.0.0.1:2942",
        LastFrameAt = lastFrame,
        LastError = error,
        ProtoSource = "bundled",
    };

    [Fact]
    public void Maps_status_to_icon_state()
    {
        Assert.Equal(TrayState.Red, TrayStatus.From(Status(false, Now), Now));
        Assert.Equal(TrayState.Green, TrayStatus.From(Status(true, Now.AddSeconds(-1)), Now));
        Assert.Equal(TrayState.Amber, TrayStatus.From(Status(true, Now.AddSeconds(-6)), Now));
    }

    [Fact]
    public void Tooltip_includes_the_error_and_fits_the_windows_limit()
    {
        var tooltip = TrayStatus.Tooltip(TrayState.Red, Status(false, error: "Unavailable: " + new string('x', 200)));
        Assert.StartsWith("sc-data-tunnel: waiting for the game\n127.0.0.1:2942\nUnavailable", tooltip);
        Assert.True(tooltip.Length <= 127);
    }

    [Fact]
    public void Tooltip_names_the_failing_setup_check_instead_of_the_error()
    {
        var tooltip = TrayStatus.Tooltip(TrayState.Red, Status(false, error: "Unavailable"), "GRPC_CLIENT_SERVER_ENABLED is set");
        Assert.EndsWith("\nSetup: ✗ GRPC_CLIENT_SERVER_ENABLED is set", tooltip);
        Assert.DoesNotContain("Unavailable", tooltip);
    }

    [Fact]
    public void App_state_round_trips_and_tolerates_a_broken_file()
    {
        var dir = TempDir.Create();
        Assert.False(AppState.Load(dir).SetupShown);
        Assert.True(new AppState { SetupShown = true }.TrySave(dir));
        Assert.True(AppState.Load(dir).SetupShown);

        File.WriteAllText(Path.Combine(dir, AppState.FileName), "{ not json");
        Assert.False(AppState.Load(dir).SetupShown);
    }

    [Fact]
    public void Tooltip_shows_the_build_and_warns_about_bundled_protos()
    {
        var status = Status(true, Now) with
        {
            Game = new ScDataTunnel.Core.Game.GameStatus
            {
                Running = true, Channel = "LIVE", Branch = "sc-alpha-4.10.0", Changelist = "13220821",
            },
        };
        var tooltip = TrayStatus.Tooltip(TrayState.Green, status);
        Assert.Equal(
            "sc-data-tunnel: receiving telemetry\nLIVE 4.10.0 (13220821) · 127.0.0.1:2942\nUsing bundled protos (may not match this build)",
            tooltip);
    }
}
