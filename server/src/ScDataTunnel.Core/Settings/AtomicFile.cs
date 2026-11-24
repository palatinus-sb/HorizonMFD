namespace ScDataTunnel.Core.Settings;

internal static class AtomicFile
{
    /// <summary>Writes to a temp file next to <paramref name="path"/>, then moves it into place.</summary>
    public static void WriteAllText(string path, string contents)
    {
        var temp = path + ".tmp";
        File.WriteAllText(temp, contents);
        File.Move(temp, path, overwrite: true);
    }
}
