namespace HorizonMFD.Core.Input;

/// <summary>
/// The keys that act on Windows rather than on the game: power, sleep, wake and the Windows keys, and
/// Ctrl+Esc, which opens Start like the Windows key does. They aren't sent while
/// <c>blockSystemKeys</c> is on. Compares scan codes, so a raw name (<c>sc_01</c>) counts like the
/// key's own (<c>escape</c>). The editor marks the same keys (web/src/editor/scanCodes.ts, sendsSystemKey).
/// </summary>
public static class SystemKeys
{
    private static readonly HashSet<ScanCode> Always =
    [
        new(0x5B, Extended: true), // left Windows
        new(0x5C, Extended: true), // right Windows
        new(0x5E, Extended: true), // power
        new(0x5F, Extended: true), // sleep
        new(0x63, Extended: true), // wake
    ];

    private static readonly ScanCode Escape = new(0x01);
    private static readonly ScanCode[] Ctrl = [new(0x1D), new(0x1D, Extended: true)];

    /// <summary>Whether pressing <paramref name="key"/> while <paramref name="held"/> are down acts on Windows.</summary>
    public static bool Blocks(ScanCode key, IEnumerable<ScanCode> held) =>
        Always.Contains(key) || (key == Escape && held.Any(Ctrl.Contains));

    /// <summary>Whether any part of the action does: every step of a sequence, and both halves of a long press.</summary>
    public static bool Blocks(ResolvedAction action) => action switch
    {
        ResolvedTap tap => Blocks(tap.Keys),
        ResolvedHold hold => Blocks(hold.Keys),
        ResolvedLongPress lp => Blocks(lp.Tap) || Blocks(lp.Long),
        ResolvedSequence seq => seq.Steps.Any(s => s.Keys is { } keys && Blocks(keys)),
        _ => false,
    };

    private static bool Blocks(ResolvedCombo combo) => Blocks(combo.Key, combo.Modifiers);
}
