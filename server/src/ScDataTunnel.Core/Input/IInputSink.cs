namespace ScDataTunnel.Core.Input;

/// <summary>
/// Sends simulated key presses to the OS (docs/PLAN.md 2.7). Windows uses <c>SendInput</c>,
/// Linux will use <c>/dev/uinput</c>. Implementations track held keys so
/// <see cref="ReleaseAll"/> can lift them, e.g. when a viewer disconnects.
/// </summary>
public interface IInputSink
{
    /// <summary>False when this platform can't send input; calls are then ignored.</summary>
    bool IsSupported { get; }

    /// <summary>Keys currently held down, in press order.</summary>
    IReadOnlyList<ScanCode> Held { get; }

    void KeyDown(ScanCode key);

    void KeyUp(ScanCode key);

    /// <summary>Releases every held key, the most recently pressed first.</summary>
    void ReleaseAll();
}
