using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Protos;

/// <summary>Where a cached descriptor set came from.</summary>
public sealed record ProtoCacheMeta
{
    public required string Channel { get; init; }
    public required string BuildKey { get; init; }
    public string? Branch { get; init; }
    public string? Version { get; init; }
    public string? Changelist { get; init; }
    public long? ExeSize { get; init; }
    public DateTimeOffset? ExeModified { get; init; }
    /// <summary>extracted or reflection.</summary>
    public required string Origin { get; init; }
    public required DateTimeOffset SavedAt { get; init; }
    public string? AppVersion { get; init; }
}

/// <summary>
/// Descriptor sets per game build: <c>&lt;root&gt;/&lt;channel&gt;/&lt;buildKey&gt;/descriptors.binpb</c>
/// plus <c>meta.json</c>. Keeps the newest few builds per channel.
/// </summary>
public sealed class ProtoCache(string root, int keepBuilds = 3)
{
    public const string DescriptorsFile = "descriptors.binpb";
    public const string MetaFile = "meta.json";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public string Root { get; } = root;

    public string DirFor(string channel, string buildKey) => Path.Combine(Root, Safe(channel), Safe(buildKey));

    public FileDescriptorSet? TryLoad(string channel, string buildKey, out ProtoCacheMeta? meta)
    {
        meta = null;
        var dir = DirFor(channel, buildKey);
        var file = Path.Combine(dir, DescriptorsFile);
        if (!File.Exists(file)) return null;
        try
        {
            var set = FileDescriptorSet.Parser.ParseFrom(File.ReadAllBytes(file));
            var metaPath = Path.Combine(dir, MetaFile);
            if (File.Exists(metaPath)) meta = JsonSerializer.Deserialize<ProtoCacheMeta>(File.ReadAllText(metaPath), JsonOptions);
            return set.File.Count == 0 ? null : set;
        }
        catch (Exception ex) when (ex is InvalidProtocolBufferException or JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// The newest cached build of a channel recorded with this changelist, e.g. the build a running
    /// session was launched from after the launcher has already patched the files on disk.
    /// </summary>
    public FileDescriptorSet? FindByChangelist(string channel, string changelist, out ProtoCacheMeta? meta)
    {
        meta = null;
        var channelDir = Path.Combine(Root, Safe(channel));
        if (!Directory.Exists(channelDir)) return null;
        var candidates = new List<ProtoCacheMeta>();
        foreach (var metaPath in Directory.EnumerateFiles(channelDir, MetaFile, SearchOption.AllDirectories))
        {
            try
            {
                if (JsonSerializer.Deserialize<ProtoCacheMeta>(File.ReadAllText(metaPath), JsonOptions) is { } m
                    && m.Changelist == changelist && string.Equals(m.Channel, channel, StringComparison.OrdinalIgnoreCase))
                {
                    candidates.Add(m);
                }
            }
            catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
            {
            }
        }
        foreach (var candidate in candidates.OrderByDescending(m => m.SavedAt))
        {
            if (TryLoad(channel, candidate.BuildKey, out meta) is { } set) return set;
        }
        meta = null;
        return null;
    }

    /// <summary>Every cached build with readable meta, newest first (settings page).</summary>
    public IReadOnlyList<ProtoCacheMeta> List()
    {
        if (!Directory.Exists(Root)) return [];
        var result = new List<ProtoCacheMeta>();
        foreach (var metaPath in Directory.EnumerateFiles(Root, MetaFile, SearchOption.AllDirectories))
        {
            try
            {
                if (JsonSerializer.Deserialize<ProtoCacheMeta>(File.ReadAllText(metaPath), JsonOptions) is { } meta) result.Add(meta);
            }
            catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
            {
            }
        }
        return result.OrderByDescending(m => m.SavedAt).ToList();
    }

    /// <summary>Saves a set. Returns true when it replaced different bytes for the same build.</summary>
    public bool Save(FileDescriptorSet set, ProtoCacheMeta meta)
    {
        var dir = DirFor(meta.Channel, meta.BuildKey);
        Directory.CreateDirectory(dir);
        var file = Path.Combine(dir, DescriptorsFile);
        var bytes = set.ToByteArray();
        var replaced = File.Exists(file) && !File.ReadAllBytes(file).AsSpan().SequenceEqual(bytes);

        var temp = file + ".tmp";
        File.WriteAllBytes(temp, bytes);
        File.Move(temp, file, overwrite: true);
        AtomicFile.WriteAllText(Path.Combine(dir, MetaFile), JsonSerializer.Serialize(meta, JsonOptions));

        Prune(meta.Channel, keep: meta.BuildKey);
        return replaced;
    }

    /// <summary>
    /// Deletes all but the newest <c>keepBuilds</c> builds of a channel (by save time).
    /// <paramref name="keep"/> (the build just saved) always survives.
    /// </summary>
    public void Prune(string channel, string? keep = null)
    {
        var channelDir = Path.Combine(Root, Safe(channel));
        if (!Directory.Exists(channelDir)) return;
        var keepDir = keep is null ? null : Safe(keep);
        var builds = new DirectoryInfo(channelDir).GetDirectories()
            .OrderByDescending(d => d.Name == keepDir)
            .ThenByDescending(d => File.Exists(Path.Combine(d.FullName, MetaFile))
                ? File.GetLastWriteTimeUtc(Path.Combine(d.FullName, MetaFile))
                : d.LastWriteTimeUtc)
            .Skip(Math.Max(1, keepBuilds));
        foreach (var dir in builds)
        {
            try { dir.Delete(recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private static string Safe(string part)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var cleaned = new string(part.Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim('.', ' ');
        return cleaned.Length == 0 ? "_" : cleaned;
    }
}
