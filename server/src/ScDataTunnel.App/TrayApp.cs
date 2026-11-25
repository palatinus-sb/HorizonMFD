using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Platform;
using Avalonia.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Setup;
using ScDataTunnel.Core.Store;
using Serilog;

namespace ScDataTunnel.App;

/// <summary>Tray-only Avalonia app: no main window, just the status icon and its menu.</summary>
public sealed class App : Application
{
    /// <summary>The running web host, started by <see cref="Program"/> before Avalonia.</summary>
    internal static WebApplication? Web { get; set; }

    internal static AppSettings? Settings { get; set; }

    private TrayIcon? _tray;
    private TrayState? _shownState;
    private DispatcherTimer? _timer;
    private TelemetryStore? _store;
    private SetupChecker? _setup;
    private string? _setupHint;
    private DateTimeOffset _setupHintAt;
    private Updater? _updater;
    private bool _quitting;
    private IClassicDesktopStyleApplicationLifetime? _desktop;

    /// <summary>Set once the tray is up; read from the Ctrl+C handler's thread.</summary>
    private static volatile App? s_running;

    /// <summary>True once <see cref="RequestQuit"/> can shut the app down cleanly.</summary>
    internal static bool CanQuit => s_running is not null;

    /// <summary>Quits like the tray's Quit item. Call on the UI thread.</summary>
    internal static void RequestQuit()
    {
        if (s_running is { _desktop: { } desktop } app) _ = app.QuitAsync(desktop);
    }

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop && Web is not null && Settings is not null)
        {
            _desktop = desktop;
            _store = Web.Services.GetRequiredService<TelemetryStore>();
            _setup = Web.Services.GetRequiredService<SetupChecker>();
            _updater = new Updater(Settings.CheckForUpdates);
            _tray = CreateTrayIcon(desktop, Settings);
            TrayIcon.SetIcons(this, [_tray]);

            UpdateTray();
            _timer = new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (_, _) => UpdateTray());
            _timer.Start();
            DispatcherTimer.RunOnce(() => OfferSetupOnFirstRun(Settings), FirstRunDelay);
            s_running = this;
        }
        base.OnFrameworkInitializationCompleted();
    }

    private TrayIcon CreateTrayIcon(IClassicDesktopStyleApplicationLifetime desktop, AppSettings settings)
    {
        var debugUrl = BaseUrl(settings) + "/debug/";

        var openDebug = new NativeMenuItem("Open debug page");
        openDebug.Click += (_, _) => OpenShell(debugUrl);

        var openSetup = new NativeMenuItem("Setup / diagnostics");
        openSetup.Click += (_, _) => OpenShell(SetupUrl(settings));

        var openLogs = new NativeMenuItem("Open log folder");
        openLogs.Click += (_, _) =>
        {
            Directory.CreateDirectory(AppPaths.LogDir);
            OpenShell(AppPaths.LogDir);
        };

        var quit = new NativeMenuItem("Quit");
        quit.Click += async (_, _) => await QuitAsync(desktop);

        var version = new NativeMenuItem($"sc-data-tunnel {_updater?.CurrentVersion}") { IsEnabled = false };
        var menu = new NativeMenu { Items = { version, new NativeMenuItemSeparator(), openDebug, openSetup, openLogs, new NativeMenuItemSeparator() } };

        var autostart = CreateAutostart();
        if (autostart.IsSupported)
        {
            try
            {
                autostart.Refresh();
            }
            catch (Exception ex)
            {
                Log.Warning(ex, "Could not refresh the autostart entry");
            }
            var startWithOs = new NativeMenuItem("Start with Windows")
            {
                ToggleType = MenuItemToggleType.CheckBox,
                IsChecked = autostart.IsEnabled,
            };
            startWithOs.Click += (_, _) =>
            {
                try
                {
                    autostart.SetEnabled(!autostart.IsEnabled);
                    Log.Information("Start with Windows {State}", autostart.IsEnabled ? "enabled" : "disabled");
                }
                catch (Exception ex)
                {
                    Log.Warning(ex, "Could not change the autostart entry");
                }
                startWithOs.IsChecked = autostart.IsEnabled;
            };
            menu.Items.Add(startWithOs);
            menu.Items.Add(new NativeMenuItemSeparator());
        }
        if (_updater is { IsEnabled: true } updater) AddUpdateItems(menu, updater, desktop);
        menu.Items.Add(quit);

        var tray = new TrayIcon { Menu = menu };
        tray.Clicked += (_, _) => OpenShell(debugUrl);
        return tray;
    }

    /// <summary>"Check for updates" (its text shows the last result) and, once one is downloaded, "Restart to update".</summary>
    private void AddUpdateItems(NativeMenu menu, Updater updater, IClassicDesktopStyleApplicationLifetime desktop)
    {
        var check = new NativeMenuItem(updater.Status);
        check.Click += async (_, _) => await updater.CheckNowAsync();

        var restart = new NativeMenuItem("Restart to update") { IsVisible = false };
        restart.Click += async (_, _) =>
        {
            if (updater.ApplyOnExit()) await QuitAsync(desktop);
        };

        updater.Changed += () => Dispatcher.UIThread.Post(() =>
        {
            check.Header = updater.Status;
            var pending = updater.PendingVersion;
            restart.IsVisible = pending is not null;
            restart.Header = $"Restart to update to {pending}";
        });

        menu.Items.Add(check);
        menu.Items.Add(restart);
        menu.Items.Add(new NativeMenuItemSeparator());
    }

    private void UpdateTray()
    {
        if (_tray is null || _store is null) return;
        var status = _store.Status;
        var state = TrayStatus.From(status, DateTimeOffset.UtcNow);
        if (state != _shownState)
        {
            using var stream = AssetLoader.Open(new Uri($"avares://sc-data-tunnel/Assets/tray-{state.ToString().ToLowerInvariant()}.ico"));
            _tray.Icon = new WindowIcon(stream);
            _shownState = state;
        }
        _tray.ToolTipText = TrayStatus.Tooltip(state, status, state == TrayState.Red ? SetupHint() : null);
    }

    /// <summary>
    /// The first setup problem, for the red tooltip. The checks read files and the registry, so they
    /// run at most every <see cref="SetupHintInterval"/>, not on every tray tick.
    /// </summary>
    private string? SetupHint()
    {
        if (_setup is null) return null;
        var now = DateTimeOffset.UtcNow;
        if (now - _setupHintAt < SetupHintInterval) return _setupHint;
        _setupHintAt = now;
        try
        {
            _setupHint = _setup.Check().Problem is { Status: CheckStatus.Failed } problem ? problem.Title : null;
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Setup checks failed");
            _setupHint = null;
        }
        return _setupHint;
    }

    /// <summary>
    /// First run only (docs/PLAN.md 2.9): open the setup page if a check fails. Waits a moment so the
    /// first game scan and connection attempt are done. Remembered either way, so it never nags.
    /// </summary>
    private void OfferSetupOnFirstRun(AppSettings settings)
    {
        if (_setup is null || _quitting) return;
        var appState = AppState.Load(AppPaths.AppDataDir);
        if (appState.SetupShown) return;
        try
        {
            var report = _setup.Check();
            if (report.Supported && report.Checks.Any(c => c.Status == CheckStatus.Failed))
            {
                Log.Information("First run: opening the setup page ({Problem})", report.FirstProblem);
                OpenShell(SetupUrl(settings));
            }
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Setup checks failed");
        }
        appState = appState with { SetupShown = true };
        if (!appState.TrySave(AppPaths.AppDataDir)) Log.Warning("Could not save {File}", AppState.FileName);
    }

    private static readonly TimeSpan FirstRunDelay = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan SetupHintInterval = TimeSpan.FromSeconds(10);

    private static string BaseUrl(AppSettings settings) => $"http://{BrowserHost(settings.HttpHost)}:{settings.HttpPort}";

    private static string SetupUrl(AppSettings settings) => BaseUrl(settings) + Core.Http.Endpoints.SetupPage;

    private async Task QuitAsync(IClassicDesktopStyleApplicationLifetime desktop)
    {
        if (_quitting) return;
        _quitting = true;
        _timer?.Stop();
        _updater?.Dispose();
        if (_tray is not null) _tray.IsVisible = false;

        if (Web is not null)
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            try
            {
                await Web.StopAsync(cts.Token);
            }
            catch (Exception ex)
            {
                Log.Warning(ex, "Web host did not stop cleanly");
            }
        }
        Log.Information("Shut down");
        desktop.Shutdown();
    }

    /// <summary>
    /// Only when running as our own exe: started as <c>dotnet sc-data-tunnel.dll</c>, the process
    /// path is dotnet.exe, which would make a broken Run entry.
    /// </summary>
    private static IAutostart CreateAutostart() =>
        OperatingSystem.IsWindows() && Environment.ProcessPath is { } exe
            && string.Equals(Path.GetFileNameWithoutExtension(exe), typeof(App).Assembly.GetName().Name, StringComparison.OrdinalIgnoreCase)
            ? new WindowsRunKeyAutostart(exe)
            : new NoAutostart();

    /// <summary>A browser can't open 0.0.0.0 / [::]; use loopback for those.</summary>
    private static string BrowserHost(string host) => host switch
    {
        "0.0.0.0" or "*" or "+" => "127.0.0.1",
        "::" or "[::]" => "[::1]",
        _ => host,
    };

    private static void OpenShell(string target)
    {
        try
        {
            Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Could not open {Target}", target);
        }
    }
}
