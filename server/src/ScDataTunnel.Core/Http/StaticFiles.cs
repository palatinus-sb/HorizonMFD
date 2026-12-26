using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.DependencyInjection;

namespace ScDataTunnel.Core.Http;

/// <summary>The directory holding the built web app (debug and setup pages).</summary>
public sealed record WebRoot(string Path);

/// <summary>
/// Serves the built web app. Unknown paths fall back to index.html
/// (unless <c>fallbackToIndex</c> is off); paths escaping the web root are rejected.
/// </summary>
internal static class StaticFiles
{
    private static readonly FileExtensionContentTypeProvider ContentTypes = new();

    /// <summary>
    /// For the pages: only the app's own scripts run, images can't come from elsewhere (a shared layout's
    /// colors end up in CSS, so one could name a remote image), and no other site can put a page in a
    /// frame and have its buttons clicked. Styles are inline because emotion and antd inject them.
    /// Connections: the viewer hub's WebSocket (older Safari doesn't count it as <c>'self'</c>), and this
    /// PC's other ports, where the app is after a port change (waitForApp in useSettings.ts).
    /// </summary>
    internal const string PagePolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        + "media-src 'self' data:; connect-src 'self' ws: http://127.0.0.1:* http://localhost:*; "
        + "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

    // The installable-app files at the site root (vite-plugin-pwa, vite.config.ts).
    public const string ManifestPath = "/manifest.webmanifest";
    public const string AppleTouchIconPath = "/apple-touch-icon.png";
    public const string IconsPrefix = "/icons";
    public const string ServiceWorkerPath = "/sw.js";

    /// <summary>
    /// The manifest and icons: open to unpaired devices too, since browsers fetch the manifest without
    /// cookies, and Add to Home Screen happens before pairing in the new app.
    /// </summary>
    public static bool IsInstallFile(PathString path) =>
        path.Equals(ManifestPath, StringComparison.OrdinalIgnoreCase)
        || path.Equals(AppleTouchIconPath, StringComparison.OrdinalIgnoreCase)
        || path.StartsWithSegments(IconsPrefix, StringComparison.OrdinalIgnoreCase);

    /// <summary>The manifest, icons and service worker at the site root.</summary>
    public static void MapInstallFiles(IEndpointRouteBuilder app)
    {
        foreach (var file in new[] { ManifestPath, AppleTouchIconPath, ServiceWorkerPath })
        {
            app.MapGet(file, (HttpContext ctx) => Serve(ctx, file, fallbackToIndex: false));
        }
        app.MapGet("/workbox-{hash}.js", (HttpContext ctx, string hash) => Serve(ctx, $"/workbox-{hash}.js", fallbackToIndex: false));
        app.MapGet(IconsPrefix + "/{**path}", (HttpContext ctx, string? path) => Serve(ctx, $"{IconsPrefix}/{path}", fallbackToIndex: false));
    }

    /// <summary>index.html, for the app's client routes.</summary>
    public static Task ServeIndex(HttpContext ctx) => Serve(ctx, "");

    public static Task Serve(HttpContext ctx, string relativePath, bool fallbackToIndex = true)
    {
        // Without the trailing separator the prefix check below would match nothing ("…\web\" + "\").
        var webDir = Path.TrimEndingDirectorySeparator(ctx.RequestServices.GetRequiredService<WebRoot>().Path);
        var indexFile = Path.Combine(webDir, "index.html");
        if (!File.Exists(indexFile))
        {
            return Json.Write(ctx, 404, new { error = $"Debug page not built (no {indexFile}). Run \"yarn build\"." });
        }

        var resolved = Path.GetFullPath(Path.Combine(webDir, "." + Normalize(relativePath)));
        if (resolved != webDir && !resolved.StartsWith(webDir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
        {
            return Json.Write(ctx, 403, new { error = "Forbidden" });
        }

        if (File.Exists(resolved))
        {
            // Vite emits content-hashed file names under assets/, so those can be cached long-term.
            var immutable = resolved.StartsWith(Path.Combine(webDir, "assets") + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
            return SendFile(ctx, resolved, immutable ? "public, max-age=31536000, immutable" : "no-cache");
        }
        if (!fallbackToIndex) return Json.Write(ctx, 404, new { error = "Not found" });
        return SendFile(ctx, indexFile, "no-cache");
    }

    /// <summary>Collapses <c>..</c> and <c>.</c> segments the way <c>path.posix.normalize("/" + p)</c> does.</summary>
    private static string Normalize(string relativePath)
    {
        var stack = new List<string>();
        foreach (var segment in relativePath.Replace('\\', '/').Split('/'))
        {
            if (segment is "" or ".") continue;
            if (segment == "..")
            {
                if (stack.Count > 0) stack.RemoveAt(stack.Count - 1);
                continue;
            }
            stack.Add(segment);
        }
        return "/" + string.Join('/', stack);
    }

    private static Task SendFile(HttpContext ctx, string path, string cacheControl)
    {
        if (!ContentTypes.TryGetContentType(path, out var type)) type = "application/octet-stream";
        if (type.StartsWith("text/", StringComparison.Ordinal) || type.EndsWith("javascript", StringComparison.Ordinal))
        {
            type += "; charset=utf-8";
        }
        ctx.Response.StatusCode = 200;
        ctx.Response.ContentType = type;
        var headers = ctx.Response.Headers;
        headers.CacheControl = cacheControl;
        headers.XContentTypeOptions = "nosniff";
        if (type.StartsWith("text/html", StringComparison.Ordinal))
        {
            headers.ContentSecurityPolicy = PagePolicy;
            headers["Referrer-Policy"] = "no-referrer";
        }
        return ctx.Response.SendFileAsync(path, ctx.RequestAborted);
    }
}
