using System.Text.RegularExpressions;

namespace HorizonMFD.Core.Game;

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
        foreach (var line in text.Split('\n'))
        {
            if (UserCfg.ParseLine(line) is { } entry && UserCfg.PortOf(entry) is { } p) port = p;
        }
        return port;
    }

    /// <summary>The port the channel's <c>user.cfg</c> sets; null when it sets none, or can't be read.</summary>
    public static int? ReadUserCfgPort(string channelDir)
    {
        try
        {
            return UserCfg.Find(channelDir) is { } file ? ParseUserCfgPort(BuildManifest.ReadShared(file)) : null;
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

    /// <summary>The <c>user.cfg</c> cvar that lets telemetry clients trigger game actions.</summary>
    public const string TriggerActionsCvar = "server.game.telemetry.trigger.actions.enabled";

    /// <summary>The profile attribute where the game's own options menu saves the same setting.</summary>
    public const string TriggerActionsAttribute = "GameTelemetryTriggerActions";

    /// <summary>Reads <see cref="PassphraseAttribute"/> from an <c>attributes.xml</c> text; null when missing or empty.</summary>
    public static string? ParseProfilePassphrase(string xml) => ParseProfileAttribute(xml, PassphraseAttribute);

    /// <summary>An attribute's value from an <c>attributes.xml</c> text; null when missing or empty.</summary>
    public static string? ParseProfileAttribute(string xml, string name)
    {
        try
        {
            var doc = System.Xml.Linq.XDocument.Parse(xml);
            var value = doc.Root?.Elements("Attr")
                .LastOrDefault(e => (string?)e.Attribute("name") == name)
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
            if (UserCfg.Find(channelDir) is { } cfg && ParseUserCfgPassphrase(BuildManifest.ReadShared(cfg)) is { } fromCfg) return fromCfg;
            return ReadProfileAttribute(channelDir, PassphraseAttribute);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// Whether the game in <paramref name="channelDir"/> is set to let telemetry clients trigger actions:
    /// in <c>user.cfg</c> or in the game's own options. Null when neither says, or they can't be read.
    /// </summary>
    public static bool? ReadTriggerActions(string? channelDir)
    {
        if (string.IsNullOrEmpty(channelDir)) return null;
        try
        {
            var cfg = UserCfg.Find(channelDir) is { } file ? UserCfg.LastValue(BuildManifest.ReadShared(file), TriggerActionsCvar) : null;
            var profile = ReadProfileAttribute(channelDir, TriggerActionsAttribute);
            return cfg is null && profile is null ? null : cfg == "1" || profile == "1";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    private static string? ReadProfileAttribute(string channelDir, string name)
    {
        var attributes = Path.Combine(channelDir, ProfileAttributesPath);
        return File.Exists(attributes) ? ParseProfileAttribute(BuildManifest.ReadShared(attributes), name) : null;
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

    [GeneratedRegex(@"^\s*server\.game\.telemetry\.passphrase(?:\s*=\s*|\s+)(.*?)(?:\s+(?:--|;).*)?\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UserCfgPassphraseRegex();

    /// <summary>Drive paths ending in a <c>StarCitizen</c> folder, optionally followed by a channel.</summary>
    [GeneratedRegex(@"[A-Za-z]:(?:\\\\|\\)(?:[^""\\,:*?<>|\r\n]+(?:\\\\|\\))*?StarCitizen(?:(?:\\\\|\\)[A-Za-z-]+)?(?=[""\\,\s]|$)", RegexOptions.CultureInvariant)]
    private static partial Regex LauncherPathRegex();
}
