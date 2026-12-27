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

/// <summary>Taps each step in order, waiting its <see cref="SequenceStep.DelayMs"/> first.</summary>
public sealed record SequenceAction(IReadOnlyList<SequenceStep> Steps) : InputAction;

public sealed record SequenceStep(KeyCombo Keys, int DelayMs);

/// <summary>A Star Citizen action, resolved from the keybinds when sent (not built yet).</summary>
public sealed record ScAction(string Action) : InputAction;

public sealed record KeyCombo(IReadOnlyList<string>? Modifiers, string Key);

/// <summary>A button pressed in the viewer: an id chosen by the viewer (to pair the press with its release) and which button.</summary>
/// <param name="Part">Which control of the widget, for one with several (a rocker's switches).</param>
public sealed record WidgetPressRequest(string PressId, string? LayoutId, string? WidgetId, int Part = 0);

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

public sealed record ResolvedSequence(IReadOnlyList<(ResolvedCombo Keys, int DelayMs)> Steps) : ResolvedAction;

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

    /// <summary>Checks the action against the limits above and looks up its keys.</summary>
    /// <exception cref="InvalidInputActionException">The action is malformed or not supported yet.</exception>
    public static ResolvedAction Resolve(InputAction? action) => action switch
    {
        null => throw new InvalidInputActionException("The press has no action."),
        TapAction tap => new ResolvedTap(
            Combo(tap.Keys),
            Math.Max(MinHoldMs, Range(tap.DurationMs ?? MinHoldMs, 0, MaxTapMs, "durationMs"))),
        HoldAction hold => new ResolvedHold(Combo(hold.Keys)),
        LongPressAction lp => new ResolvedLongPress(Combo(lp.Tap), Combo(lp.Long), Range(lp.ThresholdMs, MinThresholdMs, MaxThresholdMs, "thresholdMs")),
        SequenceAction seq => Sequence(seq),
        ScAction => throw new InvalidInputActionException("Star Citizen actions (keybinds) aren't supported yet; use a key instead."),
        _ => throw new InvalidInputActionException("Unknown action."),
    };

    private static ResolvedSequence Sequence(SequenceAction seq)
    {
        if (seq.Steps is not { Count: > 0 } steps) throw new InvalidInputActionException("A sequence needs at least one step.");
        if (steps.Count > MaxSequenceSteps) throw new InvalidInputActionException($"A sequence can have at most {MaxSequenceSteps} steps.");
        return new ResolvedSequence([.. steps.Select(s => s is null
            ? throw new InvalidInputActionException("A sequence step is empty.")
            : (Combo(s.Keys), Range(s.DelayMs, 0, MaxStepDelayMs, "delayMs")))]);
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
