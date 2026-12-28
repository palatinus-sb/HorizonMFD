using Grpc.Core;
using Microsoft.Extensions.Logging;
using Sc.Game.Telemetry.V1;
using HorizonMFD.Core.Grpc;

namespace HorizonMFD.Core.Input;

/// <summary>What became of a press that triggers a game action: the hub's <c>pressResult</c>.</summary>
/// <param name="Reason">A <see cref="PressRejection"/> when it wasn't sent.</param>
/// <param name="Detail">The game's own words, if any.</param>
/// <param name="ArmedMs">Nothing was sent yet: a second tap within this time sends it.</param>
public sealed record PressOutcome(string PressId, bool Ok, string? Reason = null, string? Detail = null, int? ArmedMs = null);

/// <summary>
/// Runs button presses that trigger a game action (<see cref="ScAction"/>) through the game's telemetry
/// service. <see cref="InputService"/> runs the ones that press keys.
/// <list type="bullet">
/// <item>The game doesn't need the focus: the call only reaches the game, so nothing can land in another app.</item>
/// <item><see cref="Press"/> returns at once and the outcome is reported later. A connection's calls run
/// one after the other, so waiting for the game here would hold up the release of another button.</item>
/// <item>A button can ask to be confirmed (<see cref="ActionConfirm"/>). That is checked here, not in the viewer.</item>
/// </list>
/// </summary>
/// <param name="gameRunning">Whether there is a game to ask.</param>
/// <param name="allowed">The game's setting for this, as far as its files say (null: they don't).</param>
/// <param name="report">Tells an owner (a hub connection) what became of its press.</param>
public sealed class GameActionService(
    IGameActions game,
    Func<bool> gameRunning,
    Func<bool?> allowed,
    Func<string, PressOutcome, Task> report,
    TimeProvider? time = null,
    ILogger<GameActionService>? logger = null)
{
    /// <summary>A second tap sooner than this is taken for a bounce of the first, not a confirmation.</summary>
    public static readonly TimeSpan MinConfirmGap = TimeSpan.FromMilliseconds(200);

    private readonly TimeProvider _time = time ?? TimeProvider.System;
    private readonly Lock _gate = new();
    private readonly Dictionary<(string Owner, string Id), ActivePress> _presses = [];

    /// <summary>Buttons waiting for their second tap: the action, and when the first tap came.</summary>
    private readonly Dictionary<(string Owner, string Button), (string Action, long At)> _armed = [];

    /// <summary>Presses still running, for tests and diagnostics.</summary>
    public int ActivePresses
    {
        get { lock (_gate) return _presses.Count; }
    }

    /// <summary>Starts a press. When it is accepted, its outcome is reported later, once.</summary>
    /// <param name="button">Names the button, to tell a second tap on it from a tap on another.</param>
    /// <exception cref="InvalidInputActionException">The action is malformed.</exception>
    public PressResult Press(string owner, string pressId, string button, ScAction action)
    {
        var resolved = InputLimits.Resolve(action);
        if (!gameRunning()) return Rejected(pressId, resolved, PressRejection.GameNotRunning);
        var press = new ActivePress(owner, pressId);
        int? armedMs = null;
        lock (_gate)
        {
            if (_presses.ContainsKey((owner, pressId))) return PressResult.Sent;
            if (_presses.Keys.Count(k => k.Owner == owner) >= InputLimits.MaxPressesPerOwner) return Rejected(pressId, resolved, PressRejection.TooMany);
            _presses.Add((owner, pressId), press);
            if (resolved.Confirm is { Mode: ActionConfirm.Tap }) armedMs = Arm(owner, button, resolved);
        }
        _ = Task.Run(() => Run(press, resolved, armedMs));
        return PressResult.Sent;
    }

    /// <summary>
    /// The first tap arms the button and returns how long it stays so; the second in time returns null
    /// (send it). Call under the lock.
    /// </summary>
    private int? Arm(string owner, string button, ResolvedGameAction action)
    {
        var now = _time.GetTimestamp();
        if (_armed.TryGetValue((owner, button), out var first) && first.Action == action.Name)
        {
            var since = _time.GetElapsedTime(first.At, now);
            var left = TimeSpan.FromMilliseconds(action.ConfirmMs) - since;
            if (left > TimeSpan.Zero)
            {
                if (since < MinConfirmGap) return (int)left.TotalMilliseconds;
                _armed.Remove((owner, button));
                return null;
            }
        }
        _armed[(owner, button)] = (action.Name, now);
        return action.ConfirmMs;
    }

    /// <summary>The finger went up. Unknown ids are ignored.</summary>
    public void Release(string owner, string pressId)
    {
        ActivePress? press;
        lock (_gate) _presses.TryGetValue((owner, pressId), out press);
        press?.Released.TrySetResult();
    }

    /// <summary>Forgets what <paramref name="owner"/> was confirming, e.g. when its connection closes. What was sent stays sent.</summary>
    public void ReleaseOwner(string owner)
    {
        ActivePress[] presses;
        lock (_gate)
        {
            presses = [.. _presses.Values.Where(p => p.Owner == owner)];
            foreach (var key in _armed.Keys.Where(k => k.Owner == owner).ToArray()) _armed.Remove(key);
        }
        foreach (var press in presses) press.Gone.TrySetResult();
    }

    private PressResult Rejected(string pressId, ResolvedGameAction action, string reason)
    {
        logger?.LogInformation("[actions] {Action} ({PressId}) not sent: {Reason}", action.Name, pressId, reason);
        return new PressResult(false, reason);
    }

    private async Task Run(ActivePress press, ResolvedGameAction action, int? armedMs)
    {
        PressOutcome? outcome;
        try
        {
            outcome = armedMs is { } ms ? new PressOutcome(press.Id, true, ArmedMs: ms) : await ConfirmAndSend(press, action);
        }
        catch (Exception ex)
        {
            logger?.LogError(ex, "[actions] {Action} failed", action.Name);
            outcome = new PressOutcome(press.Id, false, PressRejection.ActionFailed);
        }
        lock (_gate) _presses.Remove((press.Owner, press.Id));
        if (outcome is null) return;
        if (!outcome.Ok) logger?.LogInformation("[actions] {Action} not done: {Reason} {Detail}", action.Name, outcome.Reason, outcome.Detail);
        await Report(press.Owner, outcome);
    }

    /// <summary>Null when the owner went away before it was sent.</summary>
    private async Task<PressOutcome?> ConfirmAndSend(ActivePress press, ResolvedGameAction action)
    {
        if (action.Confirm is { Mode: ActionConfirm.Hold })
        {
            using var stop = new CancellationTokenSource();
            var held = Task.Delay(TimeSpan.FromMilliseconds(action.ConfirmMs), _time, stop.Token);
            await Task.WhenAny(press.Released.Task, press.Gone.Task, held);
            await stop.CancelAsync();
            // Checked before the time: when both came at once, not sending is the safe choice.
            if (press.Gone.Task.IsCompleted) return null;
            if (press.Released.Task.IsCompleted) return new PressOutcome(press.Id, false, PressRejection.NotHeld);
            if (!gameRunning()) return new PressOutcome(press.Id, false, PressRejection.GameNotRunning);
        }
        if (press.Gone.Task.IsCompleted) return null;
        return await Send(press.Id, action);
    }

    /// <summary>Whether there is a game to ask.</summary>
    public bool HasGame => gameRunning();

    /// <summary>
    /// Triggers an action and waits for the game's answer. Without confirming: that is for a button
    /// (<see cref="Press"/>), not for a step of a sequence (<see cref="InputService"/>).
    /// </summary>
    public async Task<PressOutcome> Send(string pressId, ResolvedGameAction action)
    {
        logger?.LogDebug("[actions] {Action} ({PressId})", action.Name, pressId);
        var answer = await game.TriggerAsync(action.Name, action.HoldMs, CancellationToken.None);
        return ReasonOf(answer) is { } reason
            ? new PressOutcome(pressId, false, reason, answer.Message)
            : new PressOutcome(pressId, true);
    }

    /// <summary>Tells an owner what became of its press.</summary>
    public async Task Report(string owner, PressOutcome outcome)
    {
        try
        {
            await report(owner, outcome);
        }
        catch (Exception ex)
        {
            logger?.LogDebug(ex, "[actions] could not report {PressId}", outcome.PressId);
        }
    }

    /// <summary>Why the game didn't do it; null when it did.</summary>
    private string? ReasonOf(TriggerAnswer answer) => answer switch
    {
        { Status: TriggerGameActionStatus.Ok } => null,
        { Status: TriggerGameActionStatus.UnknownAction } => PressRejection.UnknownAction,
        { Status: TriggerGameActionStatus.MapInactive } => PressRejection.ActionUnavailable,
        { Status: TriggerGameActionStatus.RateLimited } => PressRejection.RateLimited,
        { Error: StatusCode.Unimplemented } => PressRejection.ActionsUnsupported,
        { Error: StatusCode.PermissionDenied or StatusCode.FailedPrecondition } => PressRejection.ActionsOff,
        { Error: StatusCode.Unavailable or StatusCode.Unauthenticated } => PressRejection.NotConnected,
        { Status: TriggerGameActionStatus.HoldNotAllowed } or { Error: StatusCode.DeadlineExceeded } => PressRejection.ActionFailed,
        // What it answers while they're turned off isn't documented, so its settings help to tell.
        _ => allowed() == true ? PressRejection.ActionFailed : PressRejection.ActionsOff,
    };

    private sealed class ActivePress(string owner, string id)
    {
        public string Owner { get; } = owner;
        public string Id { get; } = id;
        public TaskCompletionSource Released { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Gone { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
}
