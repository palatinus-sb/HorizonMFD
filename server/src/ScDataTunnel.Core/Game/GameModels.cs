using System.Text.Json;

namespace ScDataTunnel.Core.Game;

/// <summary>Contents of a channel's <c>build_manifest.id</c>, written by the RSI Launcher.</summary>
public sealed record BuildManifest(string? Branch, string? BuildId, string? Changelist, string? Version, string? Tag)
{
    public const string FileName = "build_manifest.id";

    /// <summary>Parses <c>{ "Data": { "Branch", "BuildId", "RequestedP4ChangeNum", "Version", "Tag", … } }</c>.</summary>
    public static BuildManifest? Parse(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { AllowTrailingCommas = true });
            if (doc.RootElement.ValueKind != JsonValueKind.Object
                || !doc.RootElement.TryGetProperty("Data", out var data)
                || data.ValueKind != JsonValueKind.Object)
            {
                return null;
            }
            string? Get(string name) =>
                data.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s : null;
            return new BuildManifest(Get("Branch"), Get("BuildId"), Get("RequestedP4ChangeNum"), Get("Version"), Get("Tag"));
        }
        // InvalidOperationException: text that isn't valid Unicode.
        catch (Exception ex) when (ex is JsonException or InvalidOperationException)
        {
            return null;
        }
    }

    public static BuildManifest? TryRead(string channelDir)
    {
        var path = Path.Combine(channelDir, FileName);
        try
        {
            return File.Exists(path) ? Parse(ReadShared(path)) : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    internal static string ReadShared(string path)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}

/// <summary>One installed channel (LIVE, PTU, …).</summary>
public sealed record GameInstall(string Channel, string Dir, string ExePath, BuildManifest? Manifest, int? GrpcPort)
{
    /// <summary>
    /// Identifies the build for the proto cache: the manifest's BuildId, else the exe's size and
    /// modification time.
    /// </summary>
    public string BuildKey()
    {
        if (Manifest?.BuildId is { } id) return id;
        var info = new FileInfo(ExePath);
        return info.Exists ? $"{info.Length}-{info.LastWriteTimeUtc:yyyyMMddHHmmss}" : "unknown";
    }
}

/// <summary>A running <c>StarCitizen.exe</c>.</summary>
/// <param name="Elevated">Runs as administrator; null when unknown. Input from a non-elevated app is then blocked (UIPI).</param>
public sealed record RunningGame(int Pid, string? ExePath, string? Channel, DateTimeOffset? StartedAt = null, bool? Elevated = null);

/// <summary>What the app knows about the game right now.</summary>
/// <param name="Session">The running session's <c>Game.log</c> header, once read; null when not running.</param>
public sealed record GameState(IReadOnlyList<GameInstall> Installs, RunningGame? Running, GameInstall? Active, GameLogHeader? Session = null)
{
    public static readonly GameState Empty = new([], null, null);

    /// <summary>
    /// True when the launcher patched the active channel after the running session started: the
    /// files on disk (manifest, exe) are a newer build than the one being played.
    /// </summary>
    public bool PatchedSinceLaunch =>
        Session?.Changelist is { } session && Active?.Manifest?.Changelist is { } installed && session != installed;
}

/// <summary>The <c>game</c> block of <c>/status</c>.</summary>
public sealed record GameStatus
{
    public bool Running { get; init; }
    public int? Pid { get; init; }
    public string? Channel { get; init; }
    public string? Branch { get; init; }
    public string? Version { get; init; }
    public string? BuildId { get; init; }
    public string? Changelist { get; init; }

    /// <summary>Version of the running session, from its <c>Game.log</c> header.</summary>
    public string? SessionVersion { get; init; }

    /// <summary>Changelist of the running session, from its <c>Game.log</c> header.</summary>
    public string? SessionChangelist { get; init; }

    /// <summary>The installed build (fields above) is newer than the running session: restart the game to update.</summary>
    public bool PatchedSinceLaunch { get; init; }

    public static GameStatus From(GameState state) => new()
    {
        Running = state.Running is not null,
        Pid = state.Running?.Pid,
        Channel = state.Active?.Channel,
        Branch = state.Active?.Manifest?.Branch,
        Version = state.Active?.Manifest?.Version,
        BuildId = state.Active?.Manifest?.BuildId,
        Changelist = state.Active?.Manifest?.Changelist,
        SessionVersion = state.Session?.Version,
        SessionChangelist = state.Session?.Changelist,
        PatchedSinceLaunch = state.PatchedSinceLaunch,
    };

    /// <summary>
    /// e.g. <c>LIVE 4.10.0 (13220821)</c>, or null when no install is known. When patched since
    /// launch: <c>LIVE 4.10.201.48085 (13220821), restart for 13230000</c>, describing the running session.
    /// </summary>
    public string? Describe()
    {
        if (Channel is null) return null;
        if (PatchedSinceLaunch)
        {
            var running = SessionVersion is null ? $"{Channel} ({SessionChangelist})" : $"{Channel} {SessionVersion} ({SessionChangelist})";
            return $"{running}, restart for {Changelist}";
        }
        var branch = Branch?.Replace("sc-alpha-", "", StringComparison.Ordinal);
        return branch is null ? Channel : Changelist is null ? $"{Channel} {branch}" : $"{Channel} {branch} ({Changelist})";
    }
}
