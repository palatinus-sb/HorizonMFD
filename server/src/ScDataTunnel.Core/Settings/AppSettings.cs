namespace ScDataTunnel.Core.Settings;

/// <summary>User settings, stored as JSON in the app data folder (see <see cref="SettingsLoader"/>).</summary>
public sealed record AppSettings
{
    public const string Auto = "auto";

    /// <summary>
    /// Game telemetry server as <c>host:port</c>, or <c>auto</c>: 127.0.0.1 with the port from the
    /// active channel's <c>user.cfg</c>, else LIVE 2942 / other channels 50051.
    /// </summary>
    public string GrpcAddress { get; init; } = Auto;

    /// <summary><c>auto</c> (the running game's channel, else LIVE) or a channel such as <c>PTU</c>.</summary>
    public string Channel { get; init; } = Auto;

    /// <summary>The <c>StarCitizen</c> folder holding LIVE, PTU, …; null to detect it.</summary>
    public string? GameDir { get; init; }

    /// <summary>Use 0.0.0.0 to expose on the LAN.</summary>
    public string HttpHost { get; init; } = "127.0.0.1";

    public int HttpPort { get; init; } = 3000;

    /// <summary>Number of recent events kept in memory.</summary>
    public int EventsBuffer { get; init; } = 100;

    /// <summary>Game builds per channel kept in the proto cache.</summary>
    public int ProtoCacheBuilds { get; init; } = 3;

    /// <summary>
    /// Built debug page (output of <c>vite build</c>). Relative paths resolve against the app's
    /// base directory first, then the working directory.
    /// </summary>
    public string WebDir { get; init; } = "dist/web";

    /// <summary>Check GitHub Releases for updates (installed copies only; dev builds never update).</summary>
    public bool CheckForUpdates { get; init; } = true;
}
