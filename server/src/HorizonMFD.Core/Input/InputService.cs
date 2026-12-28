using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Core.Input;

/// <summary>Why a press was not sent. Serialized as camelCase strings for the viewer.</summary>
public static class PressRejection
{
    public const string Unsupported = "unsupported";
    public const string GameNotRunning = "gameNotRunning";
    public const string GameElevated = "gameElevated";
    public const string NotFocused = "notFocused";

    /// <summary>The action has a key that acts on Windows (<see cref="SystemKeys"/>), and those are blocked.</summary>
    public const string BlockedKey = "blockedKey";

    /// <summary>This viewer has <see cref="InputLimits.MaxPressesPerOwner"/> presses running already.</summary>
    public const string TooMany = "tooMany";

    /// <summary>The saved layout has no such button (any more). Decided by the hub, before the press gets here.</summary>
    public const string UnknownWidget = "unknownWidget";

    // Game actions (GameActionService).

    /// <summary>The game doesn't let other programs trigger actions (a setting, see the setup page).</summary>
    public const string ActionsOff = "actionsOff";

    /// <summary>This game build has no way to trigger actions.</summary>
    public const string ActionsUnsupported = "actionsUnsupported";

    /// <summary>The game doesn't know the action, or doesn't let other programs trigger it.</summary>
    public const string UnknownAction = "unknownAction";

    /// <summary>The action doesn't apply right now, e.g. a flight action while on foot.</summary>
    public const string ActionUnavailable = "actionUnavailable";

    /// <summary>The same action was triggered a moment ago.</summary>
    public const string RateLimited = "rateLimited";

    /// <summary>The game's telemetry service can't be reached (yet).</summary>
    public const string NotConnected = "notConnected";

    /// <summary>The game refused it for another reason, or didn't answer.</summary>
    public const string ActionFailed = "actionFailed";

    /// <summary>Let go before a hold to confirm was over.</summary>
    public const string NotHeld = "notHeld";
}

/// <summary>What the viewer gets back for a press.</summary>
public sealed record PressResult(bool Ok, string? Reason = null)
{
    public static readonly PressResult Sent = new(true);
}

/// <summary>
/// Runs button presses as key events. The viewer only says when a finger goes
/// down and up; timing (minimum hold, tap length, long-press threshold, sequence delays) happens
/// here, so network jitter can't shorten a tap or reorder a sequence.
/// <list type="bullet">
/// <item>Focus guard: before any key goes down, the game must be running, reachable (not elevated
/// above this app) and in the foreground. Key-ups always go through, so nothing gets stuck.</item>
/// <item>Another window coming to the front lifts the keys that are down, so it doesn't get them. The
/// finger has to press again once the game is back.</item>
/// <item>A sequence can also have steps that trigger a game action (<see cref="GameActionService"/>). One with
/// only those needs no focus. What became of it is reported when it's over, as for a single game action.</item>
/// <item>Keys that act on Windows (<see cref="SystemKeys"/>) are refused, unless the user turned that off.</item>
/// <item>Keys are reference-counted across presses: two buttons sharing <c>lalt</c> don't lift it
/// under each other.</item>
/// <item>Each press belongs to an owner (a hub connection); <see cref="ReleaseOwner"/> lifts
/// everything it holds when it disconnects.</item>
/// </list>
/// </summary>
public sealed class InputService : IHostedService, IDisposable
{
    private readonly IInputSink _sink;
    private readonly IFocusProbe _focus;
    private readonly GameMonitor _game;
    private readonly TelemetryStore? _store;
    /// <summary>Read on every press: the setting can change while the app runs (the settings page).</summary>
    private readonly Func<bool> _bringToFront;
    /// <summary>Read on every press, like <see cref="_bringToFront"/>: send even when the game isn't focused.</summary>
    private readonly Func<bool> _skipFocusCheck;
    /// <summary>Read on every key down, like <see cref="_bringToFront"/>: refuse the <see cref="SystemKeys"/>.</summary>
    private readonly Func<bool> _blockSystemKeys;
    private readonly TimeProvider _time;
    private readonly ILogger<InputService>? _logger;
    private readonly bool _selfElevated;
    private readonly GameActionService? _gameActions;

    private readonly Lock _keysGate = new();
    private readonly Dictionary<ScanCode, int> _keyCounts = [];
    private readonly Lock _pressGate = new();
    private readonly Dictionary<(string Owner, string Id), ActivePress> _presses = [];

