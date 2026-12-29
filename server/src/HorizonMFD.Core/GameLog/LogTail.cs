namespace HorizonMFD.Core.GameLog;

/// <summary>
/// Reads what was appended to a file since the last call, while the game keeps it open for writing.
/// Not thread-safe.
/// </summary>
public sealed class LogTail(string path)
{
    private long _offset;

    public string Path { get; } = path;

    /// <summary>
    /// The next bytes, at most <paramref name="maxBytes"/>; empty when there are none or the file is
    /// missing. <c>Restarted</c>: the file got shorter, so it was rewritten and is read from the start.
    /// </summary>
    /// <exception cref="IOException">The file can't be read right now.</exception>
    /// <exception cref="UnauthorizedAccessException">The file can't be read right now.</exception>
    public (byte[] Data, bool Restarted) Read(int maxBytes)
    {
        if (!File.Exists(Path)) return ([], false);
        using var stream = new FileStream(Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var length = stream.Length;
        var restarted = length < _offset;
        if (restarted) _offset = 0;
        var buffer = new byte[(int)Math.Min(maxBytes, length - _offset)];
        stream.Seek(_offset, SeekOrigin.Begin);
        var read = stream.ReadAtLeast(buffer, buffer.Length, throwOnEndOfStream: false);
        _offset += read;
        return (read == buffer.Length ? buffer : buffer[..read], restarted);
    }
}
