using System.Globalization;
using System.Text.RegularExpressions;
using ScDataTunnel.Core.Game;

namespace ScDataTunnel.Core.Setup;

/// <summary>What a channel's <c>user.cfg</c> says about telemetry.</summary>
/// <param name="Port">The gRPC port it sets, if any (last line wins).</param>
/// <param name="PortIsOurs">The port line was added by this app.</param>
/// <param name="TelemetryEnabled"><c>server.game.telemetry.enabled</c> is 1.</param>
/// <param name="RequiredPort">The port the app connects to, when fixed by <c>grpcAddress</c>; null when any port works.</param>
public sealed record UserCfgState(int? Port, bool PortIsOurs, bool TelemetryEnabled, int? RequiredPort)
{
    public bool PortOk => Port is not null && (RequiredPort is null || Port == RequiredPort);

    /// <summary>A line the user wrote sets a different port than <c>grpcAddress</c>: not changed automatically.</summary>
    public bool PortConflict => Port is not null && !PortIsOurs && RequiredPort is { } required && Port != required;

    public bool Ok => PortOk && TelemetryEnabled;
}

/// <summary>
/// Reads and edits the telemetry cvars in a channel's <c>user.cfg</c>.
/// Lines this app adds are preceded by a <see cref="Marker"/> comment line, so
/// <see cref="Remove"/> takes out exactly those and nothing the user wrote.
/// </summary>
public static partial class UserCfgFile
{
    public const string Marker = "-- added by StarMFD";

    /// <summary>The marker written before the rename: the lines after it are ours too.</summary>
    public const string LegacyMarker = "-- added by sc-data-tunnel";
    public const string PortKey = "grpc.client.server.port";
    public const string TelemetryKey = "server.game.telemetry.enabled";

    public static UserCfgState Check(string text, int? requiredPort)
    {
        int? port = null;
        var portIsOurs = false;
        string? telemetry = null;
        foreach (var (key, value, ours) in Entries(text))
        {
            if (key.Equals(PortKey, StringComparison.OrdinalIgnoreCase)
                && int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var p) && p is > 0 and < 65536)
            {
                port = p;
                portIsOurs = ours;
            }
            else if (key.Equals(TelemetryKey, StringComparison.OrdinalIgnoreCase))
            {
                telemetry = value;
            }
        }
        return new UserCfgState(port, portIsOurs, telemetry == "1", requiredPort);
    }

    /// <summary>
    /// Adds what is missing: the port (<paramref name="requiredPort"/>, else <paramref name="defaultPort"/>)
    /// unless a usable one is set, and <c>server.game.telemetry.enabled 1</c>. A port line of ours with
    /// the wrong value is replaced; a conflicting line of the user's is left alone (see
    /// <see cref="UserCfgState.PortConflict"/>). Returns the text unchanged when nothing is missing.
    /// </summary>
    public static string Apply(string text, int defaultPort, int? requiredPort)
    {
        var state = Check(text, requiredPort);
        if (state.Ok || (state.PortConflict && state.TelemetryEnabled)) return text;

        var newline = text.Contains("\r\n", StringComparison.Ordinal) || text.Length == 0 ? "\r\n" : "\n";
        var addPort = !state.PortOk && !state.PortConflict;
        var lines = SplitLines(text);
        if (addPort) lines = RemoveOurs(lines, PortKey);
        if (!state.TelemetryEnabled) lines = RemoveOurs(lines, TelemetryKey);

        while (lines.Count > 0 && lines[^1].Trim().Length == 0) lines.RemoveAt(lines.Count - 1);
        if (addPort) lines.AddRange([Marker, $"{PortKey} = {requiredPort ?? defaultPort}"]);
        if (!state.TelemetryEnabled) lines.AddRange([Marker, $"{TelemetryKey} = 1"]);
        return string.Join(newline, lines) + newline;
    }

    /// <summary>Removes every line this app added (marker plus the line after it).</summary>
    public static string Remove(string text)
    {
        var lines = SplitLines(text);
        var kept = RemoveOurs(lines, key: null);
        if (kept.Count == lines.Count) return text;
        var newline = text.Contains("\r\n", StringComparison.Ordinal) ? "\r\n" : "\n";
        return kept.Count == 0 ? "" : string.Join(newline, kept) + newline;
    }

    /// <summary>The channel's <c>user.cfg</c>, found regardless of case (the launcher writes <c>USER.cfg</c>); null when there is none.</summary>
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

    /// <summary>Contents of the channel's <c>user.cfg</c>; empty when there is none.</summary>
    public static string Read(string channelDir) => Find(channelDir) is { } path ? BuildManifest.ReadShared(path) : "";

    /// <summary>Writes the channel's <c>user.cfg</c> (the existing file, else a new <c>user.cfg</c>).</summary>
    public static void Write(string channelDir, string text) =>
        Settings.AtomicFile.WriteAllText(Find(channelDir) ?? Path.Combine(channelDir, "user.cfg"), text);

    private static IEnumerable<(string Key, string Value, bool Ours)> Entries(string text)
    {
        var lines = SplitLines(text);
        for (var i = 0; i < lines.Count; i++)
        {
            var line = StripComment(lines[i]);
            var match = EntryRegex().Match(line);
            if (match.Success) yield return (match.Groups[1].Value, match.Groups[2].Value, i > 0 && IsMarker(lines[i - 1]));
        }
    }

    /// <summary>Drops marker lines and the line after each, when that line sets <paramref name="key"/> (or any key when null).</summary>
    private static List<string> RemoveOurs(List<string> lines, string? key)
    {
        var result = new List<string>(lines.Count);
        for (var i = 0; i < lines.Count; i++)
        {
            if (IsMarker(lines[i]) && i + 1 < lines.Count)
            {
                var match = EntryRegex().Match(StripComment(lines[i + 1]));
                if (key is null || (match.Success && match.Groups[1].Value.Equals(key, StringComparison.OrdinalIgnoreCase)))
                {
                    i++;
                    continue;
                }
            }
            else if (IsMarker(lines[i]) && key is null)
            {
                continue;
            }
            result.Add(lines[i]);
        }
        return result;
    }

    private static bool IsMarker(string line) =>
        line.Trim() is var trimmed
        && (trimmed.Equals(Marker, StringComparison.OrdinalIgnoreCase) || trimmed.Equals(LegacyMarker, StringComparison.OrdinalIgnoreCase));

    private static List<string> SplitLines(string text)
    {
        if (text.Length == 0) return [];
        var lines = text.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n').ToList();
        if (lines[^1].Length == 0) lines.RemoveAt(lines.Count - 1); // the final newline
        return lines;
    }

    private static string StripComment(string line)
    {
        foreach (var marker in new[] { "--", ";" })
        {
            var i = line.IndexOf(marker, StringComparison.Ordinal);
            if (i >= 0) line = line[..i];
        }
        return line;
    }

    /// <summary><c>key = value</c> or <c>key value</c>, like <see cref="GamePaths.ParseUserCfgPort"/>.</summary>
    [GeneratedRegex(@"^\s*([A-Za-z0-9_.]+)\s*(?:=\s*|\s+)(\S+)\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex EntryRegex();
}
