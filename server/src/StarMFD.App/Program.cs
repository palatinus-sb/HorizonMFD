using System.Diagnostics;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Serilog;
using Serilog.Events;
using StarMFD.Core;
using StarMFD.Core.Backup;
using StarMFD.Core.Pairing;
using StarMFD.Core.Settings;
using StarMFD.Core.Setup;
using Velopack;

namespace StarMFD.App;

internal static class Program
{
    /// <summary>Per-session mutex: one running instance per signed-in user.</summary>
    private const string MutexName = @"Local\StarMFD";

    /// <summary>The mutex of a copy from before the rename (sc-data-tunnel).</summary>
    private const string LegacyMutexName = @"Local\sc-data-tunnel";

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
        // Started from the Run key (Start with Windows): no "StarMFD is running" notification.
        var startedWithWindows = args.Contains(IAutostart.StartedWithWindowsFlag);
        var webArgs = args.Where(a => a != "--headless" && a != IAutostart.StartedWithWindowsFlag).ToArray();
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
            const string message = "StarMFD is already running. Look for its icon in the system tray.";
            if (headless) Console.Error.WriteLine(message);
            else NativeMethods.ShowMessage(message);
            return 1;
        }

        // A copy from before the rename (sc-data-tunnel) would hold the same port and data folder.
        if (OperatingSystem.IsWindows() && Mutex.TryOpenExisting(LegacyMutexName, out var legacy))
        {
            legacy.Dispose();
            const string message = "sc-data-tunnel, the earlier version of StarMFD, is running. Exit it from its tray icon "
                + "(and uninstall it), then start StarMFD again: your layouts and settings come along.";
            if (headless) Console.Error.WriteLine(message);
            else NativeMethods.ShowMessage(message);
            return 1;
        }
        var migrated = AppPaths.MigrateLegacyFolders();
        RemoveLegacyAutostart();

        Log.Logger = CreateLogger(console: headless);
        Log.Information("[startup] StarMFD {Version} starting, {Ms} ms after launch",
            typeof(Program).Assembly.GetName().Version?.ToString(3), StartupClock.ElapsedMs);
        foreach (var line in migrated) Log.Information("[startup] {Migration}", line);
        try
        {
            var settings = SettingsLoader.Load(AppPaths.AppDataDir, onMigrated: m => Log.Information("[settings] {Change}", m));
            using var web = CoreServices.BuildWebApp(settings, webArgs, b =>
            {
                b.Services.AddSerilog();
                // The settings page restarts through the tray; headless runs can't restart themselves.
                if (headless || !OperatingSystem.IsWindows()) return;
                b.Services.AddSingleton<IAppControl, TrayAppControl>();
                b.Services.AddSingleton(sp => new Updater(
                    sp.GetRequiredService<SettingsStore>(), sp.GetRequiredService<BackupService>(), QuitTray));
                b.Services.AddSingleton<IAppUpdates>(sp => sp.GetRequiredService<Updater>());
            });

            if (headless || !OperatingSystem.IsWindows())
            {
                // The tray is Win32 only; Linux may get its own later.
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
            using (var tray = new TrayApp(web, settings, startedWithWindows))
            {
                QuitOnCtrlC();
                tray.Run();
                if (tray.RestartRequested) restartExe = tray.RestartExe;
            }
            // A restart is asked for by the user: it says so when it's back, wherever this copy came from.
            if (restartExe is not null) Restart(restartExe, args.Where(a => a != IAutostart.StartedWithWindowsFlag).ToArray(), mutex);
            return 0;
        }
        catch (Exception ex)
        {
            Log.Fatal(ex, "StarMFD failed");
            if (!headless) NativeMethods.ShowMessage($"StarMFD failed to start:\n\n{ex.Message}");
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
    /// "Restart StarMFD": the web host is stopped and the icon removed by now. Release the
    /// single-instance mutex and the log file first, so the new copy doesn't think one is running
    /// or write to a second log.
    /// </summary>
    /// <summary>For the updater, which only runs next to the tray.</summary>
    private static void QuitTray()
    {
        if (OperatingSystem.IsWindows()) TrayApp.RequestQuit();
    }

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
            NativeMethods.ShowMessage($"StarMFD could not restart itself:\n\n{ex.Message}\n\nStart it again from the Start menu.");
        }
    }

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

    /// <summary>
    /// A copy from before the rename starts with Windows under its old Run key value; StarMFD
    /// replaces it (its own entry follows the "Start with Windows" setting).
    /// </summary>
    private static void RemoveLegacyAutostart()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            new WindowsRunKeyAutostart("", AppPaths.LegacyAppName).SetEnabled(false);
        }
        catch (Exception)
        {
            // Best effort: left behind, it starts the old copy, which StarMFD then refuses to run beside.
        }
    }


    private static Serilog.ILogger CreateLogger(bool console)
    {
        var config = new LoggerConfiguration()
            .MinimumLevel.Information()
            .MinimumLevel.Override("Microsoft", LogEventLevel.Warning)
            .MinimumLevel.Override("Microsoft.Hosting.Lifetime", LogEventLevel.Information)
            .WriteTo.File(
                Path.Combine(AppPaths.LogDir, "StarMFD-.log"),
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
