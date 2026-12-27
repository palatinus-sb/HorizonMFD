using System.Diagnostics;
using System.Runtime.Versioning;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Serilog;
using HorizonMFD.App.Tray;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Settings;
using HorizonMFD.Core.Setup;
using HorizonMFD.Core.Store;

namespace HorizonMFD.App;

/// <summary>The tray app: no window, just the status icon and its menu, on <see cref="Win32Tray"/>.</summary>
[SupportedOSPlatform("windows")]
internal sealed class TrayApp : IDisposable
{
    private static readonly TimeSpan LaunchPageDelay = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan SetupHintInterval = TimeSpan.FromSeconds(10);

    /// <summary>Set while the tray runs; read from the Ctrl+C handler's thread.</summary>
    private static volatile TrayApp? s_running;

    private readonly WebApplication _web;
    private readonly AppSettings _settings;
    private readonly TelemetryStore _store;
    private readonly SetupChecker _setup;
    private readonly Updater _updater;
    private readonly IAutostart _autostart;
    private readonly string? _ownExe;
    private readonly Win32Tray _tray;
    private readonly bool _startedWithWindows;
    private TrayState? _shownState;
    private string? _setupHint;
    private DateTimeOffset _setupHintAt;
    private bool _quitting;

    /// <param name="startedWithWindows">Started by the Run key: no "HorizonMFD is running" notification.</param>
    public TrayApp(WebApplication web, AppSettings settings, bool startedWithWindows = false)
    {
        _web = web;
        _settings = settings;
        _startedWithWindows = startedWithWindows;
        _store = web.Services.GetRequiredService<TelemetryStore>();
        _setup = web.Services.GetRequiredService<SetupChecker>();
        _updater = web.Services.GetRequiredService<Updater>();
        _ownExe = OwnExe();
        _autostart = _ownExe is not null ? new WindowsRunKeyAutostart(_ownExe) : new NoAutostart();
        if (_autostart.IsSupported)
        {
            try
            {
                _autostart.Refresh();
            }
            catch (Exception ex)
            {
                Log.Warning(ex, "Could not refresh the autostart entry");
            }
        }
        _tray = new Win32Tray { MenuProvider = BuildMenu };
        _tray.Activated += OpenUi;
        _tray.NotificationClicked += OpenUi;
    }

    /// <summary>Set by "Restart HorizonMFD": <see cref="Program"/> starts the app again once this one has stopped.</summary>
    public bool RestartRequested { get; private set; }

    /// <summary>Our own exe, to restart; null when started through dotnet.exe.</summary>
    public string? RestartExe => _ownExe;

    /// <summary>True while <see cref="RequestQuit"/> can shut the app down cleanly.</summary>
    internal static bool CanQuit => s_running is not null;

    /// <summary>Quits like the menu's Exit. Safe to call from any thread.</summary>
    internal static void RequestQuit() => s_running?._tray.Post(() => s_running?.Quit());

    /// <summary>Shows the icon and runs until Exit (or Ctrl+C, or Restart).</summary>
    public void Run()
    {
        UpdateTray();
        Log.Information("[startup] tray icon shown, {Ms} ms after launch", StartupClock.ElapsedMs);
        NotifyStarted();
        _tray.StartTimer(TimeSpan.FromSeconds(1), UpdateTray);
        _tray.RunOnce(LaunchPageDelay, OpenLaunchPage);
        s_running = this;
        try
        {
            _tray.Run();
        }
        finally
        {
            s_running = null;
        }
    }

    /// <summary>
    /// "HorizonMFD is running": a launch shows it worked, though the app has no window. Not when it
    /// started with Windows, nor when turned off in the settings (notifyOnStart).
    /// </summary>
    private void NotifyStarted()
    {
        if (_startedWithWindows || !_settings.NotifyOnStart) return;
        if (!_tray.ShowNotification("HorizonMFD is running", "Click the tray icon to open it, or right-click it for more."))
        {
            Log.Information("[startup] the started notification wasn't shown (no tray icon yet)");
        }
    }

    private IReadOnlyList<TrayMenuItem> BuildMenu()
    {
        var status = _store.Status;
        var state = TrayStatus.From(status, DateTimeOffset.UtcNow);
        var menuState = new TrayMenuState(
            _updater.CurrentVersion,
            TrayStatus.StatusLine(state, status),
            _autostart.IsSupported ? _autostart.IsEnabled : null,
            _updater.IsEnabled ? _updater.Status : null,
            _updater.State.Ready,
            CanRestart: _ownExe is not null);
        return TrayMenu.Build(menuState, new TrayMenuActions(
            Open: OpenUi,
            OpenEditor: () => OpenShell(BaseUrl() + LayoutEndpoints.EditPage),
            PairDevice: () => OpenShell(BaseUrl() + PairingEndpoints.DevicesPage),
            OpenSettings: () => OpenShell(BaseUrl() + SettingsEndpoints.SettingsPage),
            OpenLogs: () =>
            {
                Directory.CreateDirectory(AppPaths.LogDir);
                OpenShell(AppPaths.LogDir);
            },
            ToggleAutostart: ToggleAutostart,
            CheckForUpdates: () => _ = _updater.CheckNowAsync(),
            ApplyUpdate: InstallUpdate,
            Restart: () => Restart("the tray menu"),
            Exit: Quit));
    }

