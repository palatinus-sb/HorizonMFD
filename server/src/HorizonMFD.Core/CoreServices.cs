using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using HorizonMFD.Core.Backup;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.GameLog;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Layouts;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Realtime;
using HorizonMFD.Core.Settings;
using HorizonMFD.Core.Setup;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core;

/// <summary>Shared wiring for the tray app, headless runs and tests.</summary>
public static class CoreServices
{
    private const long MaxRequestBytes = 2 * 1024 * 1024;

    /// <param name="startBackgroundServices">
    /// False in tests that feed the store directly: no game monitor, proto resolver or gRPC client.
    /// </param>
    public static IServiceCollection AddHorizonMFDCore(
        this IServiceCollection services, AppSettings settings, bool startBackgroundServices = true)
    {
        services.AddSingleton(settings);
        // The settings page edits the file; the app keeps running on `settings`.
        services.AddSingleton(_ => new SettingsStore(AppPaths.AppDataDir, settings));
        services.AddSingleton<IAppControl, NoAppControl>();
        services.AddSingleton<IAppUpdates, NoAppUpdates>();
        services.AddSingleton<BundledProtoSource>();
        services.AddSingleton(sp => new ActiveProtoSource(sp.GetRequiredService<BundledProtoSource>()));
        services.AddSingleton(new WebRoot(AppPaths.ResolveDir(settings.WebDir)));
        services.AddSingleton(new ProtoCache(Path.Combine(AppPaths.AppDataDir, "protos")));
        services.AddSingleton<IGameLocator>(sp => new WindowsGameLocator(settings.GameDir, sp.GetService<ILogger<WindowsGameLocator>>()));
        services.AddSingleton(sp => new GameMonitor(sp.GetRequiredService<IGameLocator>(), settings.Channel, sp.GetService<ILogger<GameMonitor>>()));
        // Key presses from the viewer hub.
        services.AddSingleton<IInputSink>(sp => OperatingSystem.IsWindows()
            ? new WindowsSendInputSink(sp.GetService<ILogger<WindowsSendInputSink>>())
            : new NoInputSink());
        services.AddSingleton<IFocusProbe>(sp => OperatingSystem.IsWindows()
            ? new WindowsFocusProbe(sp.GetService<ILogger<WindowsFocusProbe>>())
            : new NoFocusProbe());
        services.AddSingleton(sp =>
        {
            var settingsStore = sp.GetRequiredService<SettingsStore>();
            var input = new InputService(
                sp.GetRequiredService<IInputSink>(),
                sp.GetRequiredService<IFocusProbe>(),
                sp.GetRequiredService<GameMonitor>(),
                sp.GetRequiredService<TelemetryStore>(),
                () => settingsStore.Current.BringGameToFront,
                sp.GetService<TimeProvider>(),
                sp.GetService<ILogger<InputService>>(),
                skipFocusCheck: () => settingsStore.Current.SendWhenNotFocused,
                blockSystemKeys: () => settingsStore.Current.BlockSystemKeys,
                gameActions: sp.GetRequiredService<GameActionService>());
            // The status says whether the focus check is on, and that setting applies at once.
            settingsStore.Saved += input.RefreshStatus;
            return input;
        });
        // Watches focus for the status and lifts every key on shutdown.
        services.AddHostedService(sp => sp.GetRequiredService<InputService>());
        services.AddSingleton(sp => new TelemetryTarget(settings.GrpcAddress, sp.GetRequiredService<GameMonitor>()));
        // Game actions from the viewer hub, through the game's telemetry service.
        services.AddSingleton<IGameActions, GameActionClient>();
        services.AddSingleton(sp =>
        {
            var game = sp.GetRequiredService<GameMonitor>();
            var target = sp.GetRequiredService<TelemetryTarget>();
            var hub = sp.GetRequiredService<IHubContext<ViewerHub>>();
            return new GameActionService(
                sp.GetRequiredService<IGameActions>(),
                () => MayHaveGame(game, target),
                () => GamePaths.ReadTriggerActions(game.Current.Active?.Dir),
                (owner, outcome) => hub.Clients.Client(owner).SendAsync("pressResult", outcome),
                sp.GetService<TimeProvider>(),
                sp.GetService<ILogger<GameActionService>>());
        });
        services.AddSingleton(sp =>
        {
            var game = sp.GetRequiredService<GameMonitor>();
            var target = sp.GetRequiredService<TelemetryTarget>();
            return new GameActionList(sp.GetRequiredService<IGameActions>(), () => MayHaveGame(game, target));
        });
        services.AddSingleton<ISetupEnvironment>(sp => OperatingSystem.IsWindows()
            ? new WindowsSetupEnvironment(sp.GetService<ILogger<WindowsSetupEnvironment>>())
            : new NoSetupEnvironment());
        services.AddSingleton<GameLogScanner>();
        services.AddSingleton(sp => new DeviceStore(AppPaths.AppDataDir, sp.GetService<TimeProvider>(), sp.GetService<ILogger<DeviceStore>>()));
        services.AddSingleton(sp => new LayoutStore(AppPaths.AppDataDir, sp.GetService<ILogger<LayoutStore>>()));
        services.AddSingleton(sp => new ImageStore(AppPaths.AppDataDir, sp.GetService<ILogger<ImageStore>>()));
        services.AddSingleton(sp => new BackupService(AppPaths.BackupDir, sp.GetRequiredService<LayoutStore>(), sp.GetRequiredService<ImageStore>(), sp.GetRequiredService<SettingsStore>()));
        services.AddSingleton<WidgetActions>();
        services.AddSingleton<ViewerConnections>();
        services.AddSignalR().AddJsonProtocol(o => o.PayloadSerializerOptions = Json.Options);
        services.AddSingleton<TelemetryBroadcaster>();
        // Both push to the viewer hub; harmless in tests. The folder watch only runs for real.
        services.AddHostedService(sp => sp.GetRequiredService<TelemetryBroadcaster>());
        services.AddHostedService(sp => new LayoutNotifier(
            sp.GetRequiredService<LayoutStore>(),
            sp.GetRequiredService<Microsoft.AspNetCore.SignalR.IHubContext<ViewerHub>>(),
            watchFiles: startBackgroundServices,
            sp.GetService<ILogger<LayoutNotifier>>()));
        var lan = new LanAddresses(settings);
        services.AddSingleton(lan);
        services.AddSingleton(new FirewallTarget(Environment.ProcessPath, settings.HttpPort, lan.Enabled));
        services.AddSingleton(sp => new LanActivity(sp.GetService<TimeProvider>()));
        services.AddSingleton(sp => new SetupChecker(
            sp.GetRequiredService<GameMonitor>(),
            sp.GetRequiredService<ISetupEnvironment>(),
            sp.GetRequiredService<TelemetryStore>(),
            sp.GetRequiredService<TelemetryTarget>(),
            sp.GetRequiredService<GameLogScanner>(),
            sp.GetRequiredService<FirewallTarget>(),
            sp.GetService<TimeProvider>(),
            sp.GetRequiredService<LanActivity>()));
        services.AddSingleton(sp => new SetupFixer(
            sp.GetRequiredService<SetupChecker>(),
            sp.GetRequiredService<ISetupEnvironment>(),
            sp.GetRequiredService<GameMonitor>(),
            sp.GetService<ILogger<SetupFixer>>(),
            sp.GetRequiredService<FirewallTarget>()));

        services.AddSingleton(sp =>
        {
            var protos = sp.GetRequiredService<ActiveProtoSource>().Current;
            var game = sp.GetRequiredService<GameMonitor>();
            var store = new TelemetryStore(
                protos.SectionNames,
                sp.GetRequiredService<TelemetryTarget>().Address,
                protos.Name,
                settings.EventsBuffer,
                sp.GetService<TimeProvider>(),
                sp.GetService<ILogger<TelemetryStore>>(),
                RevisionedFields.Find(protos.Response),
                GameLogFollower.SectionNames);
            store.SetGame(GameStatus.From(game.Current));
            game.Changed += state => store.SetGame(GameStatus.From(state));
            return store;
        });

        services.AddSingleton(sp => new ProtoResolver(
            sp.GetRequiredService<ActiveProtoSource>(),
            sp.GetRequiredService<BundledProtoSource>(),
            sp.GetRequiredService<ProtoCache>(),
            sp.GetRequiredService<GameMonitor>(),
            sp.GetRequiredService<TelemetryStore>(),
            sp.GetRequiredService<TelemetryTarget>(),
            sp.GetService<ILogger<ProtoResolver>>(),
            // The startup settings: a change applies after a restart.
            modeFor: channel => ProtoSourceModes.For(settings.ProtoSources, channel)));

        services.AddSingleton(sp => new TelemetryClient(
            sp.GetRequiredService<TelemetryTarget>(),
            sp.GetRequiredService<ActiveProtoSource>(),
            sp.GetRequiredService<TelemetryStore>(),
            sp.GetRequiredService<ILogger<TelemetryClient>>()));

        services.AddSingleton<GameLogFollower>();

        if (startBackgroundServices)
        {
            // Order matters: the first game scan runs in GameMonitor.StartAsync, before the resolver
            // and the client read the active install and address.
            services.AddHostedService(sp => sp.GetRequiredService<GameMonitor>());
            services.AddHostedService(sp => sp.GetRequiredService<ProtoResolver>());
            services.AddHostedService(sp => sp.GetRequiredService<TelemetryClient>());
            services.AddHostedService(sp => sp.GetRequiredService<GameLogFollower>());
        }
        return services;
    }

