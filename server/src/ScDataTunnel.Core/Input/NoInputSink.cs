namespace ScDataTunnel.Core.Input;

/// <summary>For platforms without an input implementation yet: tracks keys but sends nothing.</summary>
public sealed class NoInputSink : InputSinkBase
{
    public override bool IsSupported => false;

    protected override void Send(ScanCode key, bool up)
    {
    }
}
