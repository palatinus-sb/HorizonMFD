using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Layouts;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Layouts (docs/PLAN.md 2.3): <c>GET /layouts</c>, <c>GET/PUT/DELETE /layouts/{id}</c>, and the
/// viewer pages <c>/view</c> and <c>/view/{id}</c>. Reads are open like telemetry. Writes are for this
/// PC only for now (<see cref="LocalWriteGuard"/>, checked in <see cref="Endpoints.UseScDataTunnelHttpRules"/>);
/// paired devices get them with the editor (phase 6).
/// </summary>
public static class LayoutEndpoints
{
    public const string LayoutsPath = "/layouts";
    public const string ViewPage = "/view";

    /// <summary>The writes that only this PC may make.</summary>
    public static bool IsLocalWrite(HttpRequest request) =>
        (HttpMethods.IsPut(request.Method) || HttpMethods.IsDelete(request.Method))
        && request.Path.StartsWithSegments(LayoutsPath, StringComparison.OrdinalIgnoreCase);

    public static IEndpointRouteBuilder MapLayoutEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<LayoutStore>();

        app.MapGet(LayoutsPath, ctx => Json.Write(ctx, 200, new { layouts = store.List() }));

        app.MapGet(LayoutsPath + "/{id}", (HttpContext ctx, string id) =>
        {
            if (store.Get(id) is not { } layout) return Json.Write(ctx, 404, new { error = $"Unknown layout \"{id}\"" });
            ctx.Response.Headers.ETag = layout.ETag;
            ctx.Response.Headers.CacheControl = "no-cache";
            var ifNoneMatch = ctx.Request.Headers.IfNoneMatch.ToString().Split(',', StringSplitOptions.TrimEntries);
            if (ifNoneMatch.Contains(layout.ETag) || ifNoneMatch.Contains("*"))
            {
                ctx.Response.StatusCode = StatusCodes.Status304NotModified;
                return Task.CompletedTask;
            }
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            return ctx.Response.WriteAsync(layout.Json, ctx.RequestAborted);
        });

        app.MapPut(LayoutsPath + "/{id}", async (HttpContext ctx, string id) =>
        {
            if (!ctx.Request.HasJsonContentType())
            {
                await Json.Write(ctx, StatusCodes.Status415UnsupportedMediaType, new { error = "Send the layout as JSON" });
                return;
            }
            if (ctx.Request.ContentLength is > LayoutStore.MaxBytes)
            {
                await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Layout too large" });
                return;
            }

            JsonNode? body;
            try
            {
                using var limited = new MemoryStream();
                var buffer = new byte[16 * 1024];
                int read;
                while ((read = await ctx.Request.Body.ReadAsync(buffer, ctx.RequestAborted)) > 0)
                {
                    if (limited.Length + read > LayoutStore.MaxBytes)
                    {
                        await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Layout too large" });
                        return;
                    }
                    limited.Write(buffer, 0, read);
                }
                body = JsonNode.Parse(limited.ToArray());
            }
            catch (JsonException)
            {
                await Json.Write(ctx, 400, new { error = "Invalid JSON" });
                return;
            }

            if (store.Put(id, body, out var saved) is { } error)
            {
                await Json.Write(ctx, 400, new { error });
                return;
            }
            await Json.Write(ctx, 200, saved!);
        });

        app.MapDelete(LayoutsPath + "/{id}", (HttpContext ctx, string id) =>
        {
            if (!store.Delete(id)) return Json.Write(ctx, 404, new { error = $"Unknown layout \"{id}\"" });
            ctx.Response.StatusCode = StatusCodes.Status204NoContent;
            return Task.CompletedTask;
        });

        // Client routes of the web app. Routing ignores a trailing slash.
        app.MapGet(ViewPage, StaticFiles.ServeIndex);
        app.MapGet(ViewPage + "/{**path}", (HttpContext ctx, string? path) => StaticFiles.ServeIndex(ctx));
        return app;
    }
}
