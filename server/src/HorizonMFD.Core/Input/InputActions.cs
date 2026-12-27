using System.Text.Json.Serialization;

namespace HorizonMFD.Core.Input;

/// <summary>
/// What pressing a button does, as stored in layouts
/// (<c>web/src/layout/types.ts</c> → <c>InputAction</c>).
/// </summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind", UnknownDerivedTypeHandling = JsonUnknownDerivedTypeHandling.FailSerialization)]
[JsonDerivedType(typeof(TapAction), "tap")]
[JsonDerivedType(typeof(HoldAction), "hold")]
[JsonDerivedType(typeof(LongPressAction), "longPress")]
[JsonDerivedType(typeof(SequenceAction), "sequence")]
[JsonDerivedType(typeof(ScAction), "scAction")]
public abstract record InputAction;

/// <summary>Press, then release after <see cref="DurationMs"/> (at least <see cref="InputLimits.MinHoldMs"/>).</summary>
public sealed record TapAction(KeyCombo Keys, int? DurationMs = null) : InputAction;

/// <summary>Down while the finger is down.</summary>
public sealed record HoldAction(KeyCombo Keys) : InputAction;

/// <summary>Released before <see cref="ThresholdMs"/>: taps <see cref="Tap"/>. Held longer: holds <see cref="Long"/> until released.</summary>
public sealed record LongPressAction(KeyCombo Tap, KeyCombo Long, int ThresholdMs) : InputAction;

/// <summary>Runs each step in order, waiting its <see cref="SequenceStep.DelayMs"/> first.</summary>
public sealed record SequenceAction(IReadOnlyList<SequenceStep> Steps) : InputAction;

/// <summary>Taps <paramref name="Keys"/>, or triggers the Star Citizen action <paramref name="Action"/>: one of the two.</summary>
/// <param name="HoldMs">As in <see cref="ScAction"/>.</param>
public sealed record SequenceStep(KeyCombo? Keys, int DelayMs, string? Action = null, int? HoldMs = null);

/// <summary>
/// A Star Citizen action by name (e.g. <c>v_toggle_landing_system</c>), triggered through the game's
/// telemetry service instead of a key (<see cref="GameActionService"/>).
/// </summary>
/// <param name="HoldMs">How long the game holds it, for the few actions that can be held.</param>
/// <param name="Confirm">Asks for more than a tap before it is sent.</param>
/// <param name="OffAction">Sent instead of <paramref name="Action"/> while the function is on. The viewer says whether it is (<see cref="WidgetPressRequest.On"/>).</param>
public sealed record ScAction(string Action, int? HoldMs = null, ActionConfirm? Confirm = null, string? OffAction = null) : InputAction
{
    /// <summary>The one to send: <see cref="OffAction"/> when the function is on and there is one.</summary>
    public ScAction For(bool on) => on && OffAction is not null ? this with { Action = OffAction, OffAction = null } : this;
}

/// <summary>A guard against pressing a button by accident.</summary>
/// <param name="Mode"><see cref="Hold"/>: keep it held for <paramref name="Ms"/>; <see cref="Tap"/>: tap again within <paramref name="Ms"/>.</param>
public sealed record ActionConfirm(string Mode, int? Ms = null)
{
    public const string Hold = "hold";
    public const string Tap = "tap";
}

public sealed record KeyCombo(IReadOnlyList<string>? Modifiers, string Key);

/// <summary>A button pressed in the viewer: an id chosen by the viewer (to pair the press with its release) and which button.</summary>
/// <param name="Part">Which control of the widget, for one with several (a rocker's switches).</param>
/// <param name="On">Whether the button shows its function as on, for one that then does something else (<see cref="ScAction.OffAction"/>).</param>
public sealed record WidgetPressRequest(string PressId, string? LayoutId, string? WidgetId, int Part = 0, bool On = false);

/// <summary>A press from a script: an id it chose (to pair the press with its release) and the action itself.</summary>
public sealed record PressRequest(string PressId, InputAction? Action);

/// <summary>A key combo with its scan codes looked up.</summary>
public sealed record ResolvedCombo(IReadOnlyList<ScanCode> Modifiers, ScanCode Key)
{
    public override string ToString() => string.Join("+", [.. Modifiers.Select(m => m.ToString()), Key.ToString()]);
}

/// <summary>An action that was checked and whose keys were looked up, ready to run.</summary>
public abstract record ResolvedAction;

public sealed record ResolvedTap(ResolvedCombo Keys, int DurationMs) : ResolvedAction;

public sealed record ResolvedHold(ResolvedCombo Keys) : ResolvedAction;

public sealed record ResolvedLongPress(ResolvedCombo Tap, ResolvedCombo Long, int ThresholdMs) : ResolvedAction;

public sealed record ResolvedSequence(IReadOnlyList<ResolvedStep> Steps) : ResolvedAction
{
    /// <summary>A step presses a key, so the game has to be in front.</summary>
    public bool PressesKeys => Steps.Any(s => s.Keys is not null);

    /// <summary>A step triggers a game action, whose answer comes later.</summary>
    public bool TriggersActions => Steps.Any(s => s.Action is not null);
}

/// <summary>Exactly one of <paramref name="Keys"/> and <paramref name="Action"/> is set.</summary>
public sealed record ResolvedStep(ResolvedCombo? Keys, ResolvedGameAction? Action, int DelayMs);

/// <summary>A game action that was checked, with its defaults filled in.</summary>
public sealed record ResolvedGameAction(string Name, int? HoldMs, ActionConfirm? Confirm, int ConfirmMs);

/// <summary>An action that can't be run, with a message for the viewer.</summary>
public sealed class InvalidInputActionException(string message) : Exception(message);

