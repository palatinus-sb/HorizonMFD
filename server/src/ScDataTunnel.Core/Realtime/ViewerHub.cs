using Microsoft.AspNetCore.SignalR;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Pairing;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Realtime;

/// <summary>
/// The viewer's live connection (docs/PLAN.md 2.6), a SignalR hub at <see cref="Path"/>.
/// Server to client:
/// <list type="bullet">
/// <item><c>snapshot</c> on connect, then <c>update</c> (≤ 10 Hz) and <c>status</c> (every second): the same JSON as the SSE stream (<see cref="TelemetryBroadcaster"/>).</item>
/// <item><c>layoutChanged</c> <c>{ id, etag, deleted }</c> when a layout is saved, edited on disk or deleted (<see cref="LayoutNotifier"/>).</item>
/// </list>
/// Client to server: <see cref="ReportScreen"/>. Phase 5 adds key presses here.
/// Who may connect is checked before the hub runs (<see cref="HubGuard"/>, <see cref="AccessControl"/>).
/// </summary>
public sealed class ViewerHub(TelemetryStore store, DeviceStore devices, ViewerConnections connections) : Hub
{
    public const string Path = "/hub";
    public const string TelemetryGroup = "telemetry";

    public override async Task OnConnectedAsync()
    {
        var http = Context.GetHttpContext();
        var client = http is null
            ? new ViewerClient(ClientKind.Local, null)
            : new ViewerClient(AccessControl.KindOf(http), AccessControl.DeviceOf(http)?.Id);
        connections.Add(Context, client);
        // Join before taking the snapshot, so no change falls between the two. An update that
        // arrives before the snapshot is ignored by the client; the snapshot already holds it.
        await Groups.AddToGroupAsync(Context.ConnectionId, TelemetryGroup);
        await Clients.Caller.SendAsync("snapshot", TelemetryPayloads.Snapshot(store));
        await base.OnConnectedAsync();
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        connections.Remove(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// A paired device reports its screen, so layouts can be made to fit it (on the PC's
    /// <c>/devices</c> page). Pairing already sends it; this covers devices paired earlier and a
    /// changed display. Ignored for this PC.
    /// </summary>
    public void ReportScreen(ScreenReport report)
    {
        if (ScreenReport.Invalid(report) is { } error) throw new HubException(error);
        if (connections.ClientOf(Context.ConnectionId) is not { Kind: ClientKind.Paired, DeviceId: { } deviceId }) return;
        devices.RecordScreen(deviceId, report);
    }
}
