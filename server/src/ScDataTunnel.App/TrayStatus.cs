using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Setup;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.App;

public enum TrayState
{
    /// <summary>Connected and frames are flowing.</summary>
    Green,

    /// <summary>Connected, but no frame for a while (e.g. in the menus, not spawned yet).</summary>
    Amber,

    /// <summary>Not connected to the game.</summary>
    Red,
}

public static class TrayStatus
{
    public static readonly TimeSpan StaleAfter = TimeSpan.FromSeconds(5);

    /// <summary>Windows truncates tray tooltips at 127 characters.</summary>
    private const int MaxTooltip = 127;

    public static TrayState From(TelemetryStatus status, DateTimeOffset now)
    {
        if (!status.Connected) return TrayState.Red;
        return status.LastFrameAt is { } last && now - last <= StaleAfter ? TrayState.Green : TrayState.Amber;
    }

    /// <summary>The state in a few words, e.g. "Receiving telemetry".</summary>
    public static string Headline(TrayState state, TelemetryStatus status) => state switch
    {
        TrayState.Green => "Receiving telemetry",
        TrayState.Amber => "Connected, no recent frames",
        _ => status.Game.Running ? "Game running, not connected" : "Waiting for the game",
    };

    /// <summary>The menu's status line: the headline, plus the game build when known.</summary>
    public static string StatusLine(TrayState state, TelemetryStatus status) =>
        status.Game.Describe() is { } game ? $"{Headline(state, status)} · {game}" : Headline(state, status);

    /// <summary>
    /// Where "Open sc-data-tunnel" (and a left click) goes: the setup page while a check fails,
    /// otherwise the home page, which links to every other page.
    /// </summary>
    public static string OpenTarget(SetupReport? report) =>
        report?.Checks.Any(c => c.Status == CheckStatus.Failed) == true ? Endpoints.SetupPage : Endpoints.HomePage;

    /// <param name="setupProblem">Title of the first failing setup check, shown while red (e.g. the env var is missing).</param>
    public static string Tooltip(TrayState state, TelemetryStatus status, string? setupProblem = null)
    {
        var game = status.Game.Describe();
        var headline = Headline(state, status);
        var lines = new List<string>
        {
            $"sc-data-tunnel: {char.ToLowerInvariant(headline[0])}{headline[1..]}",
            game is null ? status.GrpcAddress : $"{game} · {status.GrpcAddress}",
        };
        if (status.ProtoSource == "bundled" && status.Game.Channel is not null)
        {
            lines.Add("Using bundled protos (may not match this build)");
        }
        else if (state == TrayState.Red && setupProblem is not null)
        {
            // More useful than the connection error, which only says nothing is listening.
            lines.Add($"Setup: ✗ {setupProblem}");
        }
        else if (state == TrayState.Red && status.LastError is { } err)
        {
            lines.Add(err);
        }
        var text = string.Join('\n', lines);
        return text.Length <= MaxTooltip ? text : text[..(MaxTooltip - 1)] + "…";
    }
}
