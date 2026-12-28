using System.Globalization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Realtime;
using HorizonMFD.Core.Setup;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Http;

/// <summary>The HTTP API: status, telemetry sections, events, <c>maxAge</c> and <c>/schema</c>.</summary>
public static class Endpoints
{
    /// <summary>The web app's home page: a card per page.</summary>
    public const string HomePage = "/";
    /// <summary>The JSON list of endpoints (it was at / before the home page).</summary>
    public const string ApiIndexPath = "/api";
    public const string DebugPrefix = "/debug/";
    public const string SetupPage = "/setup";
    private const string AssetsPrefix = "/assets/";

    public const string SetupFixesPrefix = "/setup/fixes";
    public const string InputKeysPath = "/input/keys";
    public const string GameActionsPath = "/game-actions";

    /// <summary>
    /// Who may read and write what:
    /// <list type="bullet">
    /// <item>The telemetry reads (<see cref="IsOpenRead"/>): any website, with CORS, so overlays work. 204 for preflight, which allows GET only.</item>
    /// <item>Every other read (layouts, images, setup checks, settings, pairing, the pages): no CORS, so only the
    /// app's own pages can read it. From this PC it also needs a loopback <c>Host</c>, which defeats DNS rebinding.</item>
    /// <item>The writes that change the PC (setup fixes, pairing, revoking, layouts, settings): same-origin only, from this PC (<see cref="LocalWriteGuard"/>).</item>
    /// </list>
    /// Anything else gets a 405.
    /// Runs after <see cref="AccessControl"/>, which has already turned away unpaired LAN devices.
    /// </summary>
    public static IApplicationBuilder UseHorizonMFDHttpRules(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            var request = ctx.Request;
            if (request.Path.StartsWithSegments(ViewerHub.Path, StringComparison.OrdinalIgnoreCase))
            {
                // Same-origin only, no CORS. GET: the WebSocket upgrade (and the fallback transports'
                // polls); POST: negotiate and long-polling sends; DELETE: closing a long-polling connection.
                if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsPost(request.Method) && !HttpMethods.IsDelete(request.Method))
                {
                    await Json.Write(ctx, StatusCodes.Status405MethodNotAllowed, new { error = "Method not allowed" });
                    return;
                }
                if (HubGuard.Reject(ctx) is { } hubReason)
                {
                    await Json.Write(ctx, StatusCodes.Status403Forbidden, new { error = hubReason });
                    return;
                }
                await next(ctx);
                return;
            }
            if ((HttpMethods.IsPost(request.Method) && request.Path.StartsWithSegments(SetupFixesPrefix))
                || PairingEndpoints.IsLocalWrite(request)
                || LayoutEndpoints.IsLocalWrite(request)
                || ImageEndpoints.IsLocalWrite(request)
                || SettingsEndpoints.IsLocalWrite(request))
            {
                if (LocalWriteGuard.Reject(ctx) is { } reason)
                {
                    await Json.Write(ctx, StatusCodes.Status403Forbidden, new { error = reason });
                    return;
                }
                await next(ctx);
                return;
            }
            if (!IsOpenRead(request.Path))
            {
                if (AccessControl.KindOf(ctx) == ClientKind.Local && !LocalWriteGuard.IsLoopbackHost(request.Host.Host))
                {
                    await Json.Write(ctx, StatusCodes.Status403Forbidden, new { error = "Only allowed on a loopback address" });
                    return;
                }
                if (HttpMethods.IsGet(request.Method)
                    || (HttpMethods.IsPost(request.Method) && request.Path.Equals(AccessControl.PairClaimPath, StringComparison.OrdinalIgnoreCase)))
                {
                    await next(ctx);
                    return;
                }
                await Json.Write(ctx, StatusCodes.Status405MethodNotAllowed, new { error = "Method not allowed" });
                return;
            }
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

