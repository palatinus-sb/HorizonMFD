using System.Collections.Frozen;

namespace ScDataTunnel.Core.Input;

/// <summary>
/// Star Citizen's keyboard key names (the part after <c>kb1_</c> in <c>actionmaps.xml</c>, e.g.
/// <c>n</c>, <c>np_1</c>, <c>f1</c>, <c>lalt</c>) mapped to set-1 scan codes for <c>SendInput</c>.
/// Layouts use the same names, so phase 7 (keybinds) can reuse this table.
/// </summary>
public static class KeyNames
{
    private static readonly FrozenDictionary<string, ScanCode> Codes = Build().ToFrozenDictionary(StringComparer.OrdinalIgnoreCase);

    /// <summary>The modifier names a <c>KeyCombo</c> may list.</summary>
    public static readonly IReadOnlySet<string> Modifiers =
        new HashSet<string>(["lctrl", "rctrl", "lalt", "ralt", "lshift", "rshift"], StringComparer.OrdinalIgnoreCase);

    public static IEnumerable<string> All => Codes.Keys;

    public static bool TryGet(string name, out ScanCode code) => Codes.TryGetValue(name.Trim(), out code);

    private static IEnumerable<KeyValuePair<string, ScanCode>> Build()
    {
        KeyValuePair<string, ScanCode> K(string name, ushort code, bool extended = false) => new(name, new ScanCode(code, extended));

        // Letters, by keyboard row (US layout positions; scan codes are layout-independent).
        const string row1 = "qwertyuiop", row2 = "asdfghjkl", row3 = "zxcvbnm";
        for (var i = 0; i < row1.Length; i++) yield return K(row1[i].ToString(), (ushort)(0x10 + i));
        for (var i = 0; i < row2.Length; i++) yield return K(row2[i].ToString(), (ushort)(0x1E + i));
        for (var i = 0; i < row3.Length; i++) yield return K(row3[i].ToString(), (ushort)(0x2C + i));

        // Number row: 1–9 are 02–0A, 0 is 0B.
        for (var i = 1; i <= 9; i++) yield return K(i.ToString(), (ushort)(0x01 + i));
        yield return K("0", 0x0B);

        // Function keys.
        for (var i = 1; i <= 10; i++) yield return K($"f{i}", (ushort)(0x3A + i));
        yield return K("f11", 0x57);
        yield return K("f12", 0x58);
        for (var i = 13; i <= 23; i++) yield return K($"f{i}", (ushort)(0x64 + i - 13));
        yield return K("f24", 0x76);

        // Numpad.
        yield return K("np_7", 0x47);
        yield return K("np_8", 0x48);
        yield return K("np_9", 0x49);
        yield return K("np_4", 0x4B);
        yield return K("np_5", 0x4C);
        yield return K("np_6", 0x4D);
        yield return K("np_1", 0x4F);
        yield return K("np_2", 0x50);
        yield return K("np_3", 0x51);
        yield return K("np_0", 0x52);
        yield return K("np_period", 0x53);
        yield return K("np_add", 0x4E);
        yield return K("np_subtract", 0x4A);
        yield return K("np_multiply", 0x37);
        yield return K("np_divide", 0x35, extended: true);
        yield return K("np_enter", 0x1C, extended: true);
        yield return K("numlock", 0x45);

        // Modifiers.
        yield return K("lctrl", 0x1D);
        yield return K("rctrl", 0x1D, extended: true);
        yield return K("lalt", 0x38);
        yield return K("ralt", 0x38, extended: true);
        yield return K("lshift", 0x2A);
        yield return K("rshift", 0x36);

        // Editing and whitespace.
        yield return K("escape", 0x01);
        yield return K("backspace", 0x0E);
        yield return K("tab", 0x0F);
        yield return K("enter", 0x1C);
        yield return K("space", 0x39);
        yield return K("capslock", 0x3A);
        yield return K("scrolllock", 0x46);
        yield return K("print", 0x37, extended: true);

        // Navigation block (extended).
        yield return K("insert", 0x52, extended: true);
        yield return K("delete", 0x53, extended: true);
        yield return K("home", 0x47, extended: true);
        yield return K("end", 0x4F, extended: true);
        yield return K("pgup", 0x49, extended: true);
        yield return K("pgdn", 0x51, extended: true);
        yield return K("up", 0x48, extended: true);
        yield return K("down", 0x50, extended: true);
        yield return K("left", 0x4B, extended: true);
        yield return K("right", 0x4D, extended: true);

        // Punctuation.
        yield return K("minus", 0x0C);
        yield return K("equals", 0x0D);
        yield return K("lbracket", 0x1A);
        yield return K("rbracket", 0x1B);
        yield return K("semicolon", 0x27);
        yield return K("apostrophe", 0x28);
        yield return K("grave", 0x29);
        yield return K("backslash", 0x2B);
        yield return K("comma", 0x33);
        yield return K("period", 0x34);
        yield return K("slash", 0x35);
    }
}