    private void InstallUpdate()
    {
        if (_quitting) return;
        if (_updater.StartInstall() is { } error) _tray.ShowNotification("HorizonMFD wasn't updated", error);
        else Quit();
    }

    private void Restart(string from)
    {
        if (_ownExe is null || _quitting) return;
        RestartRequested = true;
        Log.Information("Restarting from {From}", from);
        Quit();
    }

    /// <summary>Whether <see cref="RequestRestart"/> works: the tray runs, as our own exe.</summary>
    internal static bool CanRestartNow => s_running is { _ownExe: not null };

    /// <summary>Restarts like the menu's *Restart HorizonMFD* (the settings page). Safe to call from any thread.</summary>
    internal static void RequestRestart() => s_running?._tray.Post(() => s_running?.Restart("the settings page"));

    /// <summary>The setup page while a setup check fails, otherwise the home page.</summary>
    private void OpenUi()
    {
        SetupReport? report = null;
        try
        {
            report = _setup.Check();
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Setup checks failed");
        }
        OpenShell(BaseUrl() + TrayStatus.OpenTarget(report));
    }

    private void ToggleAutostart()
    {
        try
        {
            _autostart.SetEnabled(!_autostart.IsEnabled);
            Log.Information("Start with Windows {State}", _autostart.IsEnabled ? "enabled" : "disabled");
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Could not change the autostart entry");
        }
    }

    private void UpdateTray()
    {
        var status = _store.Status;
        // While not connected, a failing setup check decides between amber (all set, waiting) and red.
        var setupProblem = status.Connected ? null : SetupHint();
        var state = TrayStatus.From(status, DateTimeOffset.UtcNow, setupProblem);
        if (state != _shownState)
        {
            _tray.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", $"tray-{state.ToString().ToLowerInvariant()}.ico"));
            _shownState = state;
        }
        _tray.SetTooltip(TrayStatus.Tooltip(state, status, setupProblem));
    }

    /// <summary>
    /// The first failing setup check, for the tray color and the red tooltip. The checks read files and
    /// the registry, so they run at most every <see cref="SetupHintInterval"/>, not on every tray tick.
    /// </summary>
    private string? SetupHint()
    {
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
    /// Opens the setup page until setup is done, or the home page on a first launch without problems
    /// (<see cref="TrayStatus.LaunchPage"/>). The first game scan is done before the tray starts. When
    /// the checks can't run, nothing is remembered: the next launch tries again.
    /// </summary>
    private void OpenLaunchPage()
    {
        if (_quitting) return;
        var appState = AppState.Load(AppPaths.AppDataDir);
        if (appState.SetupDone) return;
        SetupReport report;
        try
        {
            report = _setup.Check();
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Setup checks failed");
            return;
        }
        var (page, next) = TrayStatus.LaunchPage(report, appState, _startedWithWindows);
        if (page is not null)
        {
            Log.Information("[startup] opening {Page} (first setup problem: {Problem})", page, report.FirstProblem ?? "none");
            OpenShell(BaseUrl() + page);
        }
        if (next != appState && !next.TrySave(AppPaths.AppDataDir)) Log.Warning("Could not save {File}", AppState.FileName);
    }

    /// <summary>Removes the icon, stops the web host (3 s at most) and ends the message loop.</summary>
    private void Quit()
    {
        if (_quitting) return;
        _quitting = true;
        _tray.Exit();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        try
        {
            // No synchronization context on this thread, so blocking here can't deadlock.
            _web.StopAsync(cts.Token).GetAwaiter().GetResult();
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Web host did not stop cleanly");
        }
        Log.Information("Shut down");
    }

    private string BaseUrl() => $"http://{BrowserHost(_settings.HttpHost)}:{_settings.HttpPort}";

    /// <summary>
    /// Our exe, when running as it: started as <c>dotnet HorizonMFD.dll</c>, the process path is
    /// dotnet.exe, which would make a broken Run entry and a wrong restart.
    /// </summary>
    private static string? OwnExe() =>
        Environment.ProcessPath is { } exe
            && string.Equals(Path.GetFileNameWithoutExtension(exe), typeof(TrayApp).Assembly.GetName().Name, StringComparison.OrdinalIgnoreCase)
            ? exe
            : null;

    /// <summary>A browser can't open 0.0.0.0 / [::]; use loopback for those.</summary>
    private static string BrowserHost(string host) => host switch
    {
        "0.0.0.0" or "*" or "+" => "127.0.0.1",
        "::" or "[::]" => "[::1]",
        _ => host,
    };

    internal static void OpenShell(string target)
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

    // The updater belongs to the web host's services.
    public void Dispose() => _tray.Dispose();
}
