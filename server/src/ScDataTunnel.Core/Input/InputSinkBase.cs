namespace ScDataTunnel.Core.Input;

/// <summary>Held-key bookkeeping shared by the platform sinks.</summary>
public abstract class InputSinkBase : IInputSink
{
    private readonly object _lock = new();
    private readonly List<ScanCode> _held = [];

    public virtual bool IsSupported => true;

    public IReadOnlyList<ScanCode> Held
    {
        get { lock (_lock) return _held.ToArray(); }
    }

    /// <summary>A key already held is not pressed again (no auto-repeat).</summary>
    public void KeyDown(ScanCode key)
    {
        lock (_lock)
        {
            if (_held.Contains(key)) return;
            Send(key, up: false);
            _held.Add(key);
        }
    }

    /// <summary>Sent even when the key isn't tracked as held: an extra key-up never hurts.</summary>
    public void KeyUp(ScanCode key)
    {
        lock (_lock)
        {
            _held.Remove(key);
            Send(key, up: true);
        }
    }

    public void ReleaseAll()
    {
        lock (_lock)
        {
            for (var i = _held.Count - 1; i >= 0; i--)
            {
                var key = _held[i];
                _held.RemoveAt(i);
                Send(key, up: true);
            }
        }
    }

    /// <summary>Sends one key event. Called under the sink's lock, so events keep their order.</summary>
    protected abstract void Send(ScanCode key, bool up);
}
