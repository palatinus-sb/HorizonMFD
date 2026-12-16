using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Protos;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Settings → Protos: which protos decode the telemetry (<c>GET /settings/protos</c>),
/// <i>Re-extract now</i> (<c>POST /settings/protos/reextract</c>) and <i>Export .proto files</i>
/// (<c>GET /settings/protos/export</c>, a zip of the reconstructed files and the descriptor set: the
/// ones in use, or a cached build's with <c>?channel=&amp;buildKey=</c>).
/// </summary>
internal static partial class ProtoSettingsEndpoints
{
    public const string InfoPath = "/settings/protos";
    public const string ReextractPath = "/settings/protos/reextract";
    public const string ExportPath = "/settings/protos/export";

    public static void Map(IEndpointRouteBuilder app)
    {
        var active = app.ServiceProvider.GetRequiredService<ActiveProtoSource>();
        var resolver = app.ServiceProvider.GetRequiredService<ProtoResolver>();
        var cache = app.ServiceProvider.GetRequiredService<ProtoCache>();
        var game = app.ServiceProvider.GetRequiredService<GameMonitor>();

        app.MapGet(InfoPath, ctx =>
        {
            if (LocalWriteGuard.RejectRead(ctx) is { } reason) return Json.Write(ctx, 403, new { error = reason });
            var status = resolver.Status;
            var install = game.Current.Active;
            return Json.Write(ctx, 200, new
            {
                source = active.Current.Name,
                // The active channel's Settings → Telemetry source, as running.
                mode = resolver.ActiveMode.Name(),
                build = active.Build,
                extracting = status.Extracting,
                lastError = status.LastError,
                lastExtractedAt = status.LastExtractedAt,
                install = install is null ? null : new { channel = install.Channel, exePath = install.ExePath },
                cached = cache.List().Select(m => new { m.Channel, m.BuildKey, m.Branch, m.Version, m.Changelist, m.Origin, m.SavedAt }),
                cacheDir = cache.Root,
            });
        });

        // LocalWriteGuard has already run (SettingsEndpoints.IsLocalWrite).
        app.MapPost(ReextractPath, ctx =>
        {
            if (resolver.Status.Extracting) return Json.Write(ctx, 409, new { error = "Already extracting" });
            resolver.RequestReextract();
            return Json.Write(ctx, 202, new { extracting = true });
        });

        app.MapGet(ExportPath, async ctx =>
        {
            if (LocalWriteGuard.RejectRead(ctx) is { } reason)
            {
                await Json.Write(ctx, 403, new { error = reason });
                return;
            }
            string? channel = ctx.Request.Query["channel"];
            string? buildKey = ctx.Request.Query["buildKey"];
            if (!string.IsNullOrWhiteSpace(channel) && !string.IsNullOrWhiteSpace(buildKey))
            {
                if (cache.TryLoad(channel, buildKey, out var meta) is not { } cached)
                {
                    await Json.Write(ctx, 404, new { error = "That build isn't cached" });
                    return;
                }
                await WriteZip(ctx, cached, $"sc-telemetry-protos-{meta?.Channel ?? channel}-{meta?.Branch ?? buildKey}");
                return;
            }
            var build = active.Build;
            var name = build is null ? $"sc-telemetry-protos-{active.Current.Name}" : $"sc-telemetry-protos-{build.Channel}-{build.Branch ?? build.BuildKey}";
            await WriteZip(ctx, DescriptorsOf(active.Current), name);
        });
    }

    private static async Task WriteZip(HttpContext ctx, FileDescriptorSet set, string name)
    {
        var bytes = Zip(set);
        ctx.Response.StatusCode = 200;
        ctx.Response.ContentType = "application/zip";
        ctx.Response.Headers.ContentDisposition = $"attachment; filename=\"{UnsafeFileChars().Replace(name, "_")}.zip\"";
        ctx.Response.Headers.CacheControl = "no-store";
        await ctx.Response.Body.WriteAsync(bytes, ctx.RequestAborted);
    }

    /// <summary>The descriptors a source decodes with.</summary>
    public static FileDescriptorSet DescriptorsOf(IProtoSource source) =>
        source is DescriptorProtoSource descriptors ? descriptors.Set : BundledProtoSource.DescriptorSet();

    /// <summary>The <c>.proto</c> files at their import paths, and <c>descriptors.binpb</c> for <c>protoc --descriptor_set_in</c>.</summary>
    public static byte[] Zip(FileDescriptorSet set)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, text) in ProtoTextPrinter.Print(set))
            {
                // Import paths are relative ("sc/game/…"); never let one climb out of the zip.
                var path = name.Replace('\\', '/').TrimStart('/');
                if (path.Split('/').Any(p => p is ".." or "")) continue;
                using var entry = zip.CreateEntry(path).Open();
                entry.Write(Encoding.UTF8.GetBytes(text));
            }
            using var descriptors = zip.CreateEntry(ProtoCache.DescriptorsFile).Open();
            set.WriteTo(descriptors);
        }
        return buffer.ToArray();
    }

    [GeneratedRegex(@"[^A-Za-z0-9._-]")]
    private static partial Regex UnsafeFileChars();
}
