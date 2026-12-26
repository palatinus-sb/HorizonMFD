namespace ScDataTunnel.Core.Settings;

/// <summary>
/// Writes a file as a whole: to a temp file next to it, then moved into place, so nobody reads half
/// of it. When that fails, the file is as it was and the temp file is gone.
/// </summary>
internal static class AtomicFile
{
    public static void WriteAllText(string path, string contents) => Write(path, temp => File.WriteAllText(temp, contents));

    /// <param name="overwrite">False: fails when there is a file at <paramref name="path"/> already.</param>
    public static void WriteAllBytes(string path, byte[] contents, bool overwrite = true) =>
        Write(path, temp => File.WriteAllBytes(temp, contents), overwrite);

    /// <param name="write">Writes the contents to the path it is given.</param>
    public static void Write(string path, Action<string> write, bool overwrite = true)
    {
        var temp = path + ".tmp";
        try
        {
            write(temp);
            File.Move(temp, path, overwrite);
        }
        catch
        {
            Discard(temp);
            throw;
        }
    }

    /// <summary>Deletes the temp file. When that fails too, the write's own error is the one to report.</summary>
    private static void Discard(string temp)
    {
        try
        {
            File.Delete(temp);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }
}
