using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Http;

/// <summary>
/// Serves <c>GET /telemetry/stream</c> as Server-Sent Events:
/// <list type="bullet">
/// <item><c>snapshot</c> once on connect: <c>{ status, sections, events }</c></item>
/// <item><c>update</c> (≤ 10 Hz, only when something changed): <c>{ status, sections: changed only, events: new only }</c></item>
/// <item><c>status</c> every second, and when the game gains or loses focus</item>
/// </list>
/// <see cref="UpdateLoop"/> decides when.
/// </summary>
internal static class SseEndpoint
{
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

        // Before the snapshot, so nothing between the two is lost.
        using var loop = new UpdateLoop(store);
        try
        {
            await Write(response, "retry: 2000\n\n", ct);
            await Send(response, "snapshot", TelemetryPayloads.Snapshot(store), ct);
            await loop.RunAsync(
                (names, events) => Send(response, "update", TelemetryPayloads.Update(store, names, events), ct),
                status => Send(response, "status", status, ct),
                ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Client went away, or the app is stopping.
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
