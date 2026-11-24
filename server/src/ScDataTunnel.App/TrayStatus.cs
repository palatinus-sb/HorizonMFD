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

    public static string Tooltip(TrayState state, TelemetryStatus status)
    {
        var text = state switch
        {
            TrayState.Green => $"sc-data-tunnel: receiving telemetry from {status.GrpcAddress}",
            TrayState.Amber => $"sc-data-tunnel: connected to {status.GrpcAddress}, no recent frames",
            _ => $"sc-data-tunnel: waiting for the game at {status.GrpcAddress}"
                 + (status.LastError is { } err ? $"\n{err}" : ""),
        };
        return text.Length <= MaxTooltip ? text : text[..(MaxTooltip - 1)] + "…";
    }
}
