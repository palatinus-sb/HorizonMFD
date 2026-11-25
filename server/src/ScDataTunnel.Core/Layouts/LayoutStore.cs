using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Layouts;

/// <summary>A layout in the list: enough to show and pick it.</summary>
public sealed record LayoutSummary(string Id, string Name, int Pages, DateTimeOffset UpdatedAt);

/// <summary>A stored layout: its JSON as written on disk, and an ETag of those bytes.</summary>
public sealed record LayoutDocument(string Id, string Json, string ETag);

/// <summary>A layout was written, edited by hand, or deleted (<see cref="ETag"/> is null then).</summary>
public sealed record LayoutChange(string Id, string? ETag, bool Deleted);

/// <summary>
/// Layouts (docs/PLAN.md 2.3) as one JSON file each in <c>&lt;app data&gt;/layouts/</c>. The server
/// keeps them opaque: the web app owns the schema, and only the fields needed to list and route a
/// layout are checked here. Files are read on every request, so hand edits apply straight away, and
/// a <see cref="FileSystemWatcher"/> reports them (<see cref="StartWatching"/>).
/// </summary>
public sealed partial class LayoutStore : IDisposable
{
    public const string DirName = "layouts";
    public const int MaxBytes = 1024 * 1024;
    public const int MaxIdLength = 64;

    private static readonly TimeSpan WatchDebounce = TimeSpan.FromMilliseconds(250);
    private static readonly JsonSerializerOptions WriteOptions = new() { WriteIndented = true };

    private readonly string _dir;
    private readonly ILogger<LayoutStore>? _log;
    private readonly Lock _lock = new();
    private readonly ConcurrentDictionary<string, Timer> _pending = new(StringComparer.Ordinal);
    /// <summary>The last ETag reported per id, so a write and its watcher echo are one change.</summary>
    private readonly ConcurrentDictionary<string, string?> _reported = new(StringComparer.Ordinal);
    private bool _initialized;
    private FileSystemWatcher? _watcher;

    public LayoutStore(string appDataDir, ILogger<LayoutStore>? log = null)
    {
        _dir = Path.Combine(appDataDir, DirName);
        _log = log;
    }

    public string Directory => _dir;

