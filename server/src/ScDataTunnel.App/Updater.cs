using Serilog;
using Velopack;
using Velopack.Sources;

namespace ScDataTunnel.App;

/// <summary>
/// Checks GitHub Releases for a new version (docs/PLAN.md 2.1.2), downloads it in the background
/// and applies it on restart. Inactive in dev runs, which Velopack didn't install.
/// </summary>
internal sealed class Updater : IDisposable
{
    public const string RepoUrl = "https://github.com/palatinus-sb/sc-data-tunnel";

    private static readonly TimeSpan FirstCheckDelay = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan CheckInterval = TimeSpan.FromHours(6);

    private readonly UpdateManager? _manager;
    private readonly SemaphoreSlim _checking = new(1, 1);
    private readonly CancellationTokenSource _stop = new();
    private UpdateInfo? _downloaded;
    private string _status = "Check for updates";

    public Updater(bool checkAutomatically)
    {
        try
        {
            var manager = new UpdateManager(new GithubSource(RepoUrl, accessToken: null, prerelease: false));
            // A pre-release install (1.0.0-beta.4) also takes GitHub pre-releases, so testers move
            // from beta to beta; a stable install only sees stable releases.
            if (manager.IsInstalled && manager.CurrentVersion?.IsPrerelease == true)
                manager = new UpdateManager(new GithubSource(RepoUrl, accessToken: null, prerelease: true));
            _manager = manager.IsInstalled ? manager : null;
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "[update] Velopack is not available");
        }

        if (_manager is null)
        {
            Log.Information("[update] not an installed copy; updates are off");
            return;
        }
        Log.Information("[update] installed version {Version}; pre-release updates {PreRelease}",
            _manager.CurrentVersion, _manager.CurrentVersion?.IsPrerelease == true ? "on" : "off");
        if (checkAutomatically) _ = RunScheduleAsync(_stop.Token);
    }

    /// <summary>False in dev runs: the tray hides the update items.</summary>
    public bool IsEnabled => _manager is not null;

    /// <summary>The installed version, or the assembly version in dev runs.</summary>
    public string CurrentVersion =>
        _manager?.CurrentVersion?.ToString()
        ?? typeof(Updater).Assembly.GetName().Version?.ToString(3)
        ?? "dev";

    /// <summary>A downloaded version waiting for a restart, if any.</summary>
    public string? PendingVersion => Volatile.Read(ref _downloaded)?.TargetFullRelease.Version.ToString();

    /// <summary>Text for the tray's check item, e.g. "Up to date (checked 14:02)".</summary>
    public string Status => Volatile.Read(ref _status);

    /// <summary>Raised on a background thread when <see cref="Status"/> or <see cref="PendingVersion"/> change.</summary>
    public event Action? Changed;

    public async Task CheckNowAsync()
    {
        if (_manager is null || !await _checking.WaitAsync(0)) return;
        try
        {
            SetStatus("Checking for updates…");
            var info = await _manager.CheckForUpdatesAsync();
            if (info is null)
            {
                SetStatus($"Up to date (checked {DateTime.Now:HH:mm})");
                return;
            }
            var version = info.TargetFullRelease.Version;
            if (PendingVersion == version.ToString()) return;

            SetStatus($"Downloading {version}…");
            Log.Information("[update] downloading {Version}", version);
            await _manager.DownloadUpdatesAsync(info, cancelToken: _stop.Token);
            Volatile.Write(ref _downloaded, info);
            Log.Information("[update] {Version} downloaded; applies on restart", version);
            SetStatus("Check for updates");
        }
        catch (OperationCanceledException) when (_stop.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "[update] update check failed");
            SetStatus("Update check failed (see log)");
        }
        finally
        {
            _checking.Release();
        }
    }

    /// <summary>
    /// Starts Velopack's updater, which waits for this process to exit, swaps the files and starts
    /// the new version. The caller then quits the app.
    /// </summary>
    public bool ApplyOnExit()
    {
        if (_manager is null || Volatile.Read(ref _downloaded) is not { } info) return false;
        try
        {
            _manager.WaitExitThenApplyUpdates(info.TargetFullRelease, silent: false, restart: true);
            Log.Information("[update] restarting to apply {Version}", info.TargetFullRelease.Version);
            return true;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "[update] could not start the updater");
            return false;
        }
    }

    private async Task RunScheduleAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(FirstCheckDelay, ct);
            while (!ct.IsCancellationRequested)
            {
                await CheckNowAsync();
                await Task.Delay(CheckInterval, ct);
            }
        }
        catch (OperationCanceledException)
        {
        }
    }

    private void SetStatus(string status)
    {
        Volatile.Write(ref _status, status);
        try
        {
            Changed?.Invoke();
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "[update] listener failed");
        }
    }

    public void Dispose()
    {
        _stop.Cancel();
        _stop.Dispose();
    }
}
