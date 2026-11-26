using System.Diagnostics;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ScDataTunnel.Core;
using ScDataTunnel.Core.Pairing;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Setup;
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
        if (OperatingSystem.IsWindows())
        {
            velopack = velopack.OnBeforeUninstallFastCallback(_ =>
            {
                RemoveAutostart();
                AskWhatElseToRemove();
            });
        }
        velopack.Run();
#if DEBUG
        // Shows the uninstall question without uninstalling (nothing is removed), to check its layout.
        if (OperatingSystem.IsWindows() && args.Contains("--preview-uninstall-dialog"))
        {
            var choice = UninstallDialog.Ask(new UninstallFindings(true, true, true, 3), AppPaths.BackupDir);
            NativeMethods.ShowMessage($"Would remove: {choice?.ToString() ?? "nothing"}");
            return 0;
        }
#endif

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
        Log.Information("[startup] sc-data-tunnel {Version} starting, {Ms} ms after launch",
            typeof(Program).Assembly.GetName().Version?.ToString(3), StartupClock.ElapsedMs);
        try
        {
            var settings = SettingsLoader.Load(AppPaths.AppDataDir, onMigrated: m => Log.Information("[settings] {Change}", m));
            using var web = CoreServices.BuildWebApp(settings, webArgs, b =>
            {
                b.Services.AddSerilog();
                // The settings page restarts through the tray; headless runs can't restart themselves.
                if (!headless && OperatingSystem.IsWindows()) b.Services.AddSingleton<IAppControl, TrayAppControl>();
            });

            if (headless || !OperatingSystem.IsWindows())
            {
                // The tray is Win32 only; Linux gets its own in phase 9 (docs/PLAN.md 2.8).
                if (!headless) Log.Information("No tray icon on this platform yet: running headless");
                web.Start();
                LogAddresses(web, settings);
                web.WaitForShutdown();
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
            LogAddresses(web, settings);

            string? restartExe = null;
            using (var tray = new TrayApp(web, settings))
            {
                QuitOnCtrlC();
                tray.Run();
                if (tray.RestartRequested) restartExe = tray.RestartExe;
            }
            if (restartExe is not null) Restart(restartExe, args, mutex);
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

    /// <summary>Where the app can be opened: on this PC, and the addresses LAN devices pair on.</summary>
    private static void LogAddresses(WebApplication web, AppSettings settings)
    {
        Log.Information("[startup] web server up, {Ms} ms after launch", StartupClock.ElapsedMs);
        var lan = web.Services.GetRequiredService<LanAddresses>();
        var local = LanAddresses.IsAnyHost(settings.HttpHost) ? "127.0.0.1" : settings.HttpHost;
        Log.Information("[http] listening on http://{Host}:{Port} (debug page: /debug/)", local, settings.HttpPort);
        foreach (var url in lan.Urls()) Log.Information("[http] and on the LAN at {Url} (devices pair at /pair)", url);
        if (!lan.Enabled) Log.Information("[http] LAN access is off (httpHost {Host})", settings.HttpHost);
    }

    /// <summary>
    /// Ctrl+C (only delivered when attached to a terminal) quits like the tray's Quit: the web host
    /// stops cleanly and the tray icon is removed. Before the tray is up, the default handling ends
    /// the process.
    /// </summary>
    private static void QuitOnCtrlC() =>
        Console.CancelKeyPress += (_, e) =>
        {
            if (!OperatingSystem.IsWindows() || !TrayApp.CanQuit) return;
            e.Cancel = true;
            Log.Information("Ctrl+C received, shutting down");
            TrayApp.RequestQuit();
        };

    /// <summary>
    /// "Restart sc-data-tunnel": the web host is stopped and the icon removed by now. Release the
    /// single-instance mutex and the log file first, so the new copy doesn't think one is running
    /// or write to a second log.
    /// </summary>
    private static void Restart(string exe, string[] args, Mutex mutex)
    {
        // Closing the handle matters, not only releasing it: the new copy checks whether the named
        // mutex exists at all.
        mutex.ReleaseMutex();
        mutex.Dispose();
        Log.Information("Starting {Exe} again", exe);
        Log.CloseAndFlush();
        var start = new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)! };
        foreach (var arg in args) start.ArgumentList.Add(arg);
        try
        {
            using var _ = Process.Start(start);
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            NativeMethods.ShowMessage($"sc-data-tunnel could not restart itself:\n\n{ex.Message}\n\nStart it again from the Start menu.");
        }
    }

    /// <summary>An uninstalled app must not stay in the Run key.</summary>
    /// <summary>
    /// Uninstalling: asks whether to remove the firewall rule, the game setup changes and the app
    /// data too (UninstallDialog), then does. Never fails the uninstall.
    /// </summary>
    private static void AskWhatElseToRemove()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            var cleanup = UninstallCleanup.ForThisPc(Environment.ProcessPath ?? "");
            if (UninstallDialog.Ask(cleanup.Detect(), AppPaths.BackupDir) is { } choice)
            {
                cleanup.Remove(choice.FirewallRule, choice.GameSetup, choice.AppData);
            }
        }
        catch (Exception)
        {
            // Whatever wasn't removed stays; the uninstall goes on.
        }
    }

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
