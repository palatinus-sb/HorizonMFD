namespace ScDataTunnel.Core.Game;

/// <summary>
/// Which process owns the foreground window (docs/PLAN.md 2.10, "Focus"). Only reads window
/// information; never touches the game process.
/// </summary>
public interface IFocusProbe : IDisposable
{
    /// <summary>False where focus can't be seen (e.g. Wayland); the focus guard is then off.</summary>
    bool IsSupported { get; }

    /// <summary>The process id behind the foreground window, or null when there is none.</summary>
    int? ForegroundPid();

    /// <summary>Tries to bring the process's main window to the front. Windows may refuse.</summary>
    bool TryBringToFront(int pid);

    /// <summary>Starts watching for focus changes (<see cref="ForegroundChanged"/>).</summary>
    void Start();

    /// <summary>Raised on a background thread whenever another window comes to the front.</summary>
    event Action? ForegroundChanged;
}

/// <summary>For platforms without focus detection.</summary>
public sealed class NoFocusProbe : IFocusProbe
{
    public bool IsSupported => false;

    public int? ForegroundPid() => null;

    public bool TryBringToFront(int pid) => false;

    public void Start()
    {
    }

    public event Action? ForegroundChanged
    {
        add { }
        remove { }
    }

    public void Dispose()
    {
    }
}
