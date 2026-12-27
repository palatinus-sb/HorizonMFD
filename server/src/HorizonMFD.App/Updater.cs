using Serilog;
using HorizonMFD.Core;
using HorizonMFD.Core.Backup;
using HorizonMFD.Core.Settings;
using Velopack;
using Velopack.Locators;
using Velopack.Sources;

namespace HorizonMFD.App;

/// <summary>
/// Checks GitHub Releases for the version the user chose (<see cref="AppSettings.UpdateChannel"/>),
/// downloads it in the background and applies it on restart. Inactive in dev runs, which Velopack
/// didn't install.
/// </summary>
internal sealed class Updater : IAppUpdates, IDisposable
{
    public const string RepoUrl = "https://github.com/palatinus-sb/HorizonMFD";

    private static readonly TimeSpan FirstCheckDelay = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan CheckInterval = TimeSpan.FromHours(6);

    private readonly SettingsStore _settings;
    private readonly BackupService _backups;
    private readonly string _repoUrl;
    private readonly IFileDownloader? _downloader;
    private readonly Action _quit;

    /// <summary>Null when this copy isn't installed.</summary>
    private readonly IVelopackLocator? _locator;
    private readonly SemanticVersion? _installed;

    /// <summary>Held while checking, downloading, dropping a download or installing.</summary>
    private readonly SemaphoreSlim _busy = new(1, 1);
    private readonly CancellationTokenSource _stop = new();
    private readonly Lock _gate = new();

    // Guarded by _gate.
    private UpdateState _state;
    private CancellationTokenSource? _check;
    private string _channel = UpdateChannels.Release;
    private bool _automatic;
    private bool _disposed;

    /// <summary>The downloaded version. Written while holding <see cref="_busy"/>.</summary>
    private UpdateInfo? _downloaded;

    /// <param name="quit">Quits the app, for <see cref="QuitToInstall"/>.</param>
    /// <param name="locator">Where this copy is installed; found by Velopack at startup when left out.</param>
    public Updater(
        SettingsStore settings,
        BackupService backups,
        Action quit,
        string repoUrl = RepoUrl,
        IFileDownloader? downloader = null,
        IVelopackLocator? locator = null)
    {
        _settings = settings;
        _backups = backups;
        _quit = quit;
        _repoUrl = repoUrl;
        _downloader = downloader;
        try
        {
            locator ??= VelopackLocator.IsCurrentSet ? VelopackLocator.Current : null;
            _installed = locator?.CurrentlyInstalledVersion;
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "[update] Velopack is not available");
        }

