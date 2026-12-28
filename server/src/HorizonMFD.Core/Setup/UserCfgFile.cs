using System.Text;
using HorizonMFD.Core.Game;

namespace HorizonMFD.Core.Setup;

/// <summary>What a channel's <c>user.cfg</c> says about telemetry.</summary>
/// <param name="Port">The gRPC port it sets, if any (last line wins).</param>
/// <param name="PortIsOurs">The port line was added by this app.</param>
/// <param name="TelemetryEnabled"><c>server.game.telemetry.enabled</c> is 1.</param>
/// <param name="RequiredPort">The port the app connects to, when fixed by <c>grpcAddress</c>; null when any port works.</param>
/// <param name="Actions">What <c>server.game.telemetry.trigger.actions.enabled</c> is set to; null when it isn't there.</param>
/// <param name="ActionsInGame">The game's own options allow game actions, so <c>user.cfg</c> needs no line for them.</param>
public sealed record UserCfgState(int? Port, bool PortIsOurs, bool TelemetryEnabled, int? RequiredPort, string? Actions = null, bool ActionsInGame = false)
{
    public bool PortOk => Port is not null && (RequiredPort is null || Port == RequiredPort);

    /// <summary>A line the user wrote sets a different port than <c>grpcAddress</c>: not changed automatically.</summary>
    public bool PortConflict => Port is not null && !PortIsOurs && RequiredPort is { } required && Port != required;

    public bool TelemetryOk => PortOk && TelemetryEnabled;

    /// <summary>Game actions are allowed, or the user has a line that turns them off.</summary>
    public bool ActionsOk => Actions is not null || ActionsInGame;

    public bool Ok => TelemetryOk && ActionsOk;
}

/// <summary>
/// Reads and edits the telemetry cvars in a channel's <c>user.cfg</c>.
/// Lines this app adds are preceded by a <see cref="Marker"/> comment line, so
/// <see cref="Remove"/> takes out exactly those and nothing the user wrote.
/// </summary>
public static class UserCfgFile
{
    public const string Marker = "-- added by HorizonMFD";
    public const string PortKey = UserCfg.PortKey;
    public const string TelemetryKey = "server.game.telemetry.enabled";
    /// <summary>Lets the app trigger game actions. Setup adds it unless the file says 0; telemetry works without it.</summary>
    public const string ActionsKey = GamePaths.TriggerActionsCvar;

    /// <summary>Added to the file's name for the copy made before this app first changes it.</summary>
    public const string BackupSuffix = ".before-horizonmfd";

    public static UserCfgState Check(string text, int? requiredPort, bool actionsInGame = false)
    {
        int? port = null;
        var portIsOurs = false;
        string? telemetry = null;
        string? actions = null;
        var lines = SplitLines(text);
        for (var i = 0; i < lines.Count; i++)
        {
            if (UserCfg.ParseLine(lines[i]) is not { } entry) continue;
            if (UserCfg.PortOf(entry) is { } p)
            {
                port = p;
                portIsOurs = i > 0 && IsMarker(lines[i - 1]);
            }
            else if (entry.Key.Equals(TelemetryKey, StringComparison.OrdinalIgnoreCase))
            {
                telemetry = entry.Value;
            }
            else if (entry.Key.Equals(ActionsKey, StringComparison.OrdinalIgnoreCase))
            {
                actions = entry.Value;
            }
        }
        return new UserCfgState(port, portIsOurs, telemetry == "1", requiredPort, actions, actionsInGame);
    }

    /// <summary>
    /// Adds what is missing: the port (<paramref name="requiredPort"/>, else <paramref name="defaultPort"/>)
    /// unless a usable one is set, and <c>server.game.telemetry.enabled 1</c>. A port line of ours with
    /// the wrong value is replaced; a conflicting line of the user's is left alone (see
    /// <see cref="UserCfgState.PortConflict"/>). Returns the text unchanged when nothing is missing.
    /// Game actions are turned on too, unless the file already has a line for them or the game's own
    /// options allow them (<paramref name="actionsInGame"/>).
    /// </summary>
    public static string Apply(string text, int defaultPort, int? requiredPort, bool actionsInGame = false)
    {
        var state = Check(text, requiredPort, actionsInGame);
        if (state.Ok || (state.PortConflict && state.TelemetryEnabled)) return text;

        var set = new List<(string Key, string Value)>();
        if (!state.PortOk && !state.PortConflict) set.Add((PortKey, $"{requiredPort ?? defaultPort}"));
        if (!state.TelemetryEnabled) set.Add((TelemetryKey, "1"));
        if (!state.ActionsOk) set.Add((ActionsKey, "1"));
        return Set(text, set);
    }

