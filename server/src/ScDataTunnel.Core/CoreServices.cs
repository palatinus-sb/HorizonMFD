using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Protos;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core;

/// <summary>Shared wiring for the tray app, headless runs and tests.</summary>
public static class CoreServices
{
    /// <param name="startTelemetryClient">False in tests that feed the store directly.</param>
    public static IServiceCollection AddScDataTunnelCore(
        this IServiceCollection services, AppSettings settings, bool startTelemetryClient = true)
    {
        services.AddSingleton(settings);
        services.AddSingleton<IProtoSource, BundledProtoSource>();
        services.AddSingleton(new WebRoot(AppPaths.ResolveDir(settings.WebDir)));
        services.AddSingleton(sp =>
        {
            var protos = sp.GetRequiredService<IProtoSource>();
            return new TelemetryStore(
                protos.SectionNames,
                settings.GrpcAddress,
                protos.Name,
                settings.EventsBuffer,
                sp.GetService<TimeProvider>(),
                sp.GetService<ILogger<TelemetryStore>>());
        });
        if (startTelemetryClient)
        {
            services.AddHostedService(sp => new TelemetryClient(
                settings.GrpcAddress,
                sp.GetRequiredService<IProtoSource>(),
                sp.GetRequiredService<TelemetryStore>(),
                sp.GetRequiredService<ILogger<TelemetryClient>>()));
        }
        return services;
    }

    /// <summary>Adds the HTTP rules and maps every endpoint.</summary>
    public static WebApplication MapScDataTunnel(this WebApplication app)
    {
        app.UseScDataTunnelHttpRules();
        app.MapScDataTunnelEndpoints();
        return app;
    }

    /// <summary>Builds the web host on <see cref="AppSettings.HttpHost"/>:<see cref="AppSettings.HttpPort"/>.</summary>
    public static WebApplication BuildWebApp(AppSettings settings, string[] args, Action<WebApplicationBuilder>? configure = null)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            Args = args,
            ContentRootPath = AppContext.BaseDirectory,
        });
        builder.WebHost.UseUrls($"http://{settings.HttpHost}:{settings.HttpPort}");
        builder.Services.AddScDataTunnelCore(settings);
        configure?.Invoke(builder);

        var app = builder.Build();
        app.MapScDataTunnel();
        return app;
    }
}
