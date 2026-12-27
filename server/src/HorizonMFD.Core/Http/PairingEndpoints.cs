using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core.Pairing;

namespace HorizonMFD.Core.Http;

/// <summary>
/// Pairing devices on the LAN. The <c>/devices</c> API is for this PC only: it
/// shows the pairing code and the paired devices. <c>/pair</c> is where a new device enters the code.
/// None of these send CORS headers, so other websites can't read the code or the device list.
/// </summary>
public static class PairingEndpoints
{
    public const string DevicesPage = "/devices";
    public const string DevicesListPath = "/devices/list";
    public const string PairingPath = "/devices/pairing";

    private const int MaxBodyBytes = 4096;

    /// <summary>The writes that only this PC may make (checked by <see cref="LocalWriteGuard"/>).</summary>
    public static bool IsLocalWrite(HttpRequest request) =>
        (HttpMethods.IsPost(request.Method) && request.Path.Equals(PairingPath, StringComparison.OrdinalIgnoreCase))
        || ((HttpMethods.IsPut(request.Method) || HttpMethods.IsDelete(request.Method)) && request.Path.StartsWithSegments(DevicesPage, StringComparison.OrdinalIgnoreCase));

    public static IEndpointRouteBuilder MapPairingEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<DeviceStore>();
        var lan = app.ServiceProvider.GetRequiredService<LanAddresses>();

        app.MapGet(DevicesPage, StaticFiles.ServeIndex);
        app.MapGet(AccessControl.PairPage, StaticFiles.ServeIndex);

        app.MapLocalGet(DevicesListPath, ctx => Json.Write(ctx, 200, new
        {
            lan = lan.Enabled,
            urls = lan.Urls(),
            pairing = store.ActiveCode,
            devices = store.List().Select(View),
        }));

        // LocalWriteGuard has already run for this one and for PUT and DELETE (Endpoints.UseHorizonMFDHttpRules).
        app.MapPost(PairingPath, ctx =>
        {
            var code = store.StartPairing();
            return Json.Write(ctx, 200, new { code = code.Code, expiresAt = code.ExpiresAt, urls = lan.Urls() });
        });

        app.MapPut(DevicesPage + "/{id}", async (HttpContext ctx, string id) =>
        {
            if (await ReadBody<DeviceChange>(ctx) is not { } change) return;
            if (change.AnyKey is not { } anyKey)
            {
                await Json.Write(ctx, 400, new { error = "Send { \"anyKey\": true } or false" });
                return;
            }
            if (!store.AllowAnyKey(id, anyKey))
            {
                await Json.Write(ctx, 404, new { error = $"Unknown device \"{id}\"" });
                return;
            }
            ctx.Response.StatusCode = StatusCodes.Status204NoContent;
        });

        app.MapDelete(DevicesPage + "/{id}", (HttpContext ctx, string id) =>
        {
            if (!store.Revoke(id)) return Json.Write(ctx, 404, new { error = $"Unknown device \"{id}\"" });
            ctx.Response.StatusCode = StatusCodes.Status204NoContent;
            return Task.CompletedTask;
        });

        app.MapGet(AccessControl.PairStatusPath, ctx => Json.Write(ctx, 200, new
        {
            client = AccessControl.KindOf(ctx).ToString().ToLowerInvariant(),
            name = AccessControl.DeviceOf(ctx)?.Name,
            deviceId = AccessControl.DeviceOf(ctx)?.Id,
            suggestedName = DeviceNames.FromUserAgent(ctx.Request.Headers.UserAgent),
        }));

        app.MapPost(AccessControl.PairClaimPath, async ctx =>
        {
            if (await ReadBody<ClaimRequest>(ctx) is not { } body) return;
            var name = string.IsNullOrWhiteSpace(body.Name) ? DeviceNames.FromUserAgent(ctx.Request.Headers.UserAgent) : body.Name;
            var result = store.Claim(body.Code, name, ctx.Connection.RemoteIpAddress);
            if (!result.Ok)
            {
                await Json.Write(ctx, 401, new { error = result.Error });
                return;
            }
            // The screen comes along so the PC can make a layout for it right away. A bad one is
            // dropped: it never stands in the way of pairing.
            if (body.Screen is { } screen && ScreenReport.Invalid(screen) is null)
            {
                store.RecordScreen(result.Device!.Id, screen);
            }
            AccessControl.SetTokenCookie(ctx, result.Token!);
            // The token is also returned for scripts, which send it as "Authorization: Bearer".
            await Json.Write(ctx, 200, new { id = result.Device!.Id, name = result.Device.Name, token = result.Token });
        });

        return app;
    }

    /// <summary>The request's JSON, or null when it can't be used: the answer is written then.</summary>
    private static async Task<T?> ReadBody<T>(HttpContext ctx) where T : class
    {
        // JSON only: a cross-site page can't send it without a preflight, and the preflight only allows GET.
        if (!ctx.Request.HasJsonContentType())
        {
            await Json.Write(ctx, StatusCodes.Status415UnsupportedMediaType, new { error = "Send JSON" });
            return null;
        }
        if (ctx.Request.ContentLength is > MaxBodyBytes)
        {
            await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Request too large" });
            return null;
        }
        try
        {
            if (await ctx.Request.ReadFromJsonAsync<T>(Json.Options, ctx.RequestAborted) is { } body) return body;
        }
        catch (JsonException)
        {
            // Answered below, like a body of just "null".
        }
        await Json.Write(ctx, 400, new { error = "Invalid JSON" });
        return null;
    }

    private static object View(PairedDevice d) => new
    {
        id = d.Id,
        name = d.Name,
        pairedAt = d.PairedAt,
        lastSeen = d.LastSeen,
        screen = d.Screen,
        anyKey = d.AnyKey,
    };

    private sealed record DeviceChange(bool? AnyKey);

    private sealed record ClaimRequest(string? Code, string? Name, ScreenReport? Screen);
}
