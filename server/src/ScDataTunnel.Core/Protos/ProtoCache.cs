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
/// plus <c>meta.json</c>. Only installed builds are kept (<see cref="Retain"/>).
/// </summary>
public sealed class ProtoCache(string root)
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
        return replaced;
    }

    /// <summary>
    /// Deletes every cached build except the installed ones (<paramref name="installed"/>: channel →
    /// build key) and, for a channel patched while running, the builds recorded with the running
    /// session's changelist (<see cref="FindByChangelist"/> still needs them until the game restarts).
    /// Channels with no install go entirely. Returns the removed <c>channel/build</c> folders.
    /// </summary>
    public IReadOnlyList<string> Retain(IReadOnlyDictionary<string, string> installed, (string Channel, string Changelist)? session)
    {
        var removed = new List<string>();
        if (!Directory.Exists(Root)) return removed;
        var keep = installed.ToDictionary(p => Safe(p.Key), p => Safe(p.Value), StringComparer.OrdinalIgnoreCase);
        var sessionDir = session is { } s ? Safe(s.Channel) : null;
        foreach (var channelDir in new DirectoryInfo(Root).GetDirectories())
        {
            if (!keep.TryGetValue(channelDir.Name, out var buildDir))
            {
                if (Delete(channelDir)) removed.Add(channelDir.Name);
                continue;
            }
            foreach (var build in channelDir.GetDirectories())
            {
                if (string.Equals(build.Name, buildDir, StringComparison.OrdinalIgnoreCase)) continue;
                if (string.Equals(channelDir.Name, sessionDir, StringComparison.OrdinalIgnoreCase)
                    && ReadMeta(build.FullName)?.Changelist == session!.Value.Changelist) continue;
                if (Delete(build)) removed.Add($"{channelDir.Name}/{build.Name}");
            }
        }
        return removed;
    }

    private static ProtoCacheMeta? ReadMeta(string dir)
    {
        try
        {
            var path = Path.Combine(dir, MetaFile);
            return File.Exists(path) ? JsonSerializer.Deserialize<ProtoCacheMeta>(File.ReadAllText(path), JsonOptions) : null;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static bool Delete(DirectoryInfo dir)
    {
        try
        {
            dir.Delete(recursive: true);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private static string Safe(string part)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var cleaned = new string(part.Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim('.', ' ');
        return cleaned.Length == 0 ? "_" : cleaned;
    }
}
