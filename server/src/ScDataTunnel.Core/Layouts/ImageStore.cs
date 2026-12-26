using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Layouts;

/// <summary>An uploaded image in the list.</summary>
public sealed record ImageSummary(string Name, string Url, long Size, DateTimeOffset UpdatedAt);

/// <summary>A stored image: its bytes, media type and an ETag of the bytes.</summary>
public sealed record ImageFile(string Name, byte[] Bytes, string ContentType, string ETag);

/// <summary>The outcome of an upload: the stored image, or an error (<see cref="TooLarge"/> for a 413).</summary>
public sealed record ImageAddResult(ImageSummary? Saved, string? Error, bool TooLarge = false);

/// <summary>
/// Images for widget icons, shared by every layout, in
/// <c>&lt;app data&gt;/layouts/images/</c>. Layouts refer to them by name. The type comes from the
/// file's bytes, never from what the client says, and names are made here, so a name is always safe
/// to use in a path and a URL.
/// </summary>
public sealed partial class ImageStore
{
    public const string DirName = "images";
    public const string UrlPrefix = "/images/";
    public const int MaxBytes = 1024 * 1024;
    private const int MaxStemLength = 48;

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.Ordinal)
    {
        ["png"] = "image/png",
        ["jpg"] = "image/jpeg",
        ["gif"] = "image/gif",
        ["webp"] = "image/webp",
        ["svg"] = "image/svg+xml",
    };

    private readonly string _dir;
    private readonly ILogger<ImageStore>? _log;
    private readonly Lock _lock = new();

    public ImageStore(string appDataDir, ILogger<ImageStore>? log = null)
    {
        _dir = Path.Combine(appDataDir, LayoutStore.DirName, DirName);
        _log = log;
    }

    public string Directory => _dir;

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,47}\\.(png|jpg|gif|webp|svg)$")]
    private static partial Regex NamePattern();

    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex NotSlug();

    public static bool IsValidName(string? name) => name is not null && NamePattern().IsMatch(name);

    public static string UrlOf(string name) => UrlPrefix + name;

    public IReadOnlyList<ImageSummary> List()
    {
        if (!System.IO.Directory.Exists(_dir)) return [];
        var result = new List<ImageSummary>();
        foreach (var path in System.IO.Directory.EnumerateFiles(_dir))
        {
            var name = Path.GetFileName(path);
            if (!IsValidName(name)) continue;
            try
            {
                var info = new FileInfo(path);
                result.Add(new ImageSummary(name, UrlOf(name), info.Length, info.LastWriteTimeUtc));
            }
            catch (IOException ex)
            {
                _log?.LogWarning("Skipping image {Path}: {Error}", path, ex.Message);
            }
        }
        return [.. result.OrderBy(i => i.Name, StringComparer.Ordinal)];
    }

    /// <summary>The image, or null when there is none (or the name is not valid).</summary>
    public ImageFile? Get(string name)
    {
        if (!IsValidName(name)) return null;
        try
        {
            var bytes = File.ReadAllBytes(Path.Combine(_dir, name));
            return new ImageFile(name, bytes, ContentTypes[Path.GetExtension(name)[1..]], LayoutStore.ETagOf(bytes));
        }
        catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    /// <summary>
    /// Stores an image under a name made from <paramref name="fileName"/>. The same bytes uploaded
    /// again return the existing image; a name that is taken gets <c>-2</c>, <c>-3</c>, …
    /// </summary>
    public ImageAddResult Add(string? fileName, byte[] bytes)
    {
        if (bytes.Length > MaxBytes) return new(null, "Image too large (up to 1 MB)", TooLarge: true);
        if (DetectType(bytes) is not { } extension) return new(null, "Not a PNG, JPEG, GIF, WebP or SVG image");

        var stem = StemOf(fileName);
        lock (_lock)
        {
            System.IO.Directory.CreateDirectory(_dir);
            for (var n = 1; ; n++)
            {
                var suffix = n == 1 ? "" : $"-{n}";
                var name = $"{stem[..Math.Min(stem.Length, MaxStemLength - suffix.Length)].TrimEnd('-')}{suffix}.{extension}";
                var path = Path.Combine(_dir, name);
                if (File.Exists(path))
                {
                    if (File.ReadAllBytes(path).AsSpan().SequenceEqual(bytes)) return new(Summary(name, path), null);
                    continue;
                }
                var temp = path + ".tmp";
                File.WriteAllBytes(temp, bytes);
                File.Move(temp, path, overwrite: false);
                _log?.LogInformation("Saved image {Name}", name);
                return new(Summary(name, path), null);
            }
        }
    }

    /// <summary>
    /// Writes an image under exactly <paramref name="name"/>, replacing one there (restoring a
    /// backup, whose layouts refer to these names). Returns the error, or null when written.
    /// </summary>
    public string? Put(string name, byte[] bytes)
    {
        if (Check(name, bytes) is { } error) return error;
        var path = Path.Combine(_dir, name);
        lock (_lock)
        {
            System.IO.Directory.CreateDirectory(_dir);
            var temp = path + ".tmp";
            File.WriteAllBytes(temp, bytes);
            File.Move(temp, path, overwrite: true);
        }
        return null;
    }

    /// <summary>Checks an image for <see cref="Put"/> without writing it. Null when it would be written.</summary>
    public static string? Check(string name, ReadOnlySpan<byte> bytes)
    {
        if (!IsValidName(name)) return $"Invalid image name {name}";
        if (bytes.Length > MaxBytes) return $"Image {name} too large";
        return DetectType(bytes) is { } extension && name.EndsWith("." + extension, StringComparison.Ordinal) ? null : $"{name} isn't the image its name says";
    }

    public bool Delete(string name)
    {
        if (!IsValidName(name)) return false;
        var path = Path.Combine(_dir, name);
        lock (_lock)
        {
            if (!File.Exists(path)) return false;
            File.Delete(path);
        }
        _log?.LogInformation("Deleted image {Name}", name);
        return true;
    }

    private static ImageSummary Summary(string name, string path)
    {
        var info = new FileInfo(path);
        return new ImageSummary(name, UrlOf(name), info.Length, info.LastWriteTimeUtc);
    }

    /// <summary>A lowercase, dash-separated name from the uploaded file's name, without its extension.</summary>
    internal static string StemOf(string? fileName)
    {
        var stem = Path.GetFileNameWithoutExtension(Path.GetFileName((fileName ?? "").Replace('\\', '/'))).ToLowerInvariant();
        stem = NotSlug().Replace(stem, "-").Trim('-');
        if (stem.Length > MaxStemLength) stem = stem[..MaxStemLength].TrimEnd('-');
        if (stem.Length == 0) return "image";
        return ReservedNames.Contains(stem) ? stem + "-image" : stem;
    }

    /// <summary>The file extension for the image's type, from its first bytes; null when it isn't one we take.</summary>
    internal static string? DetectType(ReadOnlySpan<byte> bytes)
    {
        if (bytes.StartsWith((ReadOnlySpan<byte>)[0x89, (byte)'P', (byte)'N', (byte)'G', 0x0D, 0x0A, 0x1A, 0x0A])) return "png";
        if (bytes.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF])) return "jpg";
        if (bytes.StartsWith("GIF87a"u8) || bytes.StartsWith("GIF89a"u8)) return "gif";
        if (bytes.Length >= 12 && bytes.StartsWith("RIFF"u8) && bytes[8..12].SequenceEqual("WEBP"u8)) return "webp";
        if (IsSvg(bytes)) return "svg";
        return null;
    }

    private static bool IsSvg(ReadOnlySpan<byte> bytes)
    {
        if (bytes.StartsWith((ReadOnlySpan<byte>)[0xEF, 0xBB, 0xBF])) bytes = bytes[3..];
        string text;
        try
        {
            text = new UTF8Encoding(false, throwOnInvalidBytes: true).GetString(bytes[..Math.Min(bytes.Length, 4096)]);
        }
        catch (DecoderFallbackException)
        {
            // Cut in the middle of a character is fine; anything else isn't text.
            if (bytes.Length <= 4096) return false;
            text = Encoding.UTF8.GetString(bytes[..4096]);
        }
        var start = text.TrimStart();
        return start.StartsWith('<') && text.Contains("<svg", StringComparison.OrdinalIgnoreCase);
    }
}
