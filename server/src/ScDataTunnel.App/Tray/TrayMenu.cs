namespace ScDataTunnel.App.Tray;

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
/// <param name="PendingVersion">A downloaded update, ready to apply on restart.</param>
/// <param name="CanRestart">Running as our own exe, so it can start itself again.</param>
internal sealed record TrayMenuState(
    string Version,
    string StatusLine,
    bool? Autostart,
    string? UpdateStatus,
    string? PendingVersion,
    bool CanRestart);

/// <summary>What the menu items do.</summary>
internal sealed record TrayMenuActions(
    Action Open,
    Action OpenEditor,
    Action OpenViewer,
    Action OpenSettings,
    Action OpenDebug,
    Action OpenSetup,
    Action CopyAddress,
    Action PairDevice,
    Action OpenLogs,
    Action ToggleAutostart,
    Action CheckForUpdates,
    Action ApplyUpdate,
    Action Restart,
    Action Exit);

internal static class TrayMenu
{
    public static IReadOnlyList<TrayMenuItem> Build(TrayMenuState state, TrayMenuActions actions)
    {
        var items = new List<TrayMenuItem>
        {
            new($"sc-data-tunnel {state.Version}", Enabled: false),
            new(state.StatusLine, Enabled: false),
            TrayMenuItem.Separator,
            new("Open sc-data-tunnel", actions.Open, IsDefault: true),
            new("Open editor", actions.OpenEditor),
            new("Open viewer", actions.OpenViewer),
            new("Settings…", actions.OpenSettings),
            new("Open debug page", actions.OpenDebug),
            new("Setup / diagnostics", actions.OpenSetup),
            new("Copy page address", actions.CopyAddress),
            new("Pair a device…", actions.PairDevice),
            TrayMenuItem.Separator,
            new("Open log folder", actions.OpenLogs),
        };
        if (state.Autostart is { } autostart) items.Add(new("Start with Windows", actions.ToggleAutostart, Checked: autostart));
        if (state.UpdateStatus is { } updateStatus)
        {
            items.Add(TrayMenuItem.Separator);
            items.Add(new(updateStatus, actions.CheckForUpdates));
            if (state.PendingVersion is { } pending) items.Add(new($"Restart to update to {pending}", actions.ApplyUpdate));
        }
        items.Add(TrayMenuItem.Separator);
        if (state.CanRestart) items.Add(new("Restart sc-data-tunnel", actions.Restart));
        items.Add(new("Exit", actions.Exit));
        return items;
    }
}
