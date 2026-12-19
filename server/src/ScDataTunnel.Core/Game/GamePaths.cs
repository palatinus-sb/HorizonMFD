using System.Globalization;
using System.Text.RegularExpressions;

namespace ScDataTunnel.Core.Game;

/// <summary>Path and config-file helpers shared by the locators (pure, so they are easy to test).</summary>
public static partial class GamePaths
{
    public static readonly IReadOnlyList<string> KnownChannels = ["LIVE", "PTU", "EPTU", "TECH-PREVIEW", "HOTFIX"];

    public const int LiveGrpcPort = 2942;
    public const int TestGrpcPort = 50051;

    /// <summary>LIVE uses 2942; PTU and the other test channels have used 50051.</summary>
    public static int DefaultGrpcPort(string? channel) =>
        string.Equals(channel, "LIVE", StringComparison.OrdinalIgnoreCase) || channel is null ? LiveGrpcPort : TestGrpcPort;

    /// <summary><c>…\StarCitizen\LIVE\Bin64\StarCitizen.exe</c> → <c>LIVE</c>.</summary>
    public static string? ChannelFromExe(string? exePath)
    {
        if (string.IsNullOrEmpty(exePath)) return null;
        var bin = Path.GetDirectoryName(exePath);
        if (bin is null || !string.Equals(Path.GetFileName(bin), "Bin64", StringComparison.OrdinalIgnoreCase)) return null;
        var channelDir = Path.GetDirectoryName(bin);
        return channelDir is null ? null : Path.GetFileName(channelDir).ToUpperInvariant();
    }

    /// <summary><c>…\StarCitizen\LIVE\Bin64\StarCitizen.exe</c> → <c>…\StarCitizen</c>.</summary>
    public static string? RootFromExe(string? exePath)
    {
        var bin = exePath is null ? null : Path.GetDirectoryName(exePath);
        var channel = bin is null ? null : Path.GetDirectoryName(bin);
        return channel is null ? null : Path.GetDirectoryName(channel);
    }