    /// <summary>A game runs here, or the configured address is another PC's, whose game this PC can't see.</summary>
    private static bool MayHaveGame(GameMonitor game, TelemetryTarget target) => game.Current.Running is not null || !target.IsThisPc;

    /// <summary>Adds LAN access control and the HTTP rules, and maps every endpoint.</summary>
    public static WebApplication MapHorizonMFD(this WebApplication app)
    {
        app.UseHorizonMFDAccessControl();
        app.UseHorizonMFDHttpRules();
        app.MapHorizonMFDEndpoints();
        return app;
    }

    /// <summary>Builds the web host on <see cref="AppSettings.HttpHost"/>:<see cref="AppSettings.HttpPort"/> (every interface for <c>0.0.0.0</c>).</summary>
    public static WebApplication BuildWebApp(AppSettings settings, string[] args, Action<WebApplicationBuilder>? configure = null)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            Args = args,
            ContentRootPath = AppContext.BaseDirectory,
        });
        // The largest body is a layout or an image (1 MB); the endpoints check their own, smaller limits.
        builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = MaxRequestBytes);
        if (LanAddresses.IsAnyHost(settings.HttpHost))
        {
            // IPv6 "any" in dual mode (IPv4 "any" where IPv6 is missing): one socket serves 127.0.0.1,
            // ::1 (what "localhost" resolves to first) and the LAN. IPv4 clients then show up as
            // IPv4-mapped addresses, which LocalWriteGuard.IsLoopback handles.
            builder.WebHost.ConfigureKestrel(o => o.ListenAnyIP(settings.HttpPort));
        }
        else
        {
            builder.WebHost.UseUrls($"http://{settings.HttpHost}:{settings.HttpPort}");
        }
        builder.Services.AddHorizonMFDCore(settings);
        configure?.Invoke(builder);

        var app = builder.Build();
        app.MapHorizonMFD();
        return app;
    }
}