    /// <summary>The reads any website may make: live telemetry, its schema, the status and the list of endpoints.</summary>
    internal static bool IsOpenRead(PathString path) =>
        path.StartsWithSegments("/telemetry", StringComparison.OrdinalIgnoreCase)
        || path.StartsWithSegments("/schema", StringComparison.OrdinalIgnoreCase)
        // The settings page also reads it from the app's old address after a port change.
        || path.StartsWithSegments("/status", StringComparison.OrdinalIgnoreCase)
        || path.StartsWithSegments(ApiIndexPath, StringComparison.OrdinalIgnoreCase);

    public static IEndpointRouteBuilder MapHorizonMFDEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<TelemetryStore>();
        var protos = app.ServiceProvider.GetRequiredService<ActiveProtoSource>();
        var time = app.ServiceProvider.GetService<TimeProvider>() ?? TimeProvider.System;

        app.MapGet(ApiIndexPath, ctx => Json.Write(ctx, 200, new
        {
            endpoints = new[]
                {
                    HomePage, DebugPrefix, SetupPage, PairingEndpoints.DevicesPage, AccessControl.PairPage,
                    "/status", "/schema", InputKeysPath, GameActionsPath, "/setup/checks", PairingEndpoints.DevicesListPath, AccessControl.PairStatusPath,
                    "/telemetry", "/telemetry/stream", LayoutEndpoints.LayoutsPath, ImageEndpoints.ImagesPath, LayoutEndpoints.ViewPage, LayoutEndpoints.EditPage, ViewerHub.Path,
                    SettingsEndpoints.SettingsPage, SettingsEndpoints.ValuesPath,
                }
                .Concat(store.SectionNames.Select(n => $"/telemetry/{n.Replace('_', '-')}")),
        }));

        app.MapGet("/status", ctx => Json.Write(ctx, 200, store.Status));

        app.MapGet("/schema", ctx => Json.Write(ctx, 200, SchemaBuilder.Build(protos.Current, protos.Build)));

        // The key names layouts may use, for the editor's key picker.
        app.MapGet(InputKeysPath, ctx => Json.Write(ctx, 200, new
        {
            keys = KeyNames.All.Order(StringComparer.Ordinal),
            modifiers = KeyNames.Modifiers.Order(StringComparer.Ordinal),
        }));

        // The game's actions layouts may trigger, for the editor's action picker.
        var gameActions = app.ServiceProvider.GetRequiredService<GameActionList>();
        app.MapGet(GameActionsPath, async (HttpContext ctx) => await Json.Write(ctx, 200, await gameActions.GetAsync(ctx.RequestAborted)));

        var setup = app.ServiceProvider.GetRequiredService<SetupChecker>();
        app.MapGet("/setup/checks", ctx => Json.Write(ctx, 200, setup.Check()));

        var fixer = app.ServiceProvider.GetRequiredService<SetupFixer>();
        app.MapPost(SetupFixesPrefix + "/{id}", async (HttpContext ctx, string id) =>
        {
            var result = await fixer.ApplyAsync(id, ctx.RequestAborted);
            if (result is null)
            {
                await Json.Write(ctx, 404, new { error = $"Unknown fix \"{id}\"", fixes = SetupFixer.FixIds });
                return;
            }
            await Json.Write(ctx, result.Ok ? 200 : 409, result);
        });

        app.MapGet("/telemetry", ctx =>
        {
            if (!TryParseDuration(ctx.Request.Query["maxAge"], out var maxAge)) return InvalidMaxAge(ctx);
            var now = time.GetUtcNow();
            var sections = store.GetAllSections()
                .ToDictionary(kv => kv.Key, kv => maxAge is { } age ? kv.Value.ApplyMaxAge(age, now) : kv.Value);
            return Json.Write(ctx, 200, new { status = store.Status, sections });
        });

        app.MapGet("/telemetry/stream", ctx => SseEndpoint.Handle(ctx, store));

