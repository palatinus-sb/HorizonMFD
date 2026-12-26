using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using ScDataTunnel.Core.Layouts;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Backup;

public sealed record BackupInfo(string Name, long Size, DateTimeOffset CreatedAt);

/// <param name="Error">Why it wasn't restored, or only in part; null when restored.</param>
/// <param name="RestartRequired">Restored settings that apply after a restart.</param>
/// <param name="NotFound">There is no backup of that name.</param>
/// <param name="SecurityChanges">Restored settings worth telling the user about (<see cref="SettingsRestoreResult.SecurityChanges"/>).</param>
/// <param name="Failed">The backup is fine, but a file couldn't be written.</param>
/// <param name="Previous">The backup made of what was there before; null when nothing was changed.</param>
public sealed record BackupRestoreResult(
    string? Error,
    IReadOnlyList<string> RestartRequired,
    int Layouts = 0,
    int Images = 0,
    bool NotFound = false,
    IReadOnlyList<string>? SecurityChanges = null,
    bool Failed = false,
    string? Previous = null);

/// <summary>
/// Backups (settings page): a zip of the layouts, their images and <c>settings.json</c>, in
/// <c>Documents\StarMFD\backups</c>. Paired devices are left out, since their tokens belong to
/// this install. Backups are made when asked for and before a restore, and nothing here deletes them.
/// </summary>
public sealed partial class BackupService(string backupDir, LayoutStore layouts, ImageStore images, SettingsStore settings)
{
    public const string ManifestEntry = "backup.json";
    public const string SettingsEntry = "settings.json";
    private const string LayoutsPrefix = LayoutStore.DirName + "/";
    private const string ImagesPrefix = LayoutStore.DirName + "/" + ImageStore.DirName + "/";
    private const int FormatVersion = 1;

    /// <summary>Limits on what a restore reads, so a bad zip can't fill the memory.</summary>
    private const int MaxEntries = 2000;
    private const long MaxTotalBytes = 512L * 1024 * 1024;

    private readonly Lock _lock = new();

    public string Directory => backupDir;

    // Backups made before the rename (sc-data-tunnel-backup-…) are still listed and restorable.
    [GeneratedRegex(@"^(StarMFD|sc-data-tunnel)-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d{1,3})?\.zip$")]
    private static partial Regex NamePattern();

    public static bool IsValidName(string? name) => name is not null && NamePattern().IsMatch(name);

