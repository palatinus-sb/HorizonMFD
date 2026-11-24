namespace ScDataTunnel.Core.Input;

/// <summary>
/// A keyboard scan code (set 1, as used by <c>SendInput</c> with <c>KEYEVENTF_SCANCODE</c>).
/// <paramref name="Extended"/> marks the <c>E0</c>-prefixed keys (right Ctrl/Alt, arrows, numpad Enter, …).
/// </summary>
public readonly record struct ScanCode(ushort Code, bool Extended = false)
{
    public override string ToString() => Extended ? $"E0 {Code:X2}" : $"{Code:X2}";
}
