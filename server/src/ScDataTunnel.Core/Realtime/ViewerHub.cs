using Microsoft.AspNetCore.SignalR;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Input;
using ScDataTunnel.Core.Pairing;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Realtime;

/// <summary>
/// The viewer's live connection, a SignalR hub at <see cref="Path"/>.
/// Server to client:
/// <list type="bullet">
/// <item><c>snapshot</c> on connect, then <c>update</c> (≤ 10 Hz) and <c>status</c> (every second): the same JSON as the SSE stream (<see cref="TelemetryBroadcaster"/>).</item>
/// <item><c>layoutChanged</c> <c>{ id, etag, deleted }</c> when a layout is saved, edited on disk or deleted (<see cref="LayoutNotifier"/>).</item>
/// </list>
/// Client to server: <see cref="ReportScreen"/>, and key presses: <see cref="Press"/> / <see cref="Release"/>.
/// Who may connect is checked before the hub runs (<see cref="HubGuard"/>, <see cref="AccessControl"/>).
/// </summary>
public sealed class ViewerHub(TelemetryStore store, DeviceStore devices, ViewerConnections connections, InputService inputs) : Hub
{
    public const string Path = "/hub";
    public const string TelemetryGroup = "telemetry";

    public override async Task OnConnectedAsync()
    {
        var http = Context.GetHttpContext();
        var client = http is null
            ? new ViewerClient(ClientKind.Local, null)
            : new ViewerClient(AccessControl.KindOf(http), AccessControl.DeviceOf(http)?.Id);
        if (!connections.Add(Context, client))
        {
            Context.Abort();
            return;
        }
        // Join before taking the snapshot, so no change falls between the two. An update that
        // arrives before the snapshot is ignored by the client; the snapshot already holds it.
        await Groups.AddToGroupAsync(Context.ConnectionId, TelemetryGroup);
        await Clients.Caller.SendAsync("snapshot", TelemetryPayloads.Snapshot(store));
        await base.OnConnectedAsync();
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        connections.Remove(Context.ConnectionId);
        // Lift every key this viewer still holds, so a closed tab or lost Wi-Fi leaves nothing stuck.
        inputs.ReleaseOwner(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// A finger went down on a button. The server runs the action; the result
    /// says whether it was sent, or why not (<see cref="PressRejection"/>).
    /// </summary>
    public PressResult Press(PressRequest request)
    {
        if (string.IsNullOrWhiteSpace(request?.PressId) || request.PressId.Length > 64) throw new HubException("A press needs a pressId of at most 64 characters.");
        try
        {
            return inputs.Press(Context.ConnectionId, request.PressId, request.Action);
        }
        catch (InvalidInputActionException ex)
        {
            throw new HubException(ex.Message);
        }
    }

    /// <summary>The finger went up.</summary>
    public void Release(string pressId)
    {
        if (string.IsNullOrEmpty(pressId)) return;
        inputs.Release(Context.ConnectionId, pressId);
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