    /// <summary>
    /// Adds <c>server.game.telemetry.trigger.actions.enabled 1</c>, also after a line that turns it
    /// off (the last one wins): only for a user who asked for it. Unchanged when it is on.
    /// </summary>
    public static string AllowActions(string text) => Check(text, null).Actions == "1" ? text : Set(text, [(ActionsKey, "1")]);

    /// <summary>Adds marked lines at the end, in place of the ones this app added for the same keys.</summary>
    private static string Set(string text, IReadOnlyList<(string Key, string Value)> entries)
    {
        var newline = text.Contains("\r\n", StringComparison.Ordinal) || text.Length == 0 ? "\r\n" : "\n";
        var lines = RemoveOurs(SplitLines(text), [.. entries.Select(e => e.Key)]);
        while (lines.Count > 0 && lines[^1].Trim().Length == 0) lines.RemoveAt(lines.Count - 1);
        foreach (var (key, value) in entries) lines.AddRange([Marker, $"{key} = {value}"]);
        return string.Join(newline, lines) + newline;
    }

    /// <summary>
    /// Removes every line this app added: our markers, and the line after each when it sets one of
    /// our keys. Another line there is one the user wrote.
    /// </summary>
    public static string Remove(string text)
    {
        var lines = SplitLines(text);
        var kept = RemoveOurs(lines, PortKey, TelemetryKey, ActionsKey).Where(line => !IsMarker(line)).ToList();
        if (kept.Count == lines.Count) return text;
        var newline = text.Contains("\r\n", StringComparison.Ordinal) ? "\r\n" : "\n";
        return kept.Count == 0 ? "" : string.Join(newline, kept) + newline;
    }

    /// <summary>Contents of the channel's <c>user.cfg</c>; empty when there is none.</summary>
    public static string Read(string channelDir) => UserCfg.Find(channelDir) is { } path ? ReadFile(path).Text : "";

    /// <summary>
    /// Writes the channel's <c>user.cfg</c> (the existing file, else a new <c>user.cfg</c>). The file
    /// is copied before the first change, since it holds the user's own game settings, and keeps its encoding.
    /// </summary>
    public static void Write(string channelDir, string text)
    {
        var existing = UserCfg.Find(channelDir);
        if (existing is not null && !File.Exists(existing + BackupSuffix)) File.Copy(existing, existing + BackupSuffix);
        var encoding = existing is null ? Encoding.Latin1 : ReadFile(existing).Encoding;
        Settings.AtomicFile.Write(existing ?? Path.Combine(channelDir, "user.cfg"), temp => File.WriteAllText(temp, text, encoding));
    }

    /// <summary>
    /// The file's text, and the encoding that writes it back byte for byte: the one its byte order mark
    /// names, else Latin-1. Without a mark it can be UTF-8 or any Windows code page; Latin-1 has a
    /// character for every byte, and all this app looks for and adds is ASCII.
    /// </summary>
    private static (string Text, Encoding Encoding) ReadFile(string path)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream, Encoding.Latin1, detectEncodingFromByteOrderMarks: true);
        var text = reader.ReadToEnd();
        return (text, reader.CurrentEncoding);
    }

    /// <summary>Deletes the copy <see cref="Write"/> made once the file says the same again.</summary>
    public static void DropBackup(string channelDir)
    {
        if (UserCfg.Find(channelDir) is not { } path || !File.Exists(path + BackupSuffix)) return;
        // The last line may have got a newline.
        if (ReadFile(path).Text.TrimEnd() == ReadFile(path + BackupSuffix).Text.TrimEnd()) File.Delete(path + BackupSuffix);
    }

    /// <summary>Drops the marker lines whose next line sets one of <paramref name="keys"/>, and that line.</summary>
    private static List<string> RemoveOurs(List<string> lines, params string[] keys)
    {
        var result = new List<string>(lines.Count);
        for (var i = 0; i < lines.Count; i++)
        {
            if (IsMarker(lines[i]) && i + 1 < lines.Count
                && UserCfg.ParseLine(lines[i + 1]) is { } entry
                && keys.Contains(entry.Key, StringComparer.OrdinalIgnoreCase))
            {
                i++;
                continue;
            }
            result.Add(lines[i]);
        }
        return result;
    }

    private static bool IsMarker(string line) =>
        line.Trim().Equals(Marker, StringComparison.OrdinalIgnoreCase);

    private static List<string> SplitLines(string text)
    {
        if (text.Length == 0) return [];
        var lines = text.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n').ToList();
        if (lines[^1].Length == 0) lines.RemoveAt(lines.Count - 1); // the final newline
        return lines;
    }
}
