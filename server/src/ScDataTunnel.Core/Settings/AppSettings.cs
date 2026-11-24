namespace ScDataTunnel.Core.Settings;

/// <summary>User settings, stored as JSON in the app data folder (see <see cref="SettingsLoader"/>).</summary>
public sealed record AppSettings
{
    /// <summary>Game telemetry server. LIVE listens on 2942, PTU commonly uses 50051.</summary>
    public string GrpcAddress { get; init; } = "127.0.0.1:2942";

    /// <summary>Use 0.0.0.0 to expose on the LAN.</summary>
    public string HttpHost { get; init; } = "127.0.0.1";

    public int HttpPort { get; init; } = 3000;

    /// <summary>Number of recent events kept in memory.</summary>
    public int EventsBuffer { get; init; } = 100;

    /// <summary>
    /// Built debug page (output of <c>vite build</c>). Relative paths resolve against the app's
    /// base directory first, then the working directory.
    /// </summary>
    public string WebDir { get; init; } = "dist/web";
}
