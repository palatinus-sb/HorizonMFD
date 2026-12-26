using System.Globalization;
using System.Text.RegularExpressions;

namespace ScDataTunnel.Core.Game;

/// <summary>Reads a channel's <c>user.cfg</c>: finds the file, and takes its lines apart.</summary>
internal static partial class UserCfg
{
    public const string PortKey = "grpc.client.server.port";

    /// <summary>
    /// The channel's <c>user.cfg</c>, found regardless of case (the launcher writes <c>USER.cfg</c>);
    /// null when there is none or the folder can't be read.
    /// </summary>
    public static string? Find(string channelDir)
    {
        try
        {
            return Directory.Exists(channelDir)
                ? Directory.EnumerateFiles(channelDir, "*.cfg")
                    .FirstOrDefault(f => string.Equals(Path.GetFileName(f), "user.cfg", StringComparison.OrdinalIgnoreCase))
                : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// The cvar a line sets, as <c>key = value</c> or <c>key value</c>, without its <c>--</c> or
    /// <c>;</c> comment; null when it sets none.
    /// </summary>
    public static (string Key, string Value)? ParseLine(string line)
    {
        foreach (var marker in new[] { "--", ";" })
        {
            var i = line.IndexOf(marker, StringComparison.Ordinal);
            if (i >= 0) line = line[..i];
        }
        var match = EntryRegex().Match(line);
        return match.Success ? (match.Groups[1].Value, match.Groups[2].Value) : null;
    }

    /// <summary>The port a line sets with <see cref="PortKey"/>; null for another cvar or a value that isn't a port.</summary>
    public static int? PortOf((string Key, string Value) entry) =>
        entry.Key.Equals(PortKey, StringComparison.OrdinalIgnoreCase)
        && int.TryParse(entry.Value, NumberStyles.None, CultureInfo.InvariantCulture, out var port) && port is > 0 and < 65536
            ? port
            : null;

    [GeneratedRegex(@"^\s*([A-Za-z0-9_.]+)\s*(?:=\s*|\s+)(\S+)\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex EntryRegex();
}