        app.MapGet("/telemetry/{section}", (HttpContext ctx, string section) =>
        {
            var lookup = BuildSectionLookup(store.SectionNames);
            if (!lookup.TryGetValue(section.ToLowerInvariant(), out var name))
            {
                return Json.Write(ctx, 404, new { error = $"Unknown section \"{section}\"", sections = store.SectionNames });
            }
            if (name == TelemetryStore.EventsSection)
            {
                // maxAge is ignored here: `since` already covers it.
                if (!TryParseSince(ctx.Request.Query["since"], out var since))
                {
                    return Json.Write(ctx, 400, new { error = "Invalid 'since' (use epoch ms or an ISO date)" });
                }
                return Json.Write(ctx, 200, new { events = store.GetEvents(since), connected = store.Status.Connected });
            }
            if (!TryParseDuration(ctx.Request.Query["maxAge"], out var maxAge)) return InvalidMaxAge(ctx);

            var state = store.GetSection(name) ?? SectionState.Empty;
            if (maxAge is { } age)
            {
                state = state.ApplyMaxAge(age, time.GetUtcNow());
                return Json.Write(ctx, 200, new { data = state.Data, updatedAt = state.UpdatedAt, stale = state.Stale, connected = store.Status.Connected });
            }
            return Json.Write(ctx, 200, new { data = state.Data, updatedAt = state.UpdatedAt, connected = store.Status.Connected });
        });

        // The web app is built with base "/": its files are under /assets/, and the pages are client
        // routes that all load index.html. Routing ignores a trailing slash, so "/debug" and
        // "/debug/" both land on the first one.
        app.MapGet(DebugPrefix + "{**path}", (HttpContext ctx, string? path) =>
        {
            if (!ctx.Request.Path.Value!.StartsWith(DebugPrefix, StringComparison.Ordinal))
            {
                ctx.Response.Redirect(DebugPrefix);
                return Task.CompletedTask;
            }
            return StaticFiles.ServeIndex(ctx);
        });
        app.MapGet(HomePage, StaticFiles.ServeIndex);
        app.MapGet(SetupPage, StaticFiles.ServeIndex);
        app.MapPairingEndpoints();
        app.MapLayoutEndpoints();
        app.MapImageEndpoints();
        app.MapSettingsEndpoints();
        app.MapHub<ViewerHub>(ViewerHub.Path);
        app.MapGet(AssetsPrefix + "{**path}", (HttpContext ctx, string? path) =>
            StaticFiles.Serve(ctx, AssetsPrefix + path, fallbackToIndex: false));
        StaticFiles.MapInstallFiles(app);

        app.MapFallback("{**path}", ctx => Json.Write(ctx, 404, new { error = "Not found" }));
        return app;
    }

    private static Task InvalidMaxAge(HttpContext ctx) =>
        Json.Write(ctx, 400, new { error = "Invalid 'maxAge' (use ms, or a number with ms, s or m)" });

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
        if (double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var ms))
        {
            // Out-of-range values would throw in AddMilliseconds (a 500 instead of a 400).
            if (!double.IsFinite(ms) || ms < MinEpochMs || ms > MaxEpochMs) return false;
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

    /// <summary>
    /// Parses <c>?maxAge=</c>: milliseconds as a plain number (<c>2000</c>), or a number with
    /// <c>ms</c>, <c>s</c> or <c>m</c> (<c>500ms</c>, <c>2s</c>, <c>1.5m</c>). Missing or empty means none.
    /// </summary>
    internal static bool TryParseDuration(string? raw, out TimeSpan? duration)
    {
        duration = null;
        if (string.IsNullOrEmpty(raw)) return true;
        var text = raw.Trim().ToLowerInvariant();
        var (number, factor) = text switch
        {
            _ when text.EndsWith("ms", StringComparison.Ordinal) => (text[..^2], 1d),
            _ when text.EndsWith('s') => (text[..^1], 1000d),
            _ when text.EndsWith('m') => (text[..^1], 60_000d),
            _ => (text, 1d),
        };
        if (!double.TryParse(number, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value)
            || !double.IsFinite(value * factor)
            || value * factor >= TimeSpan.MaxValue.TotalMilliseconds)
        {
            return false;
        }
        duration = TimeSpan.FromMilliseconds(value * factor);
        return true;
    }

    private static readonly double MinEpochMs = DateTimeOffset.MinValue.ToUnixTimeMilliseconds();
    private static readonly double MaxEpochMs = DateTimeOffset.MaxValue.ToUnixTimeMilliseconds();
}
