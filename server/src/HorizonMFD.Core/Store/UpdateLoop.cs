namespace HorizonMFD.Core.Store;

/// <summary>
/// When to push telemetry to a client, for the SSE stream (a loop per client) and the viewer hub (one
/// for all): an update at most every <see cref="FlushInterval"/> when something changed, and the status
/// every <see cref="HeartbeatInterval"/>, or at once when only the input status changed (the game lost
/// focus). It collects changes from when it is made, so make it before taking a snapshot: nothing
/// between the two is lost.
/// </summary>
internal sealed class UpdateLoop : IDisposable
{
    /// <summary>Minimum time between pushed updates (frames arrive ~17 Hz).</summary>
    public static readonly TimeSpan FlushInterval = TimeSpan.FromMilliseconds(100);

    /// <summary>Status heartbeat, also keeps idle connections alive through proxies.</summary>
    public static readonly TimeSpan HeartbeatInterval = TimeSpan.FromSeconds(1);

    private readonly TelemetryStore _store;
    private readonly PendingChanges _pending = new();
    // Not disposed: a store notification may still be running on another thread, and a SemaphoreSlim
    // without a wait handle holds no OS resources.
    private readonly SemaphoreSlim _signal = new(0, 1);
    private int _signaled;
    private int _dataDue;
    private int _statusDue;

    public UpdateLoop(TelemetryStore store)
    {
        _store = store;
        store.Changed += OnChange;
        store.InputChanged += OnInputChanged;
    }

    /// <summary>Runs until <paramref name="ct"/> is canceled, which ends it with an <see cref="OperationCanceledException"/> or normally.</summary>
    /// <param name="sendUpdate">Sends the changed sections (by name) and the new events.</param>
    public async Task RunAsync(Func<string[], BufferedEvent[], Task> sendUpdate, Func<TelemetryStatus, Task> sendStatus, CancellationToken ct)
    {
        var lastFlush = DateTimeOffset.MinValue;
        var nextHeartbeat = DateTimeOffset.UtcNow + HeartbeatInterval;
        while (!ct.IsCancellationRequested)
        {
            var untilHeartbeat = nextHeartbeat - DateTimeOffset.UtcNow;
            var changed = untilHeartbeat > TimeSpan.Zero && await _signal.WaitAsync(untilHeartbeat, ct);
            if (changed)
            {
                var sinceFlush = DateTimeOffset.UtcNow - lastFlush;
                if (sinceFlush < FlushInterval) await Task.Delay(FlushInterval - sinceFlush, ct);
                Interlocked.Exchange(ref _signaled, 0);
                var (names, events) = _pending.Take();
                var statusDue = Interlocked.Exchange(ref _statusDue, 0) == 1;
                if (Interlocked.Exchange(ref _dataDue, 0) == 1)
                {
                    // Carries the status too.
                    await sendUpdate(names, events);
                    lastFlush = DateTimeOffset.UtcNow;
                }
                else if (statusDue)
                {
                    nextHeartbeat = DateTimeOffset.UtcNow;
                }
            }
            if (DateTimeOffset.UtcNow >= nextHeartbeat)
            {
                await sendStatus(_store.Status);
                nextHeartbeat = DateTimeOffset.UtcNow + HeartbeatInterval;
            }
        }
    }

    public void Dispose()
    {
        _store.Changed -= OnChange;
        _store.InputChanged -= OnInputChanged;
    }

    private void OnChange(StoreChange change)
    {
        _pending.Add(change);
        Signal(ref _dataDue);
    }

    private void OnInputChanged() => Signal(ref _statusDue);

    private void Signal(ref int due)
    {
        Interlocked.Exchange(ref due, 1);
        if (Interlocked.Exchange(ref _signaled, 1) == 0) _signal.Release();
    }
}