    /// <summary>Raised after a layout is written or deleted, through this store or on disk.</summary>
    public event Action<LayoutChange>? Changed;

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,63}$")]
    private static partial Regex IdPattern();

    public static bool IsValidId(string? id) => id is not null && IdPattern().IsMatch(id);

    public IReadOnlyList<LayoutSummary> List()
    {
        EnsureInitialized();
        var result = new List<LayoutSummary>();
        foreach (var path in System.IO.Directory.EnumerateFiles(_dir, "*.json"))
        {
            var id = Path.GetFileNameWithoutExtension(path);
            if (!IsValidId(id)) continue;
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(path));
                if (Validate(id, node) is { } error)
                {
                    _log?.LogWarning("Skipping layout {Path}: {Error}", path, error);
                    continue;
                }
                result.Add(new LayoutSummary(id, (string)node!["name"]!, node["pages"]!.AsArray().Count, File.GetLastWriteTimeUtc(path)));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
            {
                _log?.LogWarning("Skipping layout {Path}: {Error}", path, ex.Message);
            }
        }
        return [.. result.OrderBy(l => l.Name, StringComparer.OrdinalIgnoreCase).ThenBy(l => l.Id, StringComparer.Ordinal)];
    }

    /// <summary>The layout, or null when there is none (or the id is not valid).</summary>
    public LayoutDocument? Get(string id)
    {
        if (!IsValidId(id)) return null;
        EnsureInitialized();
        try
        {
            var bytes = File.ReadAllBytes(PathOf(id));
            return new LayoutDocument(id, Encoding.UTF8.GetString(bytes), ETagOf(bytes));
        }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    /// <summary>Saves a layout. Returns the error, or null when saved.</summary>
    public string? Put(string id, JsonNode? layout, out LayoutSummary? saved)
    {
        saved = null;
        if (!IsValidId(id)) return "Invalid id (use 1–64 lowercase letters, digits and dashes)";
        if (Validate(id, layout) is { } error) return error;

        var text = layout!.ToJsonString(WriteOptions);
        var bytes = Encoding.UTF8.GetBytes(text);
        if (bytes.Length > MaxBytes) return "Layout too large";

        EnsureInitialized();
        var path = PathOf(id);
        lock (_lock) AtomicFile.WriteAllText(path, text);
        saved = new LayoutSummary(id, (string)layout["name"]!, layout["pages"]!.AsArray().Count, File.GetLastWriteTimeUtc(path));
        _log?.LogInformation("Saved layout {Id}", id);
        Report(new LayoutChange(id, ETagOf(bytes), false));
        return null;
    }

    public bool Delete(string id)
    {
        if (!IsValidId(id)) return false;
        EnsureInitialized();
        var path = PathOf(id);
        lock (_lock)
        {
            if (!File.Exists(path)) return false;
            File.Delete(path);
        }
        _log?.LogInformation("Deleted layout {Id}", id);
        Report(new LayoutChange(id, null, true));
        return true;
    }

    /// <summary>Checks the fields the server relies on. Null when valid, else the error.</summary>
    internal static string? Validate(string id, JsonNode? layout)
    {
        if (layout is not JsonObject obj) return "A layout must be a JSON object";
        if (obj["id"] is not JsonValue idValue || !idValue.TryGetValue<string>(out var bodyId) || bodyId != id)
        {
            return "The layout's \"id\" must match the address";
        }
        if (obj["name"] is not JsonValue nameValue || !nameValue.TryGetValue<string>(out var name) || string.IsNullOrWhiteSpace(name))
        {
            return "The layout needs a \"name\"";
        }
        if (obj["version"] is not JsonValue versionValue || !versionValue.TryGetValue<int>(out _))
        {
            return "The layout needs an integer \"version\"";
        }
        if (obj["pages"] is not JsonArray) return "The layout needs a \"pages\" array";
        return null;
    }

    /// <summary>Reports layout files changed on disk (hand edits) through <see cref="Changed"/>.</summary>
    public void StartWatching()
    {
        EnsureInitialized();
        lock (_lock)
        {
            if (_watcher is not null) return;
            try
            {
                _watcher = new FileSystemWatcher(_dir, "*.json")
                {
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
                };
                _watcher.Changed += (_, e) => Schedule(e.Name);
                _watcher.Created += (_, e) => Schedule(e.Name);
                _watcher.Deleted += (_, e) => Schedule(e.Name);
                _watcher.Renamed += (_, e) =>
                {
                    Schedule(e.OldName);
                    Schedule(e.Name);
                };
                _watcher.EnableRaisingEvents = true;
            }
            catch (Exception ex) when (ex is IOException or ArgumentException or PlatformNotSupportedException)
            {
                _log?.LogWarning("Not watching {Dir} for layout edits: {Error}", _dir, ex.Message);
                _watcher = null;
            }
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            _watcher?.Dispose();
            _watcher = null;
        }
        foreach (var timer in _pending.Values) timer.Dispose();
        _pending.Clear();
    }

    internal static string ETagOf(byte[] bytes) => $"\"{Convert.ToHexStringLower(SHA256.HashData(bytes))[..16]}\"";

    private string PathOf(string id) => Path.Combine(_dir, id + ".json");

    /// <summary>Waits for a burst of file events to settle (editors save in several steps), then reports once.</summary>
    private void Schedule(string? fileName)
    {
        if (fileName is null || !fileName.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) return;
        var id = Path.GetFileNameWithoutExtension(fileName);
        if (!IsValidId(id)) return;
        _pending.AddOrUpdate(
            id,
            key => new Timer(_ => Flush(key), null, WatchDebounce, Timeout.InfiniteTimeSpan),
            (_, timer) =>
            {
                timer.Change(WatchDebounce, Timeout.InfiniteTimeSpan);
                return timer;
            });
    }

    private void Flush(string id)
    {
        if (_pending.TryRemove(id, out var timer)) timer.Dispose();
        string? etag = null;
        try
        {
            if (File.Exists(PathOf(id))) etag = ETagOf(File.ReadAllBytes(PathOf(id)));
        }
        catch (IOException)
        {
            // Still being written: the next event reports it.
            return;
        }
        Report(new LayoutChange(id, etag, etag is null));
    }

    private void Report(LayoutChange change)
    {
        var previous = _reported.TryGetValue(change.Id, out var last) ? last : "";
        if (previous == change.ETag) return;
        _reported[change.Id] = change.ETag;
        try
        {
            Changed?.Invoke(change);
        }
        catch (Exception ex)
        {
            _log?.LogWarning(ex, "A layout change handler failed");
        }
    }

    /// <summary>
    /// Creates the folder on first use, and fills it with the bundled samples when it did not exist,
    /// so a user who deletes every layout doesn't get the samples back.
    /// </summary>
    private void EnsureInitialized()
    {
        lock (_lock)
        {
            if (_initialized) return;
            _initialized = true;
            if (System.IO.Directory.Exists(_dir)) return;
            try
            {
                System.IO.Directory.CreateDirectory(_dir);
                var assembly = typeof(LayoutStore).Assembly;
                foreach (var name in assembly.GetManifestResourceNames().Where(n => n.Contains(".Layouts.Samples.", StringComparison.Ordinal)))
                {
                    using var stream = assembly.GetManifestResourceStream(name)!;
                    using var reader = new StreamReader(stream, Encoding.UTF8);
                    var text = reader.ReadToEnd();
                    var node = JsonNode.Parse(text);
                    var id = (string?)node?["id"];
                    if (id is null || Validate(id, node) is not null)
                    {
                        _log?.LogWarning("Bundled sample layout {Name} is not valid", name);
                        continue;
                    }
                    AtomicFile.WriteAllText(PathOf(id), text);
                }
                _log?.LogInformation("Created {Dir} with the sample layouts", _dir);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
            {
                _log?.LogWarning("Could not set up {Dir}: {Error}", _dir, ex.Message);
            }
        }
    }
}
