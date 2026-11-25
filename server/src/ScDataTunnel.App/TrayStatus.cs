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

    /// <param name="setupProblem">Title of the first failing setup check, shown while red (e.g. the env var is missing).</param>
    public static string Tooltip(TrayState state, TelemetryStatus status, string? setupProblem = null)
    {
        var game = status.Game.Describe();
        var lines = new List<string>
        {
            state switch
            {
                TrayState.Green => "sc-data-tunnel: receiving telemetry",
                TrayState.Amber => "sc-data-tunnel: connected, no recent frames",
                _ => status.Game.Running ? "sc-data-tunnel: game running, not connected" : "sc-data-tunnel: waiting for the game",
            },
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
