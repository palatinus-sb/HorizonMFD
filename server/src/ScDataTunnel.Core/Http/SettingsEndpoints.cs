using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// The settings page (docs/PLAN.md 2.1): <c>/settings</c>, <c>GET/PUT /settings/values</c>,
/// <c>POST /settings/restart</c>, the protos (<see cref="ProtoSettingsEndpoints"/>) and backups (<see cref="BackupEndpoints"/>). Everything is for this PC only and same-origin: the values name
/// folders on the PC, and changing them can open the app to the LAN.
/// </summary>
public static class SettingsEndpoints
{
    public const string SettingsPage = "/settings";
    public const string ValuesPath = "/settings/values";
    public const string RestartPath = "/settings/restart";

    private const int MaxBodyBytes = 16 * 1024;

    /// <summary>No CORS for any of it (checked in <see cref="Endpoints.UseScDataTunnelHttpRules"/>).</summary>
    public static bool IsSameOriginOnly(PathString path) => path.StartsWithSegments(SettingsPage, StringComparison.OrdinalIgnoreCase);

    /// <summary>The writes that only this PC may make (<see cref="LocalWriteGuard"/>).</summary>
    public static bool IsLocalWrite(HttpRequest request) =>
        (HttpMethods.IsPut(request.Method) && request.Path.Equals(ValuesPath, StringComparison.OrdinalIgnoreCase))
        || (HttpMethods.IsPost(request.Method) && IsSameOriginOnly(request.Path));

    public static IEndpointRouteBuilder MapSettingsEndpoints(this IEndpointRouteBuilder app)
    {
        var store = app.ServiceProvider.GetRequiredService<SettingsStore>();
        var control = app.ServiceProvider.GetRequiredService<IAppControl>();

        app.MapGet(SettingsPage, StaticFiles.ServeIndex);

        app.MapGet(ValuesPath, ctx =>
        {
            if (LocalWriteGuard.RejectRead(ctx) is { } reason) return Json.Write(ctx, 403, new { error = reason });
            SettingsEdit file;
            try
            {
                file = SettingsEdit.From(store.ReadFile());
            }
            catch (InvalidOperationException ex)
            {
                return Json.Write(ctx, 500, new { error = ex.Message, path = store.FilePath });
            }
            return Json.Write(ctx, 200, new
            {
                file,
                running = SettingsEdit.From(store.Running),
                // What a restart would run on: the file with the environment applied.
                next = SettingsEdit.From(store.Current),
                envOverrides = store.EnvironmentOverrides,
                restartPending = store.RestartPending,
                liveSettings = SettingsStore.LiveSettings,
                canRestart = control.CanRestart,
                path = store.FilePath,
            });
        });

        // LocalWriteGuard has already run for this one and for the restart.
        app.MapPut(ValuesPath, async ctx =>
        {
            if (!ctx.Request.HasJsonContentType())
            {
                await Json.Write(ctx, StatusCodes.Status415UnsupportedMediaType, new { error = "Send the settings as JSON" });
                return;
            }
            if (ctx.Request.ContentLength is > MaxBodyBytes)
            {
                await Json.Write(ctx, StatusCodes.Status413PayloadTooLarge, new { error = "Too large" });
                return;
            }
            SettingsEdit? edit;
            try
            {
                edit = await JsonSerializer.DeserializeAsync<SettingsEdit>(ctx.Request.Body, Json.Options, ctx.RequestAborted);
            }
            catch (JsonException)
            {
                edit = null;
            }
            if (edit is null)
            {
                await Json.Write(ctx, 400, new { error = "Invalid JSON" });
                return;
            }

            SettingsSaveResult result;
            try
            {
                result = store.Save(edit);
            }
            catch (InvalidOperationException ex)
            {
                await Json.Write(ctx, 500, new { error = ex.Message });
                return;
            }
            if (result.Errors is { } errors)
            {
                await Json.Write(ctx, 400, new { error = "Some settings are not valid", errors });
                return;
            }
            await Json.Write(ctx, 200, new { restartRequired = result.RestartRequired, warnings = result.Warnings });
        });

        app.MapPost(RestartPath, ctx =>
        {
            if (!control.CanRestart)
            {
                return Json.Write(ctx, 409, new { error = "This copy can't restart itself. Restart it from the tray, or start it again." });
            }
            // After the answer has gone out: the restart stops this web server.
            ctx.Response.OnCompleted(() =>
            {
                control.RequestRestart();
                return Task.CompletedTask;
            });
            return Json.Write(ctx, 202, new { restarting = true });
        });

        ProtoSettingsEndpoints.Map(app);
        BackupEndpoints.Map(app);
        return app;
    }
}
