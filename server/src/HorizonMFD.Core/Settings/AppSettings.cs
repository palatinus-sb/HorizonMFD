namespace HorizonMFD.Core.Settings;

/// <summary>User settings, stored as JSON in the app data folder (see <see cref="SettingsLoader"/>).</summary>
public sealed record AppSettings
{
    public const string Auto = "auto";

    /// <summary>Written into new files. Files from earlier builds have no version (see <see cref="SettingsLoader.Migrate"/>).</summary>
    public const int CurrentVersion = 3;

    /// <summary>
    /// The web server's port. Not 3000 (React/Node dev servers), 5173 (Vite), 8080 and friends, nor the
    /// game's telemetry ports (2942, 50051); in a range IANA leaves unassigned, and below the
    /// ephemeral ranges of Windows (49152+) and Linux (32768+).
    /// </summary>
    public const int DefaultHttpPort = 29100;

    /// <summary>The default before settings version 3.</summary>
    public const int OldHttpPort = 3000;

    /// <summary>The settings file format, for upgrading files written by earlier builds.</summary>
    public int SettingsVersion { get; init; } = CurrentVersion;

    /// <summary>
    /// Game telemetry server as <c>host:port</c>, or <c>auto</c>: 127.0.0.1 with the port from the
    /// active channel's <c>user.cfg</c>, else LIVE 2942 / other channels 50051.
    /// </summary>
    public string GrpcAddress { get; init; } = Auto;

    /// <summary><c>auto</c> (the running game's channel, else LIVE) or a channel such as <c>PTU</c>.</summary>
    public string Channel { get; init; } = Auto;

    /// <summary>The <c>StarCitizen</c> folder holding LIVE, PTU, …; null to detect it.</summary>
    public string? GameDir { get; init; }

    /// <summary>
    /// The address the web server listens on. <c>0.0.0.0</c> (the default) also serves the LAN, where
    /// devices must pair first; <c>127.0.0.1</c> keeps it on this PC.
    /// </summary>
    public string HttpHost { get; init; } = "0.0.0.0";

    public int HttpPort { get; init; } = DefaultHttpPort;

    /// <summary>Number of recent events kept in memory.</summary>
    public int EventsBuffer { get; init; } = 100;

    /// <summary>
    /// Channel (<c>LIVE</c>, <c>PTU</c>, …) → which protos decode its telemetry: <c>auto</c>,
    /// <c>reflection</c>, <c>exe</c> or <c>bundled</c> (see <see cref="Protos.ProtoSourceMode"/>).
    /// Channels not listed use <c>auto</c>.
    /// </summary>
    public Protos.ProtoSourceMap ProtoSources { get; init; } = [];

    /// <summary>
    /// Built debug page (output of <c>vite build</c>). Relative paths resolve against the app's
    /// base directory first, then the working directory.
    /// </summary>
    public string WebDir { get; init; } = "dist/web";

    /// <summary>
    /// When a button is pressed while another window has focus, try to bring Star Citizen to the
    /// front first instead of dropping the press. Off by default: Windows often refuses, and it
    /// pulls the game over whatever the user was doing.
    /// </summary>
    public bool BringGameToFront { get; init; }

    /// <summary>
    /// Send key presses even when Star Citizen isn't the active window: they go to whichever window
    /// is in front. Off by default. Only the focus check is skipped; the game must still run, and
    /// the administrator (UIPI) check still applies.
    /// </summary>
    public bool SendWhenNotFocused { get; init; }

    /// <summary>
    /// Refuse keys that act on Windows instead of the game (<see cref="Input.SystemKeys"/>): power,
    /// sleep, the Windows keys and Ctrl+Esc. On by default, since a paired device can ask for any key.
    /// </summary>
    public bool BlockSystemKeys { get; init; } = true;

    /// <summary>Check GitHub Releases for updates (installed copies only; dev builds never update).</summary>
    public bool CheckForUpdates { get; init; } = true;

    /// <summary>Which versions the updater installs: <c>auto</c>, <c>release</c> or <c>prerelease</c> (see <see cref="UpdateChannels"/>).</summary>
    public string UpdateChannel { get; init; } = UpdateChannels.Auto;

    /// <summary>
    /// A Windows notification when the tray app starts, so a launch shows it worked (never when it
    /// starts with Windows). Only read at launch.
    /// </summary>
    public bool NotifyOnStart { get; init; } = true;
}