public static class InputLimits
{
    /// <summary>Every key stays down at least this long, so the game registers it.</summary>
    public const int MinHoldMs = 40;

    public const int MaxModifiers = 3;
    public const int MaxTapMs = 5000;
    public const int MinThresholdMs = 100;
    public const int MaxThresholdMs = 5000;
    public const int MaxSequenceSteps = 32;
    public const int MaxStepDelayMs = 10_000;

    /// <summary>Presses one viewer can have running at a time: more than fingers and running sequences need.</summary>
    public const int MaxPressesPerOwner = 32;

    public const int MaxActionNameLength = 64;
    public const int MaxActionHoldMs = 5000;
    public const int MinConfirmMs = 300;
    public const int MaxConfirmMs = 10_000;
    /// <summary>When the layout sets no time, as in <c>web/src/layout/gameAction.ts</c>.</summary>
    public const int DefaultConfirmHoldMs = 1000;
    public const int DefaultConfirmTapMs = 3000;

    /// <summary>Checks a game action. Whether the game knows it is for the game to say: builds differ.</summary>
    /// <exception cref="InvalidInputActionException">The action is malformed.</exception>
    public static ResolvedGameAction Resolve(ScAction action)
    {
        CheckName(action.Action);
        if (action.OffAction is { } off) CheckName(off);
        int? holdMs = action.HoldMs is { } hold ? Range(hold, 1, MaxActionHoldMs, "holdMs") : null;
        var confirmMs = action.Confirm switch
        {
            null => 0,
            { Mode: ActionConfirm.Hold } c => Range(c.Ms ?? DefaultConfirmHoldMs, MinConfirmMs, MaxConfirmMs, "confirm.ms"),
            { Mode: ActionConfirm.Tap } c => Range(c.Ms ?? DefaultConfirmTapMs, MinConfirmMs, MaxConfirmMs, "confirm.ms"),
            _ => throw new InvalidInputActionException("confirm.mode must be \"hold\" or \"tap\"."),
        };
        return new ResolvedGameAction(action.Action, holdMs, action.Confirm, confirmMs);
    }

    private static void CheckName(string? name)
    {
        if (string.IsNullOrEmpty(name)) throw new InvalidInputActionException("No Star Citizen action is set.");
        if (name.Length > MaxActionNameLength || !name.All(c => char.IsAsciiLetterOrDigit(c) || c == '_'))
        {
            throw new InvalidInputActionException("The Star Citizen action's name isn't valid.");
        }
    }

    /// <summary>Checks a key action against the limits above and looks up its keys.</summary>
    /// <exception cref="InvalidInputActionException">The action is malformed, or not a key action.</exception>
    public static ResolvedAction Resolve(InputAction? action) => action switch
    {
        null => throw new InvalidInputActionException("The press has no action."),
        TapAction tap => new ResolvedTap(
            Combo(tap.Keys),
            Math.Max(MinHoldMs, Range(tap.DurationMs ?? MinHoldMs, 0, MaxTapMs, "durationMs"))),
        HoldAction hold => new ResolvedHold(Combo(hold.Keys)),
        LongPressAction lp => new ResolvedLongPress(Combo(lp.Tap), Combo(lp.Long), Range(lp.ThresholdMs, MinThresholdMs, MaxThresholdMs, "thresholdMs")),
        SequenceAction seq => Sequence(seq),
        ScAction => throw new InvalidInputActionException("A Star Citizen action has no keys to press."),
        _ => throw new InvalidInputActionException("Unknown action."),
    };

    private static ResolvedSequence Sequence(SequenceAction seq)
    {
        if (seq.Steps is not { Count: > 0 } steps) throw new InvalidInputActionException("A sequence needs at least one step.");
        if (steps.Count > MaxSequenceSteps) throw new InvalidInputActionException($"A sequence can have at most {MaxSequenceSteps} steps.");
        return new ResolvedSequence([.. steps.Select(Step)]);
    }

    private static ResolvedStep Step(SequenceStep? step)
    {
        if (step is null) throw new InvalidInputActionException("A sequence step is empty.");
        var delay = Range(step.DelayMs, 0, MaxStepDelayMs, "delayMs");
        if (step.Action is null) return new ResolvedStep(Combo(step.Keys), null, delay);
        if (step.Keys is not null) throw new InvalidInputActionException("A sequence step has either keys or an action, not both.");
        return new ResolvedStep(null, Resolve(new ScAction(step.Action, step.HoldMs)), delay);
    }

    private static ResolvedCombo Combo(KeyCombo? combo)
    {
        if (combo is null || string.IsNullOrWhiteSpace(combo.Key)) throw new InvalidInputActionException("No key is set.");
        var modifiers = combo.Modifiers ?? [];
        if (modifiers.Count > MaxModifiers) throw new InvalidInputActionException($"At most {MaxModifiers} modifiers are allowed.");
        var codes = new List<ScanCode>();
        foreach (var name in modifiers)
        {
            if (name is null || !KeyNames.Modifiers.Contains(name) || !KeyNames.TryGet(name, out var code))
            {
                throw new InvalidInputActionException($"Unknown modifier \"{name}\".");
            }
            if (!codes.Contains(code)) codes.Add(code);
        }
        if (!KeyNames.TryGet(combo.Key, out var key)) throw new InvalidInputActionException($"Unknown key \"{combo.Key}\".");
        codes.Remove(key); // "lalt" as both modifier and key: press it once
        return new ResolvedCombo(codes, key);
    }

    private static int Range(int value, int min, int max, string name) =>
        value < min || value > max ? throw new InvalidInputActionException($"{name} must be between {min} and {max}.") : value;
}
