using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Layouts;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Layouts: <c>GET /layouts</c>, <c>GET/PUT/DELETE /layouts/{id}</c>, and the
/// pages <c>/view</c>, <c>/view/{id}</c>, <c>/edit</c> and <c>/edit/{id}</c>. Reads are open like
/// telemetry. Writes are for this PC only (<see cref="LocalWriteGuard"/>, checked in
/// <see cref="Endpoints.UseScDataTunnelHttpRules"/>): a paired device can open the editor but not save.
/// </summary>
public static class LayoutEndpoints
{
    public const string LayoutsPath = "/layouts";
    public const string ViewPage = "/view";
    public const string EditPage = "/edit";

    /// <summary>The writes that only this PC may make.</summary>
    public static bool IsLocalWrite(HttpRequest request) =>
        (HttpMethods.IsPut(request.Method) || HttpMethods.IsDelete(request.Method))
        && request.Path.StartsWithSegments(LayoutsPath, StringComparison.OrdinalIgnoreCase);

    public static IEndpointRouteBuilder MapLayoutEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<LayoutStore>();

        app.MapGet(LayoutsPath, ctx => StoreErrors.Catch(ctx, "list the layouts", () => Json.Write(ctx, 200, new { layouts = store.List() })));

        app.MapGet(LayoutsPath + "/{id}", (HttpContext ctx, string id) => StoreErrors.Catch(ctx, $"read layout \"{id}\"", () =>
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
        }));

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

            LayoutPutResult result;
            try
            {
                if (!LayoutStore.IsAllowedForNew(id) && store.Get(id) is null)
                {
                    await Json.Write(ctx, 400, new { error = $"Windows doesn't allow files named \"{id}\". Use another name." });
                    return;
                }
                result = store.Put(id, body, PreconditionOf(ctx.Request));
            }
            catch (Exception ex) when (StoreErrors.IsStoreError(ex))
            {
                await StoreErrors.Write(ctx, $"save layout \"{id}\"", ex);
                return;
            }
            if (result.Conflict)
            {
                await Json.Write(ctx, StatusCodes.Status412PreconditionFailed, new { error = result.Error, etag = result.ETag });
                return;
            }
            if (result.Error is { } error)
            {
                await Json.Write(ctx, 400, new { error });
                return;
            }
            ctx.Response.Headers.ETag = result.ETag;
            await Json.Write(ctx, 200, result.Saved!);
        });

        app.MapDelete(LayoutsPath + "/{id}", (HttpContext ctx, string id) => StoreErrors.Catch(ctx, $"delete layout \"{id}\"", () =>
        {
            if (!store.Delete(id)) return Json.Write(ctx, 404, new { error = $"Unknown layout \"{id}\"" });
            ctx.Response.StatusCode = StatusCodes.Status204NoContent;
            return Task.CompletedTask;
        }));

        // Client routes of the web app. Routing ignores a trailing slash.
        foreach (var page in new[] { ViewPage, EditPage })
        {
            app.MapGet(page, StaticFiles.ServeIndex);
            app.MapGet(page + "/{**path}", (HttpContext ctx, string? path) => StaticFiles.ServeIndex(ctx));
        }
        return app;
    }

    /// <summary>
    /// <c>If-Match</c> (the editor's "only if nobody saved since I loaded it") and <c>If-None-Match: *</c>
    /// (new layouts, which must not replace one). Neither: the save is unconditional, as for scripts.
    /// </summary>
    internal static LayoutPrecondition PreconditionOf(HttpRequest request)
    {
        static string[] Tags(string header) => header.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        var ifMatch = Tags(request.Headers.IfMatch.ToString());
        var createOnly = Tags(request.Headers.IfNoneMatch.ToString()).Contains("*");
        return new LayoutPrecondition(ifMatch.Length > 0 ? ifMatch : null, createOnly);
    }
}