    public InputService(
        IInputSink sink,
        IFocusProbe focus,
        GameMonitor game,
        TelemetryStore? store = null,
        Func<bool>? bringToFront = null,
        TimeProvider? time = null,
        ILogger<InputService>? logger = null,
        bool? selfElevated = null,
        Func<bool>? skipFocusCheck = null,
        Func<bool>? blockSystemKeys = null,
        GameActionService? gameActions = null)
    {
        _sink = sink;
        _focus = focus;
        _game = game;
        _store = store;
        _bringToFront = bringToFront ?? (() => false);
        _skipFocusCheck = skipFocusCheck ?? (() => false);
        _blockSystemKeys = blockSystemKeys ?? (() => true);
        _time = time ?? TimeProvider.System;
        _logger = logger;
        _selfElevated = selfElevated ?? Environment.IsPrivilegedProcess;
        _gameActions = gameActions;
    }

    /// <summary>Presses still running, for tests and diagnostics.</summary>
    public int ActivePresses
    {
        get { lock (_pressGate) return _presses.Count; }
    }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _focus.ForegroundChanged += OnForegroundChanged;
        _game.Changed += OnGameChanged;
        _focus.Start();
        PublishStatus();
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _focus.ForegroundChanged -= OnForegroundChanged;
        _game.Changed -= OnGameChanged;
        ReleaseAll();
        return Task.CompletedTask;
    }

    /// <summary>
    /// Starts a press. Returns straight away: a tap or sequence finishes on its own, a hold waits
    /// for <see cref="Release"/>. A repeated <paramref name="pressId"/> from the same owner is ignored.
    /// </summary>
    /// <exception cref="InvalidInputActionException">The action is malformed or not supported yet.</exception>
    public PressResult Press(string owner, string pressId, InputAction? action)
    {
        var resolved = InputLimits.Resolve(action);
        if (_blockSystemKeys() && SystemKeys.Blocks(resolved)) return Rejected(pressId, PressRejection.BlockedKey);
        // With a key in it, a sequence starts only when that key could be sent: its first actions alone would leave it half done.
        if ((resolved is ResolvedSequence { PressesKeys: false } ? ActionGuard() : Guard()) is { } reason) return Rejected(pressId, reason);
        var press = new ActivePress(owner, pressId);
        lock (_pressGate)
        {
            if (_presses.ContainsKey((owner, pressId))) return PressResult.Sent;
            if (_presses.Keys.Count(k => k.Owner == owner) >= InputLimits.MaxPressesPerOwner) return Rejected(pressId, PressRejection.TooMany);
            _presses.Add((owner, pressId), press);
        }
        _logger?.LogDebug("[input] press {PressId}: {Action}", pressId, resolved);
        _ = Task.Run(() => Run(press, resolved));
        return PressResult.Sent;
    }

    private PressResult Rejected(string pressId, string reason)
    {
        _logger?.LogInformation("[input] press {PressId} not sent: {Reason}", pressId, reason);
        return new PressResult(false, reason);
    }

    /// <summary>The finger went up. Unknown ids (already finished, or rejected) are ignored.</summary>
    public void Release(string owner, string pressId)
    {
        ActivePress? press;
        lock (_pressGate) _presses.TryGetValue((owner, pressId), out press);
        press?.Released.TrySetResult();
    }

    /// <summary>Stops every press of <paramref name="owner"/> and lifts its keys, e.g. when its connection closes.</summary>
    public void ReleaseOwner(string owner)
    {
        ActivePress[] presses;
        lock (_pressGate) presses = [.. _presses.Values.Where(p => p.Owner == owner)];
        Stop(presses);
        foreach (var press in presses) LiftAll(press);
    }

    /// <summary>Stops every press and lifts every key (shutting down).</summary>
    public void ReleaseAll()
    {
        ActivePress[] presses;
        lock (_pressGate) presses = [.. _presses.Values];
        Stop(presses);
        foreach (var press in presses) LiftAll(press);
        lock (_keysGate)
        {
            _keyCounts.Clear();
            _sink.ReleaseAll();
        }
    }

    /// <summary>
    /// Marks the presses stopped under the key lock, so they press nothing more, then cancels their
    /// waits outside it (cancelling can run their cleanup inline).
    /// </summary>
    private void Stop(ActivePress[] presses)
    {
        lock (_keysGate)
        {
            foreach (var press in presses) press.Stopped = true;
        }
        foreach (var press in presses) press.CancelWaits();
    }

    /// <summary>Why a key can't go down right now, or null when it can.</summary>
    private string? Guard()
    {
        if (!_sink.IsSupported) return PressRejection.Unsupported;
        if (_game.Current.Running is not { } game) return PressRejection.GameNotRunning;
        if (game.Elevated == true && !_selfElevated) return PressRejection.GameElevated;
        if (!_focus.IsSupported || _focus.ForegroundPid() == game.Pid) return null;
        // The user chose to send to whichever window is in front (the settings page warns about it).
        if (_skipFocusCheck()) return null;
        if (_bringToFront() && _focus.TryBringToFront(game.Pid)) return null;
        return PressRejection.NotFocused;
    }

    /// <summary>Why a game action can't be triggered right now, or null when the game can be asked.</summary>
    private string? ActionGuard() => _gameActions switch
    {
        null => PressRejection.ActionsUnsupported,
        { HasGame: false } => PressRejection.GameNotRunning,
        _ => null,
    };

    /// <summary>
    /// Whether another window has the focus, and that matters. Not while Windows names none: it does so
    /// for a moment when focus moves, also when it moves to the game.
    /// </summary>
    private bool LostFocus() =>
        _focus.IsSupported && !_skipFocusCheck() && _focus.ForegroundPid() is { } front && front != _game.Current.Running?.Pid;

    private void OnForegroundChanged()
    {
        if (LostFocus()) ReleaseHeld();
        PublishStatus();
    }

    /// <summary>
    /// Stops the presses that have a key down, and lifts it. The others (waiting for a long press or
    /// between the steps of a sequence) check the focus before their next key anyway.
    /// </summary>
    private void ReleaseHeld()
    {
        ActivePress[] presses;
        lock (_pressGate) presses = [.. _presses.Values];
        lock (_keysGate) presses = [.. presses.Where(p => p.Held.Count > 0)];
        if (presses.Length == 0) return;
        _logger?.LogInformation("[input] the game lost focus: letting go of {Count} press(es)", presses.Length);
        Stop(presses);
        foreach (var press in presses) LiftAll(press);
    }

    private async Task Run(ActivePress press, ResolvedAction action)
    {
        var ct = press.Cancel.Token;
        PressOutcome? outcome = null;
        try
        {
            switch (action)
            {
                case ResolvedTap tap:
                    await Tap(press, tap.Keys, tap.DurationMs, ct);
                    break;

                case ResolvedHold hold:
                    Down(press, hold.Keys);
                    await Task.WhenAll(Delay(InputLimits.MinHoldMs, ct), press.Released.Task.WaitAsync(ct));
                    Up(press, hold.Keys);
                    break;

                case ResolvedLongPress lp:
                    var threshold = Delay(lp.ThresholdMs, ct);
                    var first = await Task.WhenAny(press.Released.Task, threshold);
                    ct.ThrowIfCancellationRequested();
                    // The wait may have been long enough for focus to move: check again.
                    if (Guard() is { } reason)
                    {
                        _logger?.LogInformation("[input] long press {PressId} not sent: {Reason}", press.Id, reason);
                        break;
                    }
                    if (first == press.Released.Task)
                    {
                        await Tap(press, lp.Tap, InputLimits.MinHoldMs, ct);
                    }
                    else
                    {
                        Down(press, lp.Long);
                        await press.Released.Task.WaitAsync(ct);
                        Up(press, lp.Long);
                    }
                    break;

                case ResolvedSequence seq:
                    var done = await Sequence(press, seq, ct);
                    if (seq.TriggersActions) outcome = done;
                    break;
            }
        }
        catch (OperationCanceledException)
        {
            // Released by its owner going away, or shutting down.
        }
        catch (Exception ex)
        {
            _logger?.LogError(ex, "[input] press {PressId} failed", press.Id);
            if (action is ResolvedSequence { TriggersActions: true }) outcome = new PressOutcome(press.Id, false, PressRejection.ActionFailed);
        }
        finally
        {
            LiftAll(press);
            lock (_pressGate)
            {
                if (_presses.TryGetValue((press.Owner, press.Id), out var current) && current == press) _presses.Remove((press.Owner, press.Id));
            }
            press.Cancel.Dispose();
        }
        if (outcome is not null && _gameActions is not null) await _gameActions.Report(press.Owner, outcome);
    }

    /// <summary>Runs the steps until one can't be sent, or the game refuses it.</summary>
    private async Task<PressOutcome> Sequence(ActivePress press, ResolvedSequence sequence, CancellationToken ct)
    {
        for (var i = 0; i < sequence.Steps.Count; i++)
        {
            var (keys, action, delay) = sequence.Steps[i];
            if (delay > 0) await Delay(delay, ct);
            ct.ThrowIfCancellationRequested();
            var stopped = (action is null ? Guard() : ActionGuard()) is { } reason ? new PressOutcome(press.Id, false, reason) : null;
            if (stopped is null && action is not null && await _gameActions!.Send(press.Id, action) is { Ok: false } refused) stopped = refused;
            if (stopped is not null)
            {
                _logger?.LogInformation("[input] sequence {PressId} stopped at step {Step}: {Reason} {Detail}", press.Id, i + 1, stopped.Reason, stopped.Detail);
                return stopped;
            }
            if (keys is not null) await Tap(press, keys, InputLimits.MinHoldMs, ct);
        }
        return new PressOutcome(press.Id, true);
    }

    private async Task Tap(ActivePress press, ResolvedCombo keys, int holdMs, CancellationToken ct)
    {
        Down(press, keys);
        await Delay(holdMs, ct);
        Up(press, keys);
    }

    private Task Delay(int ms, CancellationToken ct) => Task.Delay(TimeSpan.FromMilliseconds(ms), _time, ct);

    /// <summary>Modifiers first, then the key.</summary>
    private void Down(ActivePress press, ResolvedCombo combo)
    {
        foreach (var modifier in combo.Modifiers) Down(press, modifier);
        Down(press, combo.Key);
        // Focus may have moved since the guard looked, before there was a key to lift.
        if (LostFocus()) ReleaseHeld();
    }

    /// <summary>The key first, then the modifiers in reverse.</summary>
    private void Up(ActivePress press, ResolvedCombo combo)
    {
        Up(press, combo.Key);
        for (var i = combo.Modifiers.Count - 1; i >= 0; i--) Up(press, combo.Modifiers[i]);
    }

    private void Down(ActivePress press, ScanCode key)
    {
        lock (_keysGate)
        {
            if (press.Stopped) return;
            // Again here, with what other presses hold: Ctrl on one button and Esc on another open Start too.
            if (_blockSystemKeys() && SystemKeys.Blocks(key, _keyCounts.Keys))
            {
                _logger?.LogInformation("[input] press {PressId}: {Key} not sent, it acts on Windows", press.Id, key);
                return;
            }
            press.Held.Add(key);
            var count = _keyCounts.GetValueOrDefault(key);
            _keyCounts[key] = count + 1;
            if (count == 0) _sink.KeyDown(key);
        }
    }

    private void Up(ActivePress press, ScanCode key)
    {
        lock (_keysGate)
        {
            if (!press.Held.Remove(key)) return;
            UpLocked(key);
        }
    }

    private void UpLocked(ScanCode key)
    {
        var count = _keyCounts.GetValueOrDefault(key);
        if (count <= 1)
        {
            _keyCounts.Remove(key);
            _sink.KeyUp(key);
        }
        else
        {
            _keyCounts[key] = count - 1;
        }
    }

    /// <summary>Lifts whatever the press still holds, the most recent first.</summary>
    private void LiftAll(ActivePress press)
    {
        lock (_keysGate)
        {
            for (var i = press.Held.Count - 1; i >= 0; i--) UpLocked(press.Held[i]);
            press.Held.Clear();
        }
    }

    private void OnGameChanged(GameState _) => PublishStatus();

    /// <summary>Publishes the input status again, e.g. after a setting it shows changed.</summary>
    public void RefreshStatus() => PublishStatus();

    private void PublishStatus()
    {
        if (_store is null) return;
        var game = _game.Current.Running;
        _store.SetInput(new InputStatus
        {
            Supported = _sink.IsSupported,
            GameFocused = game is not null && (!_focus.IsSupported || _focus.ForegroundPid() == game.Pid),
            GameElevated = game?.Elevated == true && !_selfElevated,
            FocusCheck = !_skipFocusCheck(),
        });
    }

    public void Dispose() => _focus.Dispose();

    private sealed class ActivePress(string owner, string id)
    {
        public string Owner { get; } = owner;
        public string Id { get; } = id;
        public CancellationTokenSource Cancel { get; } = new();
        public TaskCompletionSource Released { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        /// <summary>Keys this press holds down, in press order. Guarded by the service's key lock.</summary>
        public List<ScanCode> Held { get; } = [];

        /// <summary>Set under the key lock: a stopped press presses nothing more.</summary>
        public bool Stopped { get; set; }

        public void CancelWaits()
        {
            try
            {
                Cancel.Cancel();
            }
            catch (ObjectDisposedException)
            {
                // Already finished.
            }
        }
    }
}