    /// <summary>The backups in the folder, newest first.</summary>
    public IReadOnlyList<BackupInfo> List()
    {
        if (!System.IO.Directory.Exists(backupDir)) return [];
        return new DirectoryInfo(backupDir).EnumerateFiles("*.zip")
            .Where(f => IsValidName(f.Name))
            .Select(f => new BackupInfo(f.Name, f.Length, f.LastWriteTimeUtc))
            .OrderByDescending(b => b.CreatedAt)
            .ThenByDescending(b => b.Name, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>Writes a backup named with the local date and time.</summary>
    /// <exception cref="IOException">The folder or file can't be written, or something to back up can't be read.</exception>
    public BackupInfo Create(DateTimeOffset? now = null)
    {
        var time = now ?? DateTimeOffset.Now;
        lock (_lock)
        {
            System.IO.Directory.CreateDirectory(backupDir);
            var stem = "StarMFD-backup-" + time.ToString("yyyy-MM-dd_HH-mm-ss", CultureInfo.InvariantCulture);
            var name = stem + ".zip";
            for (var n = 2; File.Exists(Path.Combine(backupDir, name)); n++) name = $"{stem}-{n}.zip";
            var path = Path.Combine(backupDir, name);
            var temp = path + ".tmp";
            try
            {
                Write(temp, time);
                File.Move(temp, path);
            }
            catch
            {
                File.Delete(temp);
                throw;
            }
            var info = new FileInfo(path);
            return new BackupInfo(name, info.Length, info.LastWriteTimeUtc);
        }
    }

    private void Write(string path, DateTimeOffset time)
    {
        var layoutCount = 0;
        var imageCount = 0;
        using (var file = File.Create(path))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
        {
            // Every layout file with a valid id, as it is on disk (List() would skip broken ones).
            foreach (var id in LayoutIds())
            {
                if (layouts.Get(id) is not { } doc) continue;
                WriteEntry(zip, $"{LayoutsPrefix}{id}.json", Encoding.UTF8.GetBytes(doc.Json));
                layoutCount++;
            }
            foreach (var image in images.List())
            {
                if (images.Get(image.Name) is not { } bytes) continue;
                WriteEntry(zip, ImagesPrefix + image.Name, bytes.Bytes);
                imageCount++;
            }
            if (File.Exists(settings.FilePath)) WriteEntry(zip, SettingsEntry, File.ReadAllBytes(settings.FilePath));
            var manifest = new JsonObject
            {
                ["format"] = FormatVersion,
                ["app"] = AppPaths.AppName,
                ["appVersion"] = typeof(BackupService).Assembly.GetName().Version?.ToString(),
                ["createdAt"] = time.ToString("O", CultureInfo.InvariantCulture),
                ["layouts"] = layoutCount,
                ["images"] = imageCount,
            };
            WriteEntry(zip, ManifestEntry, Encoding.UTF8.GetBytes(manifest.ToJsonString(new JsonSerializerOptions { WriteIndented = true })));
        }
    }

    /// <summary>
    /// Replaces the layouts, images and settings with a backup's. Everything is checked first: if
    /// anything in the backup is wrong, nothing changes. What is there now is backed up before it is
    /// replaced, and deleted last, so a file that can't be written loses nothing.
    /// </summary>
    public BackupRestoreResult Restore(string name)
    {
        var path = Path.Combine(backupDir, name);
        if (!IsValidName(name) || !File.Exists(path)) return new("No such backup", [], NotFound: true);

        Contents contents;
        try
        {
            contents = Read(path);
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException or JsonException or InvalidOperationException)
        {
            return new($"Not restored: {ex.Message}", []);
        }

        lock (_lock)
        {
            string previous;
            try
            {
                previous = Create().Name;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return new($"Not restored, because what is there now could not be backed up first: {ex.Message}", [], Failed: true);
            }

            try
            {
                var restored = Replace(contents);
                return new(null, restored.RestartRequired, contents.Layouts.Count, contents.Images.Count, SecurityChanges: restored.SecurityChanges, Previous: previous);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
            {
                return new($"Only partly restored: {ex.Message} Restore {previous} to go back to what was there before.", [], Failed: true, Previous: previous);
            }
        }
    }

    /// <summary>Puts a backup's contents in place, then deletes what isn't in it. Returns what the restored settings changed.</summary>
    private SettingsRestoreResult Replace(Contents contents)
    {
        // The store reports each change, so viewers reload.
        foreach (var (id, node) in contents.Layouts)
        {
            if (Named($"layout {id}", () => layouts.Put(id, node, out _)) is { } error) throw new InvalidOperationException($"Layout {id}: {error}.");
        }
        foreach (var (imageName, bytes) in contents.Images)
        {
            if (Named($"image {imageName}", () => images.Put(imageName, bytes)) is { } error) throw new InvalidOperationException($"{error}.");
        }
        var restored = contents.Settings is { } json ? settings.Restore(json) : new SettingsRestoreResult(settings.RestartPending, []);
        foreach (var id in LayoutIds().Where(id => !contents.Layouts.ContainsKey(id)).ToList()) layouts.Delete(id);
        foreach (var image in images.List().Where(i => !contents.Images.ContainsKey(i.Name)).ToList()) images.Delete(image.Name);
        return restored;
    }

    /// <summary>Names the file in an IO error: "Access to the path is denied" alone doesn't help.</summary>
    private static string? Named(string what, Func<string?> put)
    {
        try
        {
            return put();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            throw new IOException($"Could not write {what}. {ex.Message}", ex);
        }
    }

    private sealed record Contents(Dictionary<string, JsonNode> Layouts, Dictionary<string, byte[]> Images, string? Settings);

    /// <summary>Reads and checks a backup. Throws <see cref="InvalidDataException"/> with the reason.</summary>
    private static Contents Read(string path)
    {
        using var zip = ZipFile.OpenRead(path);
        if (zip.Entries.Count > MaxEntries) throw new InvalidDataException("Too many files in the backup");

        var layoutNodes = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        var imageBytes = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        string? settingsJson = null;
        var hasManifest = false;
        long total = 0;

        foreach (var entry in zip.Entries)
        {
            // Folders some zip tools add.
            if (entry.FullName.EndsWith('/') && entry.Length == 0) continue;
            total += entry.Length;
            if (total > MaxTotalBytes) throw new InvalidDataException("The backup is too large");
            var name = entry.FullName;

            if (name == ManifestEntry)
            {
                var manifest = JsonNode.Parse(ReadAll(entry, 64 * 1024));
                if (manifest?["format"]?.GetValue<int>() is not { } format || format > FormatVersion)
                {
                    throw new InvalidDataException("Made by a newer version of StarMFD, or not a backup");
                }
                hasManifest = true;
            }
            else if (name == SettingsEntry)
            {
                settingsJson = Encoding.UTF8.GetString(ReadAll(entry, 1024 * 1024));
                SettingsStore.CheckBackup(settingsJson);
            }
            else if (name.StartsWith(ImagesPrefix, StringComparison.Ordinal))
            {
                var imageName = name[ImagesPrefix.Length..];
                var bytes = ReadAll(entry, ImageStore.MaxBytes);
                if (ImageStore.Check(imageName, bytes) is { } error) throw new InvalidDataException(error);
                imageBytes[imageName] = bytes;
            }
            else if (name.StartsWith(LayoutsPrefix, StringComparison.Ordinal) && name.EndsWith(".json", StringComparison.Ordinal))
            {
                var id = name[LayoutsPrefix.Length..^".json".Length];
                if (!LayoutStore.IsValidId(id)) throw new InvalidDataException($"Unexpected file {name}");
                var node = JsonNode.Parse(ReadAll(entry, LayoutStore.MaxBytes));
                if (LayoutStore.Validate(id, node) is { } error) throw new InvalidDataException($"Layout {id}: {error}");
                layoutNodes[id] = node!;
            }
            else
            {
                // Only the names above: nothing can point outside the app's folders.
                throw new InvalidDataException($"Unexpected file {name}");
            }
        }
        if (!hasManifest) throw new InvalidDataException("Not a StarMFD backup (no backup.json)");
        return new Contents(layoutNodes, imageBytes, settingsJson);
    }

    private static byte[] ReadAll(ZipArchiveEntry entry, int maxBytes)
    {
        if (entry.Length > maxBytes) throw new InvalidDataException($"{entry.FullName} is too large");
        using var stream = entry.Open();
        using var buffer = new MemoryStream((int)entry.Length);
        // The header's length may lie: stop at the limit whatever it says.
        var chunk = new byte[81920];
        int read;
        while ((read = stream.Read(chunk, 0, chunk.Length)) > 0)
        {
            if (buffer.Length + read > maxBytes) throw new InvalidDataException($"{entry.FullName} is too large");
            buffer.Write(chunk, 0, read);
        }
        return buffer.ToArray();
    }

    private static void WriteEntry(ZipArchive zip, string name, byte[] bytes)
    {
        using var stream = zip.CreateEntry(name, CompressionLevel.Optimal).Open();
        stream.Write(bytes);
    }

    private IEnumerable<string> LayoutIds()
    {
        // List() makes sure the folder exists (and the samples are in on first run).
        _ = layouts.List();
        return System.IO.Directory.EnumerateFiles(layouts.Directory, "*.json")
            .Select(Path.GetFileNameWithoutExtension)
            .Where(LayoutStore.IsValidId)
            .Select(id => id!)
            .ToList();
    }
}
