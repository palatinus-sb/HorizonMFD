using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Game;

/// <summary>
/// Tracks installs, the running game and the active channel (docs/PLAN.md 2.10). Polls the
/// process list every 2 s and watches the active channel's <c>build_manifest.id</c>.
/// </summary>
public sealed class GameMonitor : BackgroundService
{
    public static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(2);

    private readonly IGameLocator _locator;
    private readonly string _channelSetting;
    private readonly ILogger<GameMonitor>? _logger;
    private readonly object _lock = new();
    private readonly SemaphoreSlim _rescan = new(0, 1);
    private FileSystemWatcher? _watcher;
    private GameState _current = GameState.Empty;
    private int _rescanRequested;

    /// <param name="channelSetting"><c>auto</c>, or a channel name such as <c>PTU</c>.</param>
    public GameMonitor(IGameLocator locator, string channelSetting, ILogger<GameMonitor>? logger = null)
    {
        _locator = locator;
        _channelSetting = channelSetting;
        _logger = logger;
    }

    public GameState Current
    {
        get { lock (_lock) return _current; }
    }

    /// <summary>Raised when installs, the running game or the active channel's build change.</summary>
    public event Action<GameState>? Changed;

    /// <summary>Runs one scan synchronously so the first state is known before other services start.</summary>
    public override Task StartAsync(CancellationToken cancellationToken)
    {
        Refresh(rescanInstalls: true);
        return base.StartAsync(cancellationToken);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await _rescan.WaitAsync(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            var rescan = Interlocked.Exchange(ref _rescanRequested, 0) == 1;
            try
            {
                Refresh(rescan);
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "[game] scan failed");
            }
        }
    }

    /// <summary>Scans once. Installs are re-read when asked, or when the running game changed.</summary>
    public void Refresh(bool rescanInstalls)
    {
        var previous = Current;
        var runningList = _locator.FindRunning();
        var running = PickRunning(runningList, previous.Running);

        var runningChanged = running?.Pid != previous.Running?.Pid;
        var installs = rescanInstalls || runningChanged
            ?_locator.FindInstalls(runningList.Select(r => GamePaths.RootFromExe(r.ExePath)).OfType<string>())
            : previous.Installs;

        var active = PickActive(installs, running);
        var next = new GameState(installs, running, active);
        if (Same(previous, next)) return;

        lock (_lock) _current = next;
        WatchManifest(active);
        Log(previous, next);
        try
        {
            Changed?.Invoke(next);
        }
        catch (Exception ex)
        {
            _logger?.LogError(ex, "[game] listener failed");
        }
    }

    private GameInstall? PickActive(IReadOnlyList<GameInstall> installs, RunningGame? running)
    {
        if (!string.Equals(_channelSetting, "auto", StringComparison.OrdinalIgnoreCase))
        {
            return installs.FirstOrDefault(i => string.Equals(i.Channel, _channelSetting, StringComparison.OrdinalIgnoreCase));
        }
        return installs.FirstOrDefault(i => running?.Channel is { } c && i.Channel == c)
            ?? installs.FirstOrDefault(i => i.Channel == "LIVE")
            ?? installs.FirstOrDefault();
    }

    /// <summary>With several games running (unusual), prefer the configured channel, then the one already tracked, then the newest PID.</summary>
    private RunningGame? PickRunning(IReadOnlyList<RunningGame> running, RunningGame? previous)
    {
        if (running.Count <= 1) return running.FirstOrDefault();
        return running.FirstOrDefault(r => string.Equals(r.Channel, _channelSetting, StringComparison.OrdinalIgnoreCase))
            ?? running.FirstOrDefault(r => r.Pid == previous?.Pid)
            ?? running.MaxBy(r => r.Pid);
    }

    private static bool Same(GameState a, GameState b) =>
        a.Running == b.Running && a.Active == b.Active && a.Installs.SequenceEqual(b.Installs);

    private void WatchManifest(GameInstall? active)
    {
        if (_watcher?.Path == active?.Dir) return;
        _watcher?.Dispose();
        _watcher = null;
        if (active is null || !Directory.Exists(active.Dir)) return;
        try
        {
            _watcher = new FileSystemWatcher(active.Dir, BuildManifest.FileName)
            {
                NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName,
                EnableRaisingEvents = true,
            };
            _watcher.Changed += (_, _) => RequestRescan();
            _watcher.Created += (_, _) => RequestRescan();
            _watcher.Renamed += (_, _) => RequestRescan();
        }
        catch (Exception ex) when (ex is IOException or ArgumentException or UnauthorizedAccessException)
        {
            _logger?.LogDebug(ex, "[game] cannot watch {Dir}", active.Dir);
        }
    }

    private void RequestRescan()
    {
        Interlocked.Exchange(ref _rescanRequested, 1);
        try { _rescan.Release(); } catch (SemaphoreFullException) { }
    }

    private void Log(GameState previous, GameState next)
    {
        if (_logger is null) return;
        if (next.Running?.Pid != previous.Running?.Pid)
        {
            if (next.Running is { } r) _logger.LogInformation("[game] StarCitizen.exe running (pid {Pid}, {Channel})", r.Pid, r.Channel ?? "unknown channel");
            else _logger.LogInformation("[game] StarCitizen.exe exited");
        }
        if (next.Active != previous.Active)
        {
            var status = GameStatus.From(next);
            _logger.LogInformation("[game] active install: {Install} at {Dir}", status.Describe() ?? "none", next.Active?.Dir ?? "-");
        }
    }

    public override void Dispose()
    {
        _watcher?.Dispose();
        base.Dispose();
    }
}
