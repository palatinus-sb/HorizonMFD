using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Serves <c>GET /telemetry/stream</c> as Server-Sent Events, like <c>src/sse.ts</c>:
/// <list type="bullet">
/// <item><c>snapshot</c> once on connect: <c>{ status, sections, events }</c></item>
/// <item><c>update</c> (≤ 10 Hz, only when something changed): <c>{ status, sections: changed only, events: new only }</c></item>
/// <item><c>status</c> every second</item>
/// </list>
/// </summary>
internal static class SseEndpoint
{
    /// <summary>Minimum time between pushed updates per client (frames arrive ~17 Hz).</summary>
    public static readonly TimeSpan FlushInterval = TimeSpan.FromMilliseconds(100);

    /// <summary>Status heartbeat, also keeps idle connections alive through proxies.</summary>
    public static readonly TimeSpan HeartbeatInterval = TimeSpan.FromSeconds(1);

    public static async Task Handle(HttpContext ctx, TelemetryStore store)
    {
        // Also end on shutdown: the server waits for open requests, and this one never finishes on its own.
        var stopping = ctx.RequestServices.GetService<IHostApplicationLifetime>()?.ApplicationStopping ?? CancellationToken.None;
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted, stopping);
        var ct = linked.Token;
        var response = ctx.Response;
        response.StatusCode = 200;
        response.ContentType = "text/event-stream; charset=utf-8";
        response.Headers.CacheControl = "no-cache, no-store";
        response.Headers.Connection = "keep-alive";
        response.Headers["X-Accel-Buffering"] = "no";
        ctx.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

        var gate = new object();
        var pendingSections = new HashSet<string>();
        var pendingEvents = new List<BufferedEvent>();
        var signal = new SemaphoreSlim(0, 1);
        var signaled = 0;

        void OnChange(StoreChange change)
        {
            lock (gate)
            {
                pendingSections.UnionWith(change.Sections);
                pendingEvents.AddRange(change.Events);
            }
            if (Interlocked.Exchange(ref signaled, 1) == 0) signal.Release();
        }

        // Subscribe before the snapshot so nothing between the two is lost.
        store.Changed += OnChange;
        try
        {
            await Write(response, "retry: 2000\n\n", ct);

            var sections = store.GetAllSections()
                .Where(kv => kv.Key != TelemetryStore.EventsSection)
                .ToDictionary(kv => kv.Key, kv => kv.Value);
            await Send(response, "snapshot", new { status = store.Status, sections, events = store.GetEvents() }, ct);

            var lastFlush = DateTimeOffset.MinValue;
            var nextHeartbeat = DateTimeOffset.UtcNow + HeartbeatInterval;

            while (!ct.IsCancellationRequested)
            {
                var untilHeartbeat = nextHeartbeat - DateTimeOffset.UtcNow;
                var changed = untilHeartbeat > TimeSpan.Zero && await signal.WaitAsync(untilHeartbeat, ct);

                if (changed)
                {
                    var sinceFlush = DateTimeOffset.UtcNow - lastFlush;
                    if (sinceFlush < FlushInterval) await Task.Delay(FlushInterval - sinceFlush, ct);

                    Interlocked.Exchange(ref signaled, 0);
                    string[] names;
                    BufferedEvent[] events;
                    lock (gate)
                    {
                        names = [.. pendingSections];
                        events = [.. pendingEvents];
                        pendingSections.Clear();
                        pendingEvents.Clear();
                    }
                    var changedSections = names.ToDictionary(n => n, n => store.GetSection(n));
                    await Send(response, "update", new { status = store.Status, sections = changedSections, events }, ct);
                    lastFlush = DateTimeOffset.UtcNow;
                }

                if (DateTimeOffset.UtcNow >= nextHeartbeat)
                {
                    await Send(response, "status", store.Status, ct);
                    nextHeartbeat = DateTimeOffset.UtcNow + HeartbeatInterval;
                }
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Client went away, or the app is stopping.
        }
        finally
        {
            // The semaphore is not disposed: a store notification may still be running on another
            // thread, and an undisposed SemaphoreSlim without a wait handle holds no OS resources.
            store.Changed -= OnChange;
        }
    }

    private static Task Send(HttpResponse response, string eventName, object data, CancellationToken ct) =>
        Write(response, $"event: {eventName}\ndata: {Json.Serialize(data)}\n\n", ct);

    private static async Task Write(HttpResponse response, string text, CancellationToken ct)
    {
        await response.Body.WriteAsync(Encoding.UTF8.GetBytes(text), ct);
        await response.Body.FlushAsync(ct);
    }
}
