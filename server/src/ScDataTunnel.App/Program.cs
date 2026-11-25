using Avalonia;
using Microsoft.AspNetCore.Builder;
using ScDataTunnel.Core;
using ScDataTunnel.Core.Settings;
using Serilog;
using Serilog.Events;
using Velopack;

namespace ScDataTunnel.App;

internal static class Program
{
    /// <summary>Per-session mutex: one running instance per signed-in user.</summary>
    private const string MutexName = @"Local\sc-data-tunnel";

    [STAThread]
    public static int Main(string[] args)
    {
        // Must run first: handles Velopack's install/update/uninstall hooks (and exits for them),
        // and applies an update downloaded in an earlier run.
        var velopack = VelopackApp.Build();
        if (OperatingSystem.IsWindows()) velopack = velopack.OnBeforeUninstallFastCallback(_ => RemoveAutostart());
        velopack.Run();

        var headless = args.Contains("--headless");
        var webArgs = args.Where(a => a != "--headless").ToArray();
        if (headless) NativeMethods.AttachParentConsole();
#if DEBUG
        // Dev runs (dotnet run) of the tray app: without a console, Ctrl+C in the terminal never
        // reaches this GUI process and dotnet run waits forever. Attach, so logs show there and
        // Ctrl+C quits (see QuitOnCtrlC). Release builds stay detached, so an installed copy
        // started from a terminal isn't tied to it.
        else NativeMethods.AttachParentConsole();
#endif

        using var mutex = new Mutex(initiallyOwned: true, MutexName, out var createdNew);
        if (!createdNew)
        {
            const string message = "sc-data-tunnel is already running. Look for its icon in the system tray.";
            if (headless) Console.Error.WriteLine(message);
            else NativeMethods.ShowMessage(message);
            return 1;
        }

        Log.Logger = CreateLogger(console: headless);
        try
        {
            var settings = SettingsLoader.Load(AppPaths.AppDataDir);
            using var web = CoreServices.BuildWebApp(settings, webArgs, b => b.Services.AddSerilog());

            if (headless)
            {
                web.Run();
                return 0;
            }

            try
            {
                web.StartAsync().GetAwaiter().GetResult();
            }
            catch (IOException ex)
            {
                Log.Fatal(ex, "Could not listen on {Host}:{Port}", settings.HttpHost, settings.HttpPort);
                NativeMethods.ShowMessage(
                    $"Could not listen on {settings.HttpHost}:{settings.HttpPort}.\n\n{ex.Message}\n\n" +
                    $"Change httpPort in {Path.Combine(AppPaths.AppDataDir, SettingsLoader.FileName)}.");
                return 1;
            }
            Log.Information("[http] listening on http://{Host}:{Port} (debug page: /debug/)", settings.HttpHost, settings.HttpPort);

            App.Web = web;
            App.Settings = settings;
            QuitOnCtrlC();
            BuildAvaloniaApp().StartWithClassicDesktopLifetime(webArgs, Avalonia.Controls.ShutdownMode.OnExplicitShutdown);
            return 0;
        }
        catch (Exception ex)
        {
            Log.Fatal(ex, "sc-data-tunnel failed");
            if (!headless) NativeMethods.ShowMessage($"sc-data-tunnel failed to start:\n\n{ex.Message}");
            return 1;
        }
        finally
        {
            Log.CloseAndFlush();
        }
    }

    /// <summary>
    /// Ctrl+C (only delivered when attached to a terminal) quits like the tray's Quit: the web host
    /// stops cleanly and the tray icon is removed. Before the tray is up, the default handling ends
    /// the process.
    /// </summary>
    private static void QuitOnCtrlC() =>
        Console.CancelKeyPress += (_, e) =>
        {
            if (!App.CanQuit) return;
            e.Cancel = true;
            Log.Information("Ctrl+C received, shutting down");
            Avalonia.Threading.Dispatcher.UIThread.Post(App.RequestQuit);
        };

    /// <summary>An uninstalled app must not stay in the Run key.</summary>
    private static void RemoveAutostart()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            new WindowsRunKeyAutostart(Environment.ProcessPath ?? "").SetEnabled(false);
        }
        catch (Exception)
        {
            // Best effort: uninstalling must not fail over this.
        }
    }

    /// <summary>Also used by the Avalonia designer.</summary>
    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>().UsePlatformDetect().LogToTrace();

    private static Serilog.ILogger CreateLogger(bool console)
    {
        var config = new LoggerConfiguration()
            .MinimumLevel.Information()
            .MinimumLevel.Override("Microsoft", LogEventLevel.Warning)
            .MinimumLevel.Override("Microsoft.Hosting.Lifetime", LogEventLevel.Information)
            .WriteTo.File(
                Path.Combine(AppPaths.LogDir, "sc-data-tunnel-.log"),
                rollingInterval: RollingInterval.Day,
                retainedFileCountLimit: 14,
                outputTemplate: "{Timestamp:yyyy-MM-dd HH:mm:ss.fff zzz} [{Level:u3}] {Message:lj}{NewLine}{Exception}");
#if DEBUG
        console = true;
#endif
        if (console) config = config.WriteTo.Console();
        return config.CreateLogger();
    }
}
