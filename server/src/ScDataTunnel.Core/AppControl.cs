namespace ScDataTunnel.Core;

/// <summary>
/// What the web pages may ask of the app itself: the settings page's *Restart now*. The tray app
/// provides it; headless runs and tests have <see cref="NoAppControl"/>.
/// </summary>
public interface IAppControl
{
    /// <summary>Whether <see cref="RequestRestart"/> works (running as the installed exe, with the tray).</summary>
    bool CanRestart { get; }

    /// <summary>Restarts like the tray's *Restart sc-data-tunnel*. Returns at once; the restart follows.</summary>
    void RequestRestart();
}

public sealed class NoAppControl : IAppControl
{
    public bool CanRestart => false;

    public void RequestRestart() => throw new InvalidOperationException("This copy of sc-data-tunnel can't restart itself.");
}
