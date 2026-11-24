using System.Globalization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Http;

/// <summary>The HTTP API: the same routes and response shapes as the Node server in <c>src/http.ts</c>.</summary>
public static class Endpoints
{
    public const string DebugPrefix = "/debug/";

    /// <summary>CORS for every response, 204 for preflight, 405 for anything but GET.</summary>
    public static IApplicationBuilder UseScDataTunnelHttpRules(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            ctx.Response.Headers.AccessControlAllowOrigin = "*";
            if (HttpMethods.IsOptions(ctx.Request.Method))
            {
                ctx.Response.StatusCode = StatusCodes.Status204NoContent;
                ctx.Response.Headers.AccessControlAllowMethods = "GET, OPTIONS";
                ctx.Response.Headers.AccessControlAllowHeaders = "*";
                return;
            }
            if (!HttpMethods.IsGet(ctx.Request.Method))
            {
                await Json.Write(ctx, StatusCodes.Status405MethodNotAllowed, new { error = "Method not allowed" });
                return;
            }
            await next(ctx);
        });

    public static IEndpointRouteBuilder MapScDataTunnelEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<TelemetryStore>();
        var sectionLookup = BuildSectionLookup(store.SectionNames);

        app.MapGet("/", ctx => Json.Write(ctx, 200, new
        {
            endpoints = new[] { DebugPrefix, "/status", "/telemetry", "/telemetry/stream" }
                .Concat(store.SectionNames.Select(n => $"/telemetry/{n.Replace('_', '-')}")),
        }));

        app.MapGet("/status", ctx => Json.Write(ctx, 200, store.Status));

        app.MapGet("/telemetry", ctx => Json.Write(ctx, 200, new
        {
            status = store.Status,
            sections = store.GetAllSections(),
        }));

        app.MapGet("/telemetry/stream", ctx => SseEndpoint.Handle(ctx, store));

        app.MapGet("/telemetry/{section}", (HttpContext ctx, string section) =>
        {
            if (!sectionLookup.TryGetValue(section.ToLowerInvariant(), out var name))
            {
                return Json.Write(ctx, 404, new { error = $"Unknown section \"{section}\"", sections = store.SectionNames });
            }
            if (name == TelemetryStore.EventsSection)
            {
                if (!TryParseSince(ctx.Request.Query["since"], out var since))
                {
                    return Json.Write(ctx, 400, new { error = "Invalid 'since' (use epoch ms or an ISO date)" });
                }
                return Json.Write(ctx, 200, new { events = store.GetEvents(since), connected = store.Status.Connected });
            }
            var state = store.GetSection(name) ?? SectionState.Empty;
            return Json.Write(ctx, 200, new { data = state.Data, updatedAt = state.UpdatedAt, connected = store.Status.Connected });
        });

        // Routing ignores a trailing slash, so "/debug" and "/debug/" both land here.
        app.MapGet(DebugPrefix + "{**path}", (HttpContext ctx, string? path) =>
        {
            if (!ctx.Request.Path.Value!.StartsWith(DebugPrefix, StringComparison.Ordinal))
            {
                ctx.Response.Redirect(DebugPrefix);
                return Task.CompletedTask;
            }
            return StaticFiles.Serve(ctx, path ?? "");
        });

        app.MapFallback("{**path}", ctx => Json.Write(ctx, 404, new { error = "Not found" }));
        return app;
    }

    /// <summary>Maps both proto field names and kebab-case aliases (force-feedback) to section names.</summary>
    internal static Dictionary<string, string> BuildSectionLookup(IEnumerable<string> names)
    {
        var lookup = new Dictionary<string, string>();
        foreach (var name in names)
        {
            lookup[name.ToLowerInvariant()] = name;
            lookup[name.ToLowerInvariant().Replace('_', '-')] = name;
        }
        return lookup;
    }

    /// <summary>Parses <c>?since=</c> as epoch milliseconds or a date string. Missing or empty means no filter.</summary>
    internal static bool TryParseSince(string? raw, out DateTimeOffset? since)
    {
        since = null;
        if (string.IsNullOrEmpty(raw)) return true;
        if (double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var ms) && double.IsFinite(ms))
        {
            since = DateTimeOffset.UnixEpoch.AddMilliseconds(ms);
            return true;
        }
        if (DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date))
        {
            since = date;
            return true;
        }
        return false;
    }
}
