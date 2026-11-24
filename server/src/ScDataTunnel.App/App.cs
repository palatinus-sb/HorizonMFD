using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Platform;
using Avalonia.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Settings;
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
    private bool _quitting;

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop && Web is not null && Settings is not null)
        {
            _store = Web.Services.GetRequiredService<TelemetryStore>();
            _tray = CreateTrayIcon(desktop, Settings);
            TrayIcon.SetIcons(this, [_tray]);

            UpdateTray();
            _timer = new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (_, _) => UpdateTray());
            _timer.Start();
        }
        base.OnFrameworkInitializationCompleted();
    }

    private TrayIcon CreateTrayIcon(IClassicDesktopStyleApplicationLifetime desktop, AppSettings settings)
    {
        var debugUrl = $"http://{BrowserHost(settings.HttpHost)}:{settings.HttpPort}/debug/";

        var openDebug = new NativeMenuItem("Open debug page");
        openDebug.Click += (_, _) => OpenShell(debugUrl);

        var openLogs = new NativeMenuItem("Open log folder");
        openLogs.Click += (_, _) =>
        {
            Directory.CreateDirectory(AppPaths.LogDir);
            OpenShell(AppPaths.LogDir);
        };

        var quit = new NativeMenuItem("Quit");
        quit.Click += async (_, _) => await QuitAsync(desktop);

        var menu = new NativeMenu { Items = { openDebug, openLogs, new NativeMenuItemSeparator() } };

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
        menu.Items.Add(quit);

        var tray = new TrayIcon { Menu = menu };
        tray.Clicked += (_, _) => OpenShell(debugUrl);
        return tray;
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
        _tray.ToolTipText = TrayStatus.Tooltip(state, status);
    }

    private async Task QuitAsync(IClassicDesktopStyleApplicationLifetime desktop)
    {
        if (_quitting) return;
        _quitting = true;
        _timer?.Stop();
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
        Log.Information("Shut down from the tray menu");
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
