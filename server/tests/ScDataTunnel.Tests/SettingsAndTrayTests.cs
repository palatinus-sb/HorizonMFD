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
    public void Invalid_numbers_are_rejected()
    {
        var env = new Dictionary<string, string?> { ["EVENTS_BUFFER"] = "-1" };
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault));
        Assert.Contains("EVENTS_BUFFER", ex.Message);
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
