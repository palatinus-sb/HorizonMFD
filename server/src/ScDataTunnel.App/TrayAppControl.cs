using System.Runtime.Versioning;
using ScDataTunnel.Core;

namespace ScDataTunnel.App;

/// <summary>The settings page's *Restart now* (done by the tray, <see cref="TrayApp.RequestRestart"/>) and *Open folder*.</summary>
[SupportedOSPlatform("windows")]
internal sealed class TrayAppControl : IAppControl
{
    public bool CanRestart => TrayApp.CanRestartNow;

    public void RequestRestart()
    {
        if (!TrayApp.CanRestartNow) throw new InvalidOperationException("The tray isn't running.");
        TrayApp.RequestRestart();
    }

    public bool CanOpenFolder => true;

    public void OpenFolder(string path)
    {
        Directory.CreateDirectory(path);
        TrayApp.OpenShell(path);
    }
}