        if (_installed is null)
        {
            _state = new UpdateState(Supported: false);
            Log.Information("[update] not an installed copy; updates are off");
            return;
        }
        _locator = locator;
        _channel = ChannelInEffect();
        _automatic = settings.Current.CheckForUpdates;
        _state = new UpdateState(Supported: true, Installed: _installed.ToString(), Channel: _channel);
        Log.Information("[update] installed version {Version}; following the latest {Channel}", _installed, _channel);
        settings.Saved += OnSettingsSaved;
        _ = RunScheduleAsync(_stop.Token);
    }

    /// <summary>False in dev runs: the tray hides the update items.</summary>
    public bool IsEnabled => _locator is not null;

    /// <summary>The installed version, or the assembly version in dev runs.</summary>
    public string CurrentVersion =>
        _installed?.ToString()
        ?? typeof(Updater).Assembly.GetName().Version?.ToString(3)
        ?? "dev";

    public UpdateState State
    {
        get
        {
            lock (_gate) return _state;
        }
    }

    /// <summary>Text for the tray's check item, e.g. "Up to date (checked 14:02)".</summary>
    public string Status => State switch
    {
        { Phase: UpdateState.CheckingPhase } => "Checking for updates…",
        { Phase: UpdateState.DownloadingPhase } s => $"Downloading {s.Downloading}…",
        { Error: not null } => "Update check failed (see log)",
        { Ready: null, CheckedAt: { } at } => $"Up to date (checked {at.ToLocalTime():HH:mm})",
        _ => "Check for updates",
    };

    public void Check() => _ = CheckNowAsync();

    /// <summary>Checks for the chosen version and downloads it. Does nothing while a check is running.</summary>
    public async Task CheckNowAsync()
    {
        if (_locator is null || !await _busy.WaitAsync(0)) return;
        using var check = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
        try
        {
            // Before the choice is read: a change from here on cancels this check.
            lock (_gate) _check = check;
            await CheckAndDownloadAsync(_locator, check.Token);
        }
        catch (Exception) when (check.IsCancellationRequested)
        {
            // Quitting, or the choice changed: that starts its own check.
            Update(s => s with { Phase = UpdateState.Idle, Downloading = null });
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "[update] update check failed");
            Update(s => s with { Phase = UpdateState.Idle, Downloading = null, Error = ex.Message });
        }
        finally
        {
            lock (_gate) _check = null;
            _busy.Release();
        }
    }

    private async Task CheckAndDownloadAsync(IVelopackLocator locator, CancellationToken ct)
    {
        Update(s => s with { Phase = UpdateState.CheckingPhase, Error = null });
        var channel = ChannelInEffect();
        var source = new ReleaseSource(_repoUrl, channel == UpdateChannels.Prerelease, locator.AppId!, _downloader);
        var manager = new UpdateManager(source, new UpdateOptions
        {
            // Only from a pre-release back to the release the user asked for. "auto" never gets here:
            // it follows pre-releases while one is installed.
            AllowVersionDowngrade = channel == UpdateChannels.Release && _installed!.IsPrerelease,
        }, locator);

        var info = await manager.CheckForUpdatesAsync();
        ct.ThrowIfCancellationRequested();
        var found = source.Found ?? ReleaseList.Empty;
        Update(s => s with
        {
            LatestRelease = found.LatestRelease?.ToString(),
            LatestPrerelease = found.LatestPrerelease?.ToString(),
            PrereleaseIsNewer = found.PrereleaseIsNewer,
            ReleaseIsOlder = _installed!.IsPrerelease && found.LatestRelease is { } release && release < _installed,
            CheckedAt = DateTimeOffset.UtcNow,
        });

        var version = info?.TargetFullRelease.Version;
        if (info is not null && version != _downloaded?.TargetFullRelease.Version)
        {
            Update(s => s with { Phase = UpdateState.DownloadingPhase, Downloading = version!.ToString() });
            Log.Information("[update] downloading {Version}", version);
            // Velopack removes the packages of other versions, so an earlier download is gone from here on.
            _downloaded = null;
            Update(s => s with { Ready = null });
            await manager.DownloadUpdatesAsync(info, cancelToken: ct);
            ct.ThrowIfCancellationRequested();
            _downloaded = info;
            Log.Information("[update] {Version} downloaded; applies on restart", version);
            Update(s => s with { Ready = new ReadyUpdate(version!.ToString(), info.IsDowngrade) });
        }
        Update(s => s with { Phase = UpdateState.Idle, Downloading = null });
    }

    /// <summary>
    /// Starts Velopack's installer, which waits for this process to exit, swaps the files and starts
    /// the other version. The caller then quits the app. Going back makes a backup first: the older
    /// version may not understand everything this one has saved.
    /// </summary>
    public string? StartInstall()
    {
        if (_locator is null) return "This copy of HorizonMFD can't update itself.";
        if (!_busy.Wait(0)) return "HorizonMFD is still checking for updates. Try again in a moment.";
        var started = false;
        try
        {
            if (_downloaded is not { } info) return "No update is ready to install.";
            var version = info.TargetFullRelease.Version;
            if (info.IsDowngrade)
            {
                try
                {
                    Log.Information("[update] backed up to {Name} before going back to {Version}", _backups.Create().Name, version);
                }
                catch (Exception ex)
                {
                    Log.Error(ex, "[update] could not make a backup; not going back to {Version}", version);
                    return $"Could not make a backup, so HorizonMFD didn't go back to {version}: {ex.Message}";
                }
            }
            UpdateExe.Apply(_locator, info.TargetFullRelease, silent: false, _locator.Process.GetCurrentProcessId(), restart: true);
            Log.Information("[update] restarting to apply {Version}", version);
            started = true;
            return null;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "[update] could not start the installer");
            return $"Could not start the installer: {ex.Message}";
        }
        finally
        {
            // Stays taken once the installer runs: a check could remove the package it is about to read.
            if (!started) _busy.Release();
        }
    }

    public void QuitToInstall() => _quit();

    private async Task RunScheduleAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(FirstCheckDelay, ct);
            while (!ct.IsCancellationRequested)
            {
                if (_settings.Current.CheckForUpdates) await CheckNowAsync();
                await Task.Delay(CheckInterval, ct);
            }
        }
        catch (OperationCanceledException)
        {
        }
    }

    /// <summary>The choice as <c>release</c> or <c>prerelease</c>; <c>auto</c> follows the installed version.</summary>
    private string ChannelInEffect() => _settings.Current.UpdateChannel switch
    {
        UpdateChannels.Auto => _installed!.IsPrerelease ? UpdateChannels.Prerelease : UpdateChannels.Release,
        var chosen => chosen,
    };

    private void OnSettingsSaved()
    {
        var channel = ChannelInEffect();
        var automatic = _settings.Current.CheckForUpdates;
        bool switched, turnedOn;
        lock (_gate)
        {
            if (_disposed) return;
            switched = channel != _channel;
            turnedOn = automatic && !_automatic;
            _channel = channel;
            _automatic = automatic;
            _state = _state with { Channel = channel };
            if (switched) _check?.Cancel();
        }
        if (switched) _ = SwitchAsync(channel);
        else if (turnedOn) Check();
    }

    /// <summary>
    /// Drops what was downloaded for the other choice. The package has to go too: at the next start
    /// Velopack installs any newer one it finds.
    /// </summary>
    private async Task SwitchAsync(string channel)
    {
        try
        {
            await _busy.WaitAsync(_stop.Token);
            try
            {
                Log.Information("[update] now following the latest {Channel}", channel);
                _downloaded = null;
                Update(s => s with { Ready = null, Error = null });
                DeleteDownloads(_locator!);
            }
            finally
            {
                _busy.Release();
            }
        }
        catch (OperationCanceledException)
        {
            return;
        }
        if (_settings.Current.CheckForUpdates) await CheckNowAsync();
    }

    private void DeleteDownloads(IVelopackLocator locator)
    {
        foreach (var package in locator.GetLocalPackages().Where(p => p.Version != _installed))
        {
            try
            {
                File.Delete(Path.Combine(locator.PackagesDir!, package.FileName));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Log.Warning(ex, "[update] could not remove the downloaded {File}", package.FileName);
            }
        }
    }

    private void Update(Func<UpdateState, UpdateState> change)
    {
        lock (_gate) _state = change(_state);
    }

    /// <summary>Safe to call twice: the services know this object by two names.</summary>
    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
        }
        _settings.Saved -= OnSettingsSaved;
        _stop.Cancel();
        _stop.Dispose();
    }
}
