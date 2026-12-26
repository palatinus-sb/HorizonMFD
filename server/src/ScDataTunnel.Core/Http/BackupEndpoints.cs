using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Backup;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Settings → Backups: list (<c>GET /settings/backups</c>), <i>Back up now</i>
/// (<c>POST /settings/backups</c>), <i>Open folder</i> and <i>Restore</i>. The posts are local writes
/// (<see cref="SettingsEndpoints.IsLocalWrite"/>).
/// </summary>
internal static class BackupEndpoints
{
    public const string ListPath = "/settings/backups";
    public const string OpenFolderPath = "/settings/backups/open-folder";

    public static void Map(IEndpointRouteBuilder app)
    {
        var backups = app.ServiceProvider.GetRequiredService<BackupService>();
        var control = app.ServiceProvider.GetRequiredService<IAppControl>();

        app.MapGet(ListPath, ctx =>
        {
            if (LocalWriteGuard.RejectRead(ctx) is { } reason) return Json.Write(ctx, 403, new { error = reason });
            return Json.Write(ctx, 200, new { folder = backups.Directory, canOpenFolder = control.CanOpenFolder, backups = backups.List() });
        });

        app.MapPost(ListPath, ctx =>
        {
            try
            {
                return Json.Write(ctx, 201, new { backup = backups.Create() });
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return Json.Write(ctx, 500, new { error = $"Could not write the backup to {backups.Directory}: {ex.Message}" });
            }
        });

        app.MapPost(OpenFolderPath, ctx =>
        {
            if (!control.CanOpenFolder) return Json.Write(ctx, 409, new { error = "This copy of StarMFD can't open folders. The backups are in " + backups.Directory });
            control.OpenFolder(backups.Directory);
            return Json.Write(ctx, 200, new { opened = backups.Directory });
        });

        app.MapPost(ListPath + "/{name}/restore", (HttpContext ctx, string name) =>
        {
            var result = backups.Restore(name);
            if (result.Error is { } error) return Json.Write(ctx, result.NotFound ? 404 : result.Failed ? 500 : 400, new { error });
            return Json.Write(ctx, 200, new
            {
                restartRequired = result.RestartRequired,
                layouts = result.Layouts,
                images = result.Images,
                securityChanges = result.SecurityChanges ?? [],
                previous = result.Previous,
            });
        });
    }
}
