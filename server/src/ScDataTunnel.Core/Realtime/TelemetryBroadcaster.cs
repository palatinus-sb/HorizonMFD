using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Realtime;

/// <summary>
/// Pushes telemetry to every viewer hub connection: <c>update</c> at most every
/// <see cref="SseEndpoint.FlushInterval"/> when something changed, and <c>status</c> every
/// <see cref="SseEndpoint.HeartbeatInterval"/>. Unlike the SSE stream, which coalesces per client,
/// this coalesces once and sends the same message to all.
/// </summary>
public sealed class TelemetryBroadcaster(
    TelemetryStore store,
    IHubContext<ViewerHub> hub,
    ViewerConnections connections,
    ILogger<TelemetryBroadcaster>? log = null) : BackgroundService
{
    private readonly Lock _gate = new();
    private readonly HashSet<string> _pendingSections = new(StringComparer.Ordinal);
    private readonly List<BufferedEvent> _pendingEvents = [];
    private readonly SemaphoreSlim _signal = new(0, 1);
    private int _signaled;
    private int _dataDue;
    private int _statusDue;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        store.Changed += OnChange;
        store.InputChanged += OnInputChanged;
        try
        {
            var lastFlush = DateTimeOffset.MinValue;
            var nextHeartbeat = DateTimeOffset.UtcNow + SseEndpoint.HeartbeatInterval;
            while (!ct.IsCancellationRequested)
            {
                var untilHeartbeat = nextHeartbeat - DateTimeOffset.UtcNow;
                var changed = untilHeartbeat > TimeSpan.Zero && await _signal.WaitAsync(untilHeartbeat, ct);
                if (changed)
                {
                    var sinceFlush = DateTimeOffset.UtcNow - lastFlush;
                    if (sinceFlush < SseEndpoint.FlushInterval) await Task.Delay(SseEndpoint.FlushInterval - sinceFlush, ct);
                    Interlocked.Exchange(ref _signaled, 0);
                    string[] names;
                    BufferedEvent[] events;
                    lock (_gate)
                    {
                        names = [.. _pendingSections];
                        events = [.. _pendingEvents];
                        _pendingSections.Clear();
                        _pendingEvents.Clear();
                    }
                    var statusDue = Interlocked.Exchange(ref _statusDue, 0) == 1;
                    if (Interlocked.Exchange(ref _dataDue, 0) == 1)
                    {
                        // Nobody to send to: a client that connects later gets a fresh snapshot.
                        if (connections.Count > 0) await Send("update", TelemetryPayloads.Update(store, names, events), ct);
                        lastFlush = DateTimeOffset.UtcNow;
                    }
                    else if (statusDue)
                    {
                        // Only the input status changed (e.g. the game lost focus): send the status now.
                        nextHeartbeat = DateTimeOffset.UtcNow;
                    }
                }
                if (DateTimeOffset.UtcNow >= nextHeartbeat)
                {
                    if (connections.Count > 0) await Send("status", store.Status, ct);
                    nextHeartbeat = DateTimeOffset.UtcNow + SseEndpoint.HeartbeatInterval;
                }
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Stopping.
        }
        finally
        {
            store.Changed -= OnChange;
            store.InputChanged -= OnInputChanged;
        }
    }

    private void OnChange(StoreChange change)
    {
        lock (_gate)
        {
            _pendingSections.UnionWith(change.Sections);
            _pendingEvents.AddRange(change.Events);
        }
        Interlocked.Exchange(ref _dataDue, 1);
        if (Interlocked.Exchange(ref _signaled, 1) == 0) _signal.Release();
    }

    private void OnInputChanged()
    {
        Interlocked.Exchange(ref _statusDue, 1);
        if (Interlocked.Exchange(ref _signaled, 1) == 0) _signal.Release();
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
