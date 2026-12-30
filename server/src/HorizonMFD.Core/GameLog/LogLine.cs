using System.Globalization;
using System.Text.RegularExpressions;

namespace HorizonMFD.Core.GameLog;

/// <summary>A line the trackers may want, without its timestamp and tag.</summary>
/// <param name="Tag">What stands in the line's angle brackets, one of <see cref="LogTags"/>.</param>
/// <param name="Body">The rest. A notification that runs over several lines is joined into one.</param>
public sealed record LogLine(DateTimeOffset At, string Tag, string Body)
{
    private LogNotification? _notification;

    /// <summary>The notification in a <see cref="LogTags.Notification"/> line; null for other lines.</summary>
    public LogNotification? Notification => Tag == LogTags.Notification ? _notification ??= LogNotification.Parse(Body) : null;
}

/// <summary>The tags of the lines that are read; every other line is skipped unparsed.</summary>
public static class LogTags
{
    public const string Attachment = "AttachmentReceived";
    public const string StoreItem = "StoreItem";
    public const string Notification = "SHUDEvent_OnNotification";
    public const string ObjectiveUpserted = "ObjectiveUpserted";
    public const string EndMission = "EndMission";
    public const string MissionEnded = "MissionEnded";
    public const string MissionMarker = "CLocalMissionPhaseMarker::CreateMarker";
    public const string VehicleDestroyed = "Vehicle Destroyed";
    public const string QuantumTarget = "Player Selected Quantum Target - Local";
    public const string QuantumArrived = "Quantum Drive Arrived - Arrived at Final Destination";
    public const string Character = "AccountLoginCharacterStatus_Character";
    public const string Connected = "Channel Connection Complete";

    /// <summary>Not a tag in the log: the untagged line <c>Requesting game mode …</c>.</summary>
    public const string GameMode = "Requesting game mode";

    /// <summary>The tags that stand in angle brackets in the log.</summary>
    internal static readonly string[] Bracketed =
        [Attachment, StoreItem, Notification, ObjectiveUpserted, EndMission, MissionEnded, MissionMarker, VehicleDestroyed, QuantumTarget, QuantumArrived, Character, Connected];
}

/// <summary>A message the game showed on the HUD.</summary>
/// <param name="Text">Without markup, line breaks and the colon the game ends it with.</param>
/// <param name="MissionId">Null when it is about no contract.</param>
/// <param name="ObjectiveId">Null when it is about no objective.</param>
public sealed partial record LogNotification(string Text, string? MissionId, string? ObjectiveId)
{
    /// <summary>What stands before the first colon, e.g. "New Objective"; empty without one.</summary>
    public string Kind => Text.IndexOf(':') is >= 0 and var i ? Text[..i].Trim() : "";

    /// <summary>What stands after the first colon, or the whole text without one.</summary>
    public string Subject => Text.IndexOf(':') is >= 0 and var i ? Text[(i + 1)..].Trim() : Text;

    internal static LogNotification? Parse(string body)
    {
        var m = NotificationRegex().Match(body);
        return m.Success ? new LogNotification(Clean(m.Groups[1].Value), Id(m.Groups[2].Value), Id(m.Groups[3].Value)) : null;
    }

    /// <summary>Drops the markup (<c>&lt;EM4&gt;</c>), shows a placeholder the game left in (<c>~mission(…)</c>) as "…", and trims.</summary>
    internal static string Clean(string text)
    {
        text = PlaceholderRegex().Replace(MarkupRegex().Replace(text, ""), "…");
        text = SpaceRegex().Replace(text, " ").Trim();
        return text.EndsWith(':') ? text[..^1].TrimEnd() : text;
    }

    /// <summary>The game writes an empty or all-zero id for "none".</summary>
    internal static string? Id(string id) => id.All(c => c is '0' or '-') ? null : id;

    [GeneratedRegex(@"^Added notification ""(.*)"" \[\d+\] to queue\..*?MissionId: \[([^\]]*)\], ObjectiveId: \[([^\]]*)\]", RegexOptions.CultureInvariant)]
    private static partial Regex NotificationRegex();

    [GeneratedRegex(@"</?[A-Za-z]+\d*>", RegexOptions.CultureInvariant)]
    private static partial Regex MarkupRegex();

    [GeneratedRegex(@"~\w+\([^)]*\)", RegexOptions.CultureInvariant)]
    private static partial Regex PlaceholderRegex();

    [GeneratedRegex(@"\s+", RegexOptions.CultureInvariant)]
    private static partial Regex SpaceRegex();
}

