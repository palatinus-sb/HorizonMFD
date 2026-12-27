using HorizonMFD.Core.Http;
using HorizonMFD.Core.Settings;
using HorizonMFD.Core.Setup;
using HorizonMFD.Core.Store;

namespace HorizonMFD.App;

public enum TrayState
{
    /// <summary>Connected and frames are flowing.</summary>
    Green,

    /// <summary>
    /// All is well, waiting on the game: connected but no frame for a while (e.g. in the menus, not
    /// spawned yet), or the game is not running and setup is complete.
    /// </summary>
    Amber,

    /// <summary>Needs attention: the game runs but is not connected, or a setup check fails.</summary>
    Red,
}

public static class TrayStatus
{
    public static readonly TimeSpan StaleAfter = TimeSpan.FromSeconds(5);

    /// <summary>Windows truncates tray tooltips at 127 characters.</summary>
    private const int MaxTooltip = 127;

    /// <param name="setupProblem">Title of the first failing setup check, if any; only read while not connected.</param>
    public static TrayState From(TelemetryStatus status, DateTimeOffset now, string? setupProblem = null)
    {
        if (!status.Connected)
        {
            return status.Game.Running || setupProblem is not null ? TrayState.Red : TrayState.Amber;
        }
        return status.LastFrameAt is { } last && now - last <= StaleAfter ? TrayState.Green : TrayState.Amber;
    }

    /// <summary>The state in a few words, e.g. "Receiving telemetry".</summary>
    public static string Headline(TrayState state, TelemetryStatus status) => (status.Connected, state) switch
    {
        (true, TrayState.Green) => "Receiving telemetry",
        (true, _) => "Connected, no recent frames",
        _ => status.Game.Running ? "Game running, not connected" : "Waiting for the game",
    };

    /// <summary>The menu's status line: the headline, plus the game build when known.</summary>
    public static string StatusLine(TrayState state, TelemetryStatus status) =>
        status.Game.Describe() is { } game ? $"{Headline(state, status)} · {game}" : Headline(state, status);

    /// <summary>
    /// Where "Open HorizonMFD" (and a left click) goes: the setup page while a check fails,
    /// otherwise the home page, which links to every other page.
    /// </summary>
    public static string OpenTarget(SetupReport? report) =>
        report?.Checks.Any(c => c.Status == CheckStatus.Failed) == true ? Endpoints.SetupPage : Endpoints.HomePage;

    /// <summary>
    /// The page a launch opens by itself (null for none), and what to remember. The setup page at every
    /// launch until its checks have passed once; the home page when the very first launch needs no setup.
    /// Never when started with Windows. The firewall check doesn't count: it is about phones and
    /// tablets, not telemetry, and someone may block it on purpose.
    /// </summary>
    public static (string? Page, AppState Next) LaunchPage(SetupReport report, AppState state, bool startedWithWindows)
    {
        if (startedWithWindows || state.SetupDone || !report.Supported) return (null, state);
        if (report.Checks.Any(c => c.Status == CheckStatus.Failed && c.Id != SetupIds.Firewall))
        {
            return (Endpoints.SetupPage, state with { SetupShown = true });
        }
        return (state.SetupShown ? null : Endpoints.HomePage, state with { SetupShown = true, SetupDone = true });
    }

    /// <param name="setupProblem">Title of the first failing setup check, shown while red (e.g. the env var is missing).</param>
    public static string Tooltip(TrayState state, TelemetryStatus status, string? setupProblem = null)
    {
        var game = status.Game.Describe();
        var headline = Headline(state, status);
        var lines = new List<string>
        {
            $"HorizonMFD: {char.ToLowerInvariant(headline[0])}{headline[1..]}",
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
