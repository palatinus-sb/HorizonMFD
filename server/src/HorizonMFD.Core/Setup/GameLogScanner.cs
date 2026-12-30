using System.Text;
using HorizonMFD.Core.GameLog;

namespace HorizonMFD.Core.Setup;

/// <summary>
/// Watches a channel's <c>Game.log</c> for the line the game writes once its telemetry gRPC service
/// is up. Reads only what was appended since the last call, since the log
/// grows to many MB over a session.
/// </summary>
public sealed class GameLogScanner
{
    public const string RegisteredLine = "Service 'sc.game.telemetry.v1.GameTelemetryService' registered";

    /// <summary>Upper bound per call, so a huge log is caught up over a few calls instead of one long read.</summary>
    internal const int MaxReadPerCall = 8 * 1024 * 1024;

    private readonly object _lock = new();
    private LogTail? _tail;
    private DateTimeOffset? _session;
    private string _carry = "";
    private bool _found;

    /// <summary>
    /// True once the log of <paramref name="sessionStartedAt"/>'s session contains
    /// <see cref="RegisteredLine"/>. A new session or a rewritten (shorter) log starts over.
    /// </summary>
    public bool HasRegistered(string channelDir, DateTimeOffset sessionStartedAt)
    {
        var path = Path.Combine(channelDir, Game.GameLogHeader.FileName);
        lock (_lock)
        {
            if (!string.Equals(path, _tail?.Path, StringComparison.OrdinalIgnoreCase) || sessionStartedAt != _session)
            {
                Reset(path, sessionStartedAt);
            }
            if (_found) return true;
            try
            {
                var (data, restarted) = _tail!.Read(MaxReadPerCall);
                if (restarted) _carry = "";
                // Latin-1 maps every byte to one char, so a multi-byte character split across two
                // reads can't shift anything; the line we look for is plain ASCII.
                var text = _carry + Encoding.Latin1.GetString(data);
                _found = text.Contains(RegisteredLine, StringComparison.Ordinal);
                _carry = text.Length > RegisteredLine.Length ? text[^RegisteredLine.Length..] : text;
                return _found;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                return false;
            }
        }
    }

    private void Reset(string path, DateTimeOffset session)
    {
        _tail = new LogTail(path);
        _session = session;
        _carry = "";
        _found = false;
    }
}
