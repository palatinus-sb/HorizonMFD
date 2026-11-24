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
            if (!doc.RootElement.TryGetProperty("Data", out var data) || data.ValueKind != JsonValueKind.Object) return null;
            string? Get(string name) =>
                data.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s : null;
            return new BuildManifest(Get("Branch"), Get("BuildId"), Get("RequestedP4ChangeNum"), Get("Version"), Get("Tag"));
        }
        catch (JsonException)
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
        catch (IOException)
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
public sealed record RunningGame(int Pid, string? ExePath, string? Channel);

/// <summary>What the app knows about the game right now.</summary>
public sealed record GameState(IReadOnlyList<GameInstall> Installs, RunningGame? Running, GameInstall? Active)
{
    public static readonly GameState Empty = new([], null, null);
}

/// <summary>The <c>game</c> block of <c>/status</c>.</summary>
public sealed record GameStatus
{
    public bool Running { get; init; }
    public int? Pid { get; init; }
    public string? Channel { get; init; }
    public string? Dir { get; init; }
    public string? Branch { get; init; }
    public string? Version { get; init; }
    public string? BuildId { get; init; }
    public string? Changelist { get; init; }

    public static GameStatus From(GameState state) => new()
    {
        Running = state.Running is not null,
        Pid = state.Running?.Pid,
        Channel = state.Active?.Channel,
        Dir = state.Active?.Dir,
        Branch = state.Active?.Manifest?.Branch,
        Version = state.Active?.Manifest?.Version,
        BuildId = state.Active?.Manifest?.BuildId,
        Changelist = state.Active?.Manifest?.Changelist,
    };

    /// <summary>e.g. <c>LIVE 4.10.0 (13220821)</c>, or null when no install is known.</summary>
    public string? Describe()
    {
        if (Channel is null) return null;
        var branch = Branch?.Replace("sc-alpha-", "", StringComparison.Ordinal);
        return branch is null ? Channel : Changelist is null ? $"{Channel} {branch}" : $"{Channel} {branch} ({Changelist})";
    }
}