    /// <summary>
    /// Reads <c>grpc.client.server.port</c> from a <c>user.cfg</c> text: <c>key = value</c> or
    /// <c>key value</c>, <c>--</c> and <c>;</c> comments, last occurrence wins.
    /// </summary>
    public static int? ParseUserCfgPort(string text)
    {
        int? port = null;
        foreach (var raw in text.Split('\n'))
        {
            var line = raw;
            foreach (var marker in new[] { "--", ";" })
            {
                var i = line.IndexOf(marker, StringComparison.Ordinal);
                if (i >= 0) line = line[..i];
            }
            var match = UserCfgPortRegex().Match(line);
            if (match.Success && int.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var p) && p is > 0 and < 65536)
            {
                port = p;
            }
        }
        return port;
    }

    /// <summary>Finds <c>user.cfg</c> in a channel folder regardless of case (the launcher writes <c>USER.cfg</c>).</summary>
    public static int? ReadUserCfgPort(string channelDir)
    {
        try
        {
            if (!Directory.Exists(channelDir)) return null;
            var file = Directory.EnumerateFiles(channelDir, "*.cfg")
                .FirstOrDefault(f => string.Equals(Path.GetFileName(f), "user.cfg", StringComparison.OrdinalIgnoreCase));
            return file is null ? null : ParseUserCfgPort(BuildManifest.ReadShared(file));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>The <c>user.cfg</c> cvar that sets the passphrase telemetry clients must send.</summary>
    public const string PassphraseCvar = "server.game.telemetry.passphrase";

    /// <summary>The profile attribute where the game saves the passphrase it generated.</summary>
    public const string PassphraseAttribute = "GameTelemetryPassphrase";

    /// <summary>The profile file holding <see cref="PassphraseAttribute"/>, relative to a channel folder.</summary>
    public static readonly string ProfileAttributesPath = Path.Combine("user", "client", "0", "Profiles", "default", "attributes.xml");

    /// <summary>
    /// Reads <see cref="PassphraseCvar"/> from a <c>user.cfg</c> text (<c>key = value</c> or
    /// <c>key value</c>, last occurrence wins); null when it is missing or empty. A trailing
    /// <c>--</c> or <c>;</c> comment counts only after whitespace, since a passphrase may contain them.
    /// </summary>
    public static string? ParseUserCfgPassphrase(string text)
    {
        string? passphrase = null;
        foreach (var raw in text.Split('\n'))
        {
            var match = UserCfgPassphraseRegex().Match(raw);
            if (match.Success) passphrase = NullIfEmpty(match.Groups[1].Value.Trim());
        }
        return passphrase;
    }

    /// <summary>Reads <see cref="PassphraseAttribute"/> from an <c>attributes.xml</c> text; null when missing or empty.</summary>
    public static string? ParseProfilePassphrase(string xml)
    {
        try
        {
            var doc = System.Xml.Linq.XDocument.Parse(xml);
            var value = doc.Root?.Elements("Attr")
                .LastOrDefault(e => (string?)e.Attribute("name") == PassphraseAttribute)
                ?.Attribute("value")?.Value;
            return NullIfEmpty(value?.Trim());
        }
        catch (System.Xml.XmlException)
        {
            return null;
        }
    }

    /// <summary>
    /// The passphrase the game in <paramref name="channelDir"/> expects from telemetry clients: the
    /// <c>user.cfg</c> cvar when set, else the one the game generated and saved in the profile.
    /// Null when neither is there (telemetry off, or the game hasn't made one yet).
    /// </summary>
    public static string? ReadTelemetryPassphrase(string? channelDir)
    {
        if (string.IsNullOrEmpty(channelDir)) return null;
        try
        {
            if (!Directory.Exists(channelDir)) return null;
            var cfg = Directory.EnumerateFiles(channelDir, "*.cfg")
                .FirstOrDefault(f => string.Equals(Path.GetFileName(f), "user.cfg", StringComparison.OrdinalIgnoreCase));
            if (cfg is not null && ParseUserCfgPassphrase(BuildManifest.ReadShared(cfg)) is { } fromCfg) return fromCfg;
            var attributes = Path.Combine(channelDir, ProfileAttributesPath);
            return File.Exists(attributes) ? ParseProfilePassphrase(BuildManifest.ReadShared(attributes)) : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static string? NullIfEmpty(string? value) => string.IsNullOrEmpty(value) ? null : value;

    /// <summary>
    /// Extracts <c>StarCitizen</c> root folders mentioned in the RSI Launcher log, newest last, e.g.
    /// <c>Installing Star Citizen LIVE … at D:\\Games\\Star Citizen\\StarCitizen</c>.
    /// </summary>
    public static IReadOnlyList<string> ParseLauncherLog(string text)
    {
        var roots = new List<string>();
        foreach (Match m in LauncherPathRegex().Matches(text))
        {
            var path = m.Value.Replace(@"\\", @"\", StringComparison.Ordinal).TrimEnd('\\');
            // Accept either the root itself or a channel folder below it.
            var name = Path.GetFileName(path);
            if (KnownChannels.Contains(name, StringComparer.OrdinalIgnoreCase)) path = Path.GetDirectoryName(path)!;
            if (!string.Equals(Path.GetFileName(path), "StarCitizen", StringComparison.OrdinalIgnoreCase)) continue;
            roots.Remove(path);
            roots.Add(path);
        }
        return roots;
    }

    [GeneratedRegex(@"^\s*grpc\.client\.server\.port\s*=?\s*(\d+)\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UserCfgPortRegex();

    [GeneratedRegex(@"^\s*server\.game\.telemetry\.passphrase(?:\s*=\s*|\s+)(.*?)(?:\s+(?:--|;).*)?\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UserCfgPassphraseRegex();

    /// <summary>Drive paths ending in a <c>StarCitizen</c> folder, optionally followed by a channel.</summary>
    [GeneratedRegex(@"[A-Za-z]:(?:\\\\|\\)(?:[^""\\,:*?<>|\r\n]+(?:\\\\|\\))*?StarCitizen(?:(?:\\\\|\\)[A-Za-z-]+)?(?=[""\\,\s]|$)", RegexOptions.CultureInvariant)]
    private static partial Regex LauncherPathRegex();
}
