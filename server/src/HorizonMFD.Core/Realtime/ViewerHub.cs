using Microsoft.AspNetCore.SignalR;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Layouts;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Realtime;

/// <summary>
/// The viewer's live connection, a SignalR hub at <see cref="Path"/>.
/// Server to client:
/// <list type="bullet">
/// <item>To connections that want telemetry (<see cref="SubscribeTelemetry"/>): <c>snapshot</c>, then <c>update</c> (≤ 10 Hz) and
/// <c>status</c> (every second): the same JSON as the SSE stream (<see cref="TelemetryBroadcaster"/>).</item>
/// <item><c>pressResult</c> <c>{ pressId, ok, reason, detail, armedMs }</c>: what became of a press that triggers a game
/// action (<see cref="GameActionService"/>). The press itself returns before the game has answered.</item>
/// <item><c>layoutChanged</c> <c>{ id, etag, deleted }</c> when a layout is saved, edited on disk or deleted (<see cref="LayoutNotifier"/>).</item>
/// </list>
/// Client to server: <see cref="SubscribeTelemetry"/> / <see cref="UnsubscribeTelemetry"/>, <see cref="ReportScreen"/>, and presses:
/// <see cref="PressWidget"/> (or <see cref="Press"/>, for scripts) / <see cref="Release"/>.
/// Who may connect is checked before the hub runs (<see cref="HubGuard"/>, <see cref="AccessControl"/>).
/// </summary>
public sealed class ViewerHub(TelemetryStore store, DeviceStore devices, ViewerConnections connections, InputService inputs, GameActionService gameActions, WidgetActions widgets) : Hub
{
    public const string Path = "/hub";
    public const string TelemetryGroup = "telemetry";

    /// <summary>
    /// <c>?telemetry=subscribe</c>: this client calls <see cref="SubscribeTelemetry"/> when it wants
    /// telemetry. Others (scripts, pages from before it existed) get it from the start.
    /// </summary>
    public const string TelemetryQuery = "telemetry";
    public const string TelemetryOnRequest = "subscribe";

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
        if ((string?)http?.Request.Query[TelemetryQuery] != TelemetryOnRequest) await SubscribeTelemetry();
        await base.OnConnectedAsync();
    }

    /// <summary>Starts telemetry for this connection, with a <c>snapshot</c>. Again: only sends a new snapshot.</summary>
    public async Task SubscribeTelemetry()
    {
        connections.SetTelemetry(Context.ConnectionId, true);
        // Join before taking the snapshot, so no change falls between the two. An update that
        // arrives before the snapshot does no harm: the snapshot already holds it.
        await Groups.AddToGroupAsync(Context.ConnectionId, TelemetryGroup);
        await Clients.Caller.SendAsync("snapshot", TelemetryPayloads.Snapshot(store));
    }

    /// <summary>The page doesn't show telemetry (any more).</summary>
    public async Task UnsubscribeTelemetry()
    {
        connections.SetTelemetry(Context.ConnectionId, false);
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, TelemetryGroup);
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        connections.Remove(Context.ConnectionId);
        // Lift every key this viewer still holds, so a closed tab or lost Wi-Fi leaves nothing stuck.
        inputs.ReleaseOwner(Context.ConnectionId);
        gameActions.ReleaseOwner(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// A finger went down on a button. The server looks up what it does in the saved layout and runs
    /// that; the result says whether it was sent, or why not (<see cref="PressRejection"/>).
    /// </summary>
    public PressResult PressWidget(WidgetPressRequest request) =>
        Run(request?.PressId, () => widgets.Find(request!.LayoutId, request.WidgetId, request.Part) is { } action
            ? Send(request.PressId, action is ScAction gameAction ? gameAction.For(request.On) : action, $"{request.LayoutId}/{request.WidgetId}/{request.Part}")
            : new PressResult(false, PressRejection.UnknownWidget));

    /// <summary>
    /// Runs any action, for scripts: on this PC, or with the token of a device that is allowed any key
    /// (on the PC's <c>/devices</c> page).
    /// </summary>
    public PressResult Press(PressRequest request)
    {
        // A viewer page from before PressWidget also ends up here, and shows this message.
        if (!MaySendAnyKey()) throw new HubException("Reload this page to use its buttons. (For a script: allow this device any key on the PC's Devices page.)");
        return Run(request?.PressId, () => Send(request!.PressId, request.Action, "script"));
    }

    /// <param name="button">Names the button, so a second tap confirms only the button of the first.</param>
    private PressResult Send(string pressId, InputAction? action, string button) => action is ScAction gameAction
        ? gameActions.Press(Context.ConnectionId, pressId, button, gameAction)
        : inputs.Press(Context.ConnectionId, pressId, action);

    private bool MaySendAnyKey() => connections.ClientOf(Context.ConnectionId) switch
    {
        { Kind: ClientKind.Local } => true,
        { DeviceId: { } deviceId } => devices.MaySendAnyKey(deviceId),
        _ => false,
    };

    private static PressResult Run(string? pressId, Func<PressResult> press)
    {
        if (string.IsNullOrWhiteSpace(pressId) || pressId.Length > 64) throw new HubException("A press needs a pressId of at most 64 characters.");
        try
        {
            return press();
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
        gameActions.Release(Context.ConnectionId, pressId);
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