/// <summary>Turns the log's bytes into <see cref="LogLine"/>s, keeping what a read cut off for the next one.</summary>
public sealed partial class LogLineReader
{
    /// <summary>A notification's text can hold line breaks; one that doesn't end within this many lines is dropped.</summary>
    internal const int MaxNotificationLines = 10;

    /// <summary>Longer than any line that is read; what doesn't end by then is dropped.</summary>
    private const int MaxLineBytes = 256 * 1024;

    private static readonly byte[][] Tags = LogTags.Bracketed.Select(t => System.Text.Encoding.ASCII.GetBytes($"<{t}>")).ToArray();

    private byte[] _carry = [];
    private (DateTimeOffset At, string Body, int Lines)? _open;

    public void Reset()
    {
        _carry = [];
        _open = null;
    }

    /// <summary>The lines that ended in <paramref name="data"/>, in order.</summary>
    public IReadOnlyList<LogLine> Read(byte[] data)
    {
        if (data.Length == 0) return [];
        var bytes = _carry.Length == 0 ? data : [.. _carry, .. data];
        var lines = new List<LogLine>();
        var start = 0;
        while (bytes.AsSpan(start).IndexOf((byte)'\n') is >= 0 and var length)
        {
            ReadLine(bytes.AsSpan(start, length).TrimEnd((byte)'\r'), lines);
            start += length + 1;
        }
        _carry = bytes.Length - start > MaxLineBytes ? [] : bytes[start..];
        return lines;
    }

    private void ReadLine(ReadOnlySpan<byte> line, List<LogLine> lines)
    {
        var timeEnd = TimeEnd(line);
        var rest = timeEnd == 0 ? line : line[(timeEnd + 1)..].TrimStart((byte)' ');
        var tag = TagOf(rest, out var body);
        if (_open is { } open)
        {
            // The next lines of a notification have a timestamp too, but no tag.
            if (tag is null && !rest.StartsWith("["u8) && open.Lines < MaxNotificationLines)
            {
                Notification(open.At, open.Body + " " + Text(rest), open.Lines + 1, lines);
                return;
            }
            _open = null;
        }
        if (tag is null || timeEnd == 0 || !TryTime(line[1..timeEnd], out var at)) return;
        if (tag == LogTags.Notification) Notification(at, Text(body), 1, lines);
        else lines.Add(new LogLine(at, tag, Text(body)));
    }

    private void Notification(DateTimeOffset at, string body, int count, List<LogLine> lines)
    {
        var done = QueuedRegex().IsMatch(body);
        _open = done || !body.StartsWith("Added notification \"", StringComparison.Ordinal) ? null : (at, body, count);
        if (done) lines.Add(new LogLine(at, LogTags.Notification, body));
    }

    /// <summary>Where the <c>&gt;</c> of <c>&lt;2026-11-24T20:10:31.452Z&gt;</c> stands; 0 for a line without a timestamp.</summary>
    private static int TimeEnd(ReadOnlySpan<byte> line) =>
        line.Length > 20 && line[0] == '<' && line[5] == '-' && line[11] == 'T' ? Math.Max(0, line[..Math.Min(line.Length, 40)].IndexOf((byte)'>')) : 0;

    private static string? TagOf(ReadOnlySpan<byte> rest, out ReadOnlySpan<byte> body)
    {
        body = rest;
        if (rest.StartsWith("Requesting game mode"u8))
        {
            body = rest["Requesting game mode"u8.Length..].TrimStart((byte)' ');
            return LogTags.GameMode;
        }
        // The level comes first: [Notice] <Tag>
        while (rest.Length > 0 && rest[0] == '[' && rest.IndexOf((byte)']') is > 0 and var end) rest = rest[(end + 1)..].TrimStart((byte)' ');
        if (rest.Length == 0 || rest[0] != '<') return null;
        for (var i = 0; i < Tags.Length; i++)
        {
            if (!rest.StartsWith(Tags[i])) continue;
            body = rest[Tags[i].Length..].TrimStart((byte)' ');
            return LogTags.Bracketed[i];
        }
        return null;
    }

    private static string Text(ReadOnlySpan<byte> bytes) => System.Text.Encoding.UTF8.GetString(bytes);

    private static bool TryTime(ReadOnlySpan<byte> time, out DateTimeOffset at) =>
        DateTimeOffset.TryParse(Text(time), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out at);

    [GeneratedRegex(@""" \[\d+\] to queue\.", RegexOptions.CultureInvariant)]
    private static partial Regex QueuedRegex();
}
