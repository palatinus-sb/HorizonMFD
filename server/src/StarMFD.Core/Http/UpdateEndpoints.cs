using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace StarMFD.Core.Http;

/// <summary>
/// The settings page's updates: <c>GET /settings/updates</c> (as of the last check; it never contacts
/// GitHub itself), <c>POST /settings/updates/check</c> and <c>POST /settings/updates/install</c>.
/// Which version to install is a setting (<c>updateChannel</c>). For this PC only, like the rest of
/// <see cref="SettingsEndpoints"/>.
/// </summary>
internal static class UpdateEndpoints
{
    public const string StatePath = "/settings/updates";
    public const string CheckPath = "/settings/updates/check";
    public const string InstallPath = "/settings/updates/install";

    public static void Map(IEndpointRouteBuilder app)
    {
        var updates = app.ServiceProvider.GetRequiredService<IAppUpdates>();

        app.MapGet(StatePath, ctx => LocalWriteGuard.RejectRead(ctx) is { } reason
            ? Json.Write(ctx, 403, new { error = reason })
            : Json.Write(ctx, 200, updates.State));

        // LocalWriteGuard has already run for the writes (SettingsEndpoints.IsLocalWrite).
        app.MapPost(CheckPath, ctx =>
        {
            if (!updates.State.Supported) return NotSupported(ctx);
            updates.Check();
            return Json.Write(ctx, 202, updates.State);
        });

        app.MapPost(InstallPath, ctx =>
        {
            if (!updates.State.Supported) return NotSupported(ctx);
            if (updates.State.Ready is not { } ready) return Json.Write(ctx, 409, new { error = "No update is ready to install." });
            if (updates.StartInstall() is { } error) return Json.Write(ctx, 500, new { error });
            // After the answer has gone out: quitting stops this web server.
            ctx.Response.OnCompleted(() =>
            {
                updates.QuitToInstall();
                return Task.CompletedTask;
            });
            return Json.Write(ctx, 202, new { installing = ready.Version });
        });
    }

    private static Task NotSupported(HttpContext ctx) =>
        Json.Write(ctx, 409, new { error = "Only installed copies of StarMFD can update themselves." });
}
