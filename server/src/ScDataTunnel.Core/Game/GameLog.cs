using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace ScDataTunnel.Core.Game;

/// <summary>
/// The header of a channel's <c>Game.log</c>, written by the game at launch. It describes the
/// session that is actually running, even when the launcher has since patched the files on disk.
/// </summary>
/// <example>
/// <code>
/// &lt;2026-11-24T20:10:31.452Z&gt; BackupNameAttachment=" Build(13220821) 24 Nov 26 (21 10 24)"  -- used by backup system
/// &lt;2026-11-24T20:10:31.452Z&gt; Log started on Tue Nov 24 20:10:31 2026
/// &lt;2026-11-24T20:10:31.452Z&gt; Executable: D:\Games\Star Citizen\StarCitizen\LIVE\Bin64\StarCitizen.exe
/// &lt;2026-11-24T20:10:31.452Z&gt; FileVersion: 4.10.201.48085
/// </code>
/// </example>
public sealed partial record GameLogHeader(DateTimeOffset StartedAt, string? Changelist, string? Version, string? ExePath)
{
    public const string FileName = "Game.log";

    /// <summary>The header is in the first few lines; never read more than this of a log that can grow to many MB.</summary>
    internal const int MaxHeaderBytes = 64 * 1024;

    private const int MaxHeaderLines = 200;

    /// <summary>Null unless the text starts with a timestamped line and names a changelist or version.</summary>
    public static GameLogHeader? Parse(string text)
    {
        DateTimeOffset? startedAt = null;
        string? changelist = null, version = null, exe = null;
        var lines = 0;
        foreach (var raw in text.Split('\n'))
        {
            if (++lines > MaxHeaderLines) break;
            var line = raw.TrimEnd('\r');
            var ts = TimestampRegex().Match(line);
            if (!ts.Success) continue;
            if (startedAt is null)
            {
                if (!DateTimeOffset.TryParse(ts.Groups[1].Value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed)) return null;
                startedAt = parsed;
            }
            var body = line[ts.Length..];
            if (changelist is null && BuildRegex().Match(body) is { Success: true } b) changelist = b.Groups[1].Value;
            else if (version is null && FileVersionRegex().Match(body) is { Success: true } v) version = v.Groups[1].Value;
            else if (exe is null && ExecutableRegex().Match(body) is { Success: true } e) exe = e.Groups[1].Value.Trim();
            if (changelist is not null && version is not null && exe is not null) break;
        }
        return startedAt is { } start && (changelist is not null || version is not null)
            ? new GameLogHeader(start, changelist, version, exe)
            : null;
    }

    /// <summary>Reads the header of <c>&lt;channelDir&gt;\Game.log</c>; null when missing or unreadable.</summary>
    public static GameLogHeader? TryRead(string channelDir)
    {
        var path = Path.Combine(channelDir, FileName);
        try
        {
            if (!File.Exists(path)) return null;
            // The game keeps the log open for writing.
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var buffer = new byte[MaxHeaderBytes];
            var read = stream.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
            return Parse(Encoding.UTF8.GetString(buffer, 0, read));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// True when this header can belong to <paramref name="running"/>: started no earlier than the
    /// process (with a minute of clock slack) and from the same exe. An older log left over from the
    /// previous session fails this until the game rewrites it. Unknown values don't reject.
    /// </summary>
    public bool BelongsTo(RunningGame running)
    {
        if (running.StartedAt is { } processStart && StartedAt < processStart - TimeSpan.FromMinutes(1)) return false;
        return ExePath is null || running.ExePath is null || string.Equals(ExePath, running.ExePath, StringComparison.OrdinalIgnoreCase);
    }

    [GeneratedRegex(@"^<(\d{4}-\d{2}-\d{2}T[^>]+)>\s?", RegexOptions.CultureInvariant)]
    private static partial Regex TimestampRegex();

    [GeneratedRegex(@"\bBuild\((\d+)\)", RegexOptions.CultureInvariant)]
    private static partial Regex BuildRegex();

    [GeneratedRegex(@"^FileVersion:\s*(\S+)", RegexOptions.CultureInvariant)]
    private static partial Regex FileVersionRegex();

    [GeneratedRegex(@"^Executable:\s*(.+)$", RegexOptions.CultureInvariant)]
    private static partial Regex ExecutableRegex();
}
