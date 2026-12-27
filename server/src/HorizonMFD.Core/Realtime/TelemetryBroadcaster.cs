using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Realtime;

/// <summary>
/// Pushes telemetry to the viewer hub connections that want it: <c>update</c> and <c>status</c>, when
/// <see cref="UpdateLoop"/> says. Unlike the SSE stream, which coalesces per client, this coalesces
/// once and sends the same message to all.
/// </summary>
public sealed class TelemetryBroadcaster(
    TelemetryStore store,
    IHubContext<ViewerHub> hub,
    ViewerConnections connections,
    ILogger<TelemetryBroadcaster>? log = null) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var loop = new UpdateLoop(store);
        try
        {
            // Nobody to send to: nothing is made. A client that subscribes later gets a fresh snapshot.
            await loop.RunAsync(
                (names, events) => connections.AnyTelemetry ? Send("update", TelemetryPayloads.Update(store, names, events), ct) : Task.CompletedTask,
                status => connections.AnyTelemetry ? Send("status", status, ct) : Task.CompletedTask,
                ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Stopping.
        }
    }

    private async Task Send(string method, object payload, CancellationToken ct)
    {
        try
        {
            await hub.Clients.Group(ViewerHub.TelemetryGroup).SendAsync(method, payload, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log?.LogWarning(ex, "Could not push {Method} to the viewers", method);
        }
    }
}
