using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Layouts;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Images for widget icons (<see cref="ImageStore"/>): <c>GET /images</c>, <c>GET/DELETE /images/{name}</c>
/// and <c>POST /images?name=</c> with the file as the body. Reads are for the app's own pages, like the layouts; uploads
/// and deletes are for this PC only (<see cref="LocalWriteGuard"/>, checked in
/// <see cref="Endpoints.UseScDataTunnelHttpRules"/>).
/// </summary>
public static class ImageEndpoints
{
    public const string ImagesPath = "/images";

    /// <summary>
    /// For SVGs: opened on their own (not as an <c>&lt;img&gt;</c>), they could run script on the
    /// app's origin. This keeps them inert.
    /// </summary>
    internal const string SvgPolicy = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

    /// <summary>The writes that only this PC may make.</summary>
    public static bool IsLocalWrite(HttpRequest request) =>
        (HttpMethods.IsPost(request.Method) || HttpMethods.IsDelete(request.Method) || HttpMethods.IsPut(request.Method))
        && request.Path.StartsWithSegments(ImagesPath, StringComparison.OrdinalIgnoreCase);

    public static IEndpointRouteBuilder MapImageEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<ImageStore>();

        app.MapGet(ImagesPath, ctx => StoreErrors.Catch(ctx, "list the images", () => Json.Write(ctx, 200, new { images = store.List() })));

        app.MapGet(ImagesPath + "/{name}", (HttpContext ctx, string name) => StoreErrors.Catch(ctx, $"read image \"{name}\"", () =>
        {
            if (store.Get(name) is not { } image) return Json.Write(ctx, 404, new { error = $"Unknown image \"{name}\"" });
            var headers = ctx.Response.Headers;
            headers.ETag = image.ETag;
            headers.CacheControl = "no-cache";
            headers.XContentTypeOptions = "nosniff";
            if (image.ContentType == "image/svg+xml") headers.ContentSecurityPolicy = SvgPolicy;
            var ifNoneMatch = ctx.Request.Headers.IfNoneMatch.ToString().Split(',', StringSplitOptions.TrimEntries);
            if (ifNoneMatch.Contains(image.ETag))
            {
                ctx.Response.StatusCode = StatusCodes.Status304NotModified;
                return Task.CompletedTask;
            }
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = image.ContentType;
            ctx.Response.ContentLength = image.Bytes.Length;
            return ctx.Response.Body.WriteAsync(image.Bytes, ctx.RequestAborted).AsTask();
        }));

        app.MapPost(ImagesPath, async (HttpContext ctx) =>
        {
            if (ctx.Request.ContentLength is > ImageStore.MaxBytes)
            {
                await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Image too large (up to 1 MB)" });
                return;
            }
            using var body = new MemoryStream();
            var buffer = new byte[16 * 1024];
            int read;
            while ((read = await ctx.Request.Body.ReadAsync(buffer, ctx.RequestAborted)) > 0)
            {
                if (body.Length + read > ImageStore.MaxBytes)
                {
                    await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Image too large (up to 1 MB)" });
                    return;
                }
                body.Write(buffer, 0, read);
            }

            ImageAddResult result;
            try
            {
                result = store.Add(ctx.Request.Query["name"].ToString(), body.ToArray());
            }
            catch (Exception ex) when (StoreErrors.IsStoreError(ex))
            {
                await StoreErrors.Write(ctx, "save the image", ex);
                return;
            }
            if (result.Error is { } error)
            {
                await Json.Write(ctx, result.TooLarge ? StatusCodes.Status413PayloadTooLarge : 400, new { error });
                return;
            }
            await Json.Write(ctx, StatusCodes.Status201Created, result.Saved!);
        });

        app.MapDelete(ImagesPath + "/{name}", (HttpContext ctx, string name) => StoreErrors.Catch(ctx, $"delete image \"{name}\"", () =>
        {
            if (!store.Delete(name)) return Json.Write(ctx, 404, new { error = $"Unknown image \"{name}\"" });
            ctx.Response.StatusCode = StatusCodes.Status204NoContent;
            return Task.CompletedTask;
        }));
        return app;
    }
}
