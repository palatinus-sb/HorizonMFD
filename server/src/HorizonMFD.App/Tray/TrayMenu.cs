using HorizonMFD.Core;

namespace HorizonMFD.App.Tray;

/// <summary>One line of the tray menu. Greyed out when it has no action or isn't enabled.</summary>
internal sealed record TrayMenuItem(string Text, Action? OnClick = null, bool Enabled = true, bool Checked = false, bool IsDefault = false)
{
    public static readonly TrayMenuItem Separator = new("-") { IsSeparator = true };

    public bool IsSeparator { get; private init; }
}

/// <summary>What the menu shows, read when it opens.</summary>
/// <param name="StatusLine">e.g. "Receiving telemetry · LIVE 4.10.0 (13220821)".</param>
/// <param name="Autostart">null when "Start with Windows" isn't available (e.g. a dev run through dotnet.exe).</param>
/// <param name="UpdateStatus">Text of the "Check for updates" item; null when updates are off (not installed).</param>
/// <param name="Ready">A downloaded version, installed by a restart.</param>
/// <param name="CanRestart">Running as our own exe, so it can start itself again.</param>
internal sealed record TrayMenuState(
    string Version,
    string StatusLine,
    bool? Autostart,
    string? UpdateStatus,
    ReadyUpdate? Ready,
    bool CanRestart);

/// <summary>What the menu items do.</summary>
internal sealed record TrayMenuActions(
    Action Open,
    Action OpenEditor,
    Action PairDevice,
    Action OpenSettings,
    Action OpenLogs,
    Action ToggleAutostart,
    Action CheckForUpdates,
    Action ApplyUpdate,
    Action Restart,
    Action Exit);

/// <summary>
/// Only ways in and what must work without the web UI: once a page is open, its header links to
/// every other page (viewer, debug, setup), so those need no item here.
/// </summary>
internal static class TrayMenu
{
    public static IReadOnlyList<TrayMenuItem> Build(TrayMenuState state, TrayMenuActions actions)
    {
        var items = new List<TrayMenuItem>
        {
            new($"HorizonMFD {state.Version}", Enabled: false),
            new(state.StatusLine, Enabled: false),
            TrayMenuItem.Separator,
            new("Open HorizonMFD", actions.Open, IsDefault: true),
            new("Open editor", actions.OpenEditor),
            new("Pair a device…", actions.PairDevice),
            new("Settings…", actions.OpenSettings),
            TrayMenuItem.Separator,
            new("Open log folder", actions.OpenLogs),
        };
        if (state.Autostart is { } autostart) items.Add(new("Start with Windows", actions.ToggleAutostart, Checked: autostart));
        if (state.UpdateStatus is { } updateStatus)
        {
            items.Add(TrayMenuItem.Separator);
            items.Add(new(updateStatus, actions.CheckForUpdates));
            if (state.Ready is { } ready)
            {
                // The settings page's button says the same (UpdatesCard.tsx).
                items.Add(new($"Restart to {(ready.Older ? "go back" : "update")} to {ready.Version}", actions.ApplyUpdate));
            }
        }
        items.Add(TrayMenuItem.Separator);
        if (state.CanRestart) items.Add(new("Restart HorizonMFD", actions.Restart));
        items.Add(new("Exit", actions.Exit));
        return items;
    }
}
