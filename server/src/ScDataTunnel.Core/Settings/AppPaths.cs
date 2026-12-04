namespace ScDataTunnel.Core.Settings;

/// <summary>Per-user folders: <c>%APPDATA%\StarMFD</c> on Windows, <c>~/.config/StarMFD</c> on Linux.</summary>
public static class AppPaths
{
    public const string AppName = "StarMFD";

    public static string AppDataDir { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppName);

    public static string LogDir => Path.Combine(AppDataDir, "logs");

    /// <summary>
    /// Manual backups (settings page): in Documents, not the app data folder, so they outlive an
    /// uninstall that removes that folder.
    /// </summary>
    public static string BackupDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), AppName, "backups");

    /// <summary>Resolves a possibly relative directory against the app's base directory, then the working directory.</summary>
    /// <remarks>The result has no trailing separator (except for a drive root).</remarks>
    public static string ResolveDir(string dir)
    {
        if (Path.IsPathRooted(dir)) return Full(dir);
        var nextToApp = Full(Path.Combine(AppContext.BaseDirectory, dir));
        return Directory.Exists(nextToApp) ? nextToApp : Full(dir);
    }

    private static string Full(string dir) => Path.TrimEndingDirectorySeparator(Path.GetFullPath(dir));

    /// <summary>The app's name before it became StarMFD: its folders are moved over on first start.</summary>
    public const string LegacyAppName = "sc-data-tunnel";

    /// <summary>
    /// Moves the data folder (<c>%APPDATA%\sc-data-tunnel</c>) and the backups' parent folder
    /// (<c>Documents\sc-data-tunnel</c>) to their StarMFD names, each only when the new one doesn't
    /// exist yet. Run before anything writes to the new folders (the log does). Returns what happened,
    /// for the log; a move that fails leaves the old folder where it is.
    /// </summary>
    public static IReadOnlyList<string> MigrateLegacyFolders() =>
    [
        .. MoveFolder(Environment.SpecialFolder.ApplicationData),
        .. MoveFolder(Environment.SpecialFolder.MyDocuments),
    ];

    internal static IEnumerable<string> MoveFolder(Environment.SpecialFolder root) =>
        MoveFolder(Environment.GetFolderPath(root));

    internal static IEnumerable<string> MoveFolder(string parent)
    {
        if (parent.Length == 0) yield break;
        var from = Path.Combine(parent, LegacyAppName);
        var to = Path.Combine(parent, AppName);
        if (!Directory.Exists(from) || Directory.Exists(to)) yield break;
        string message;
        try
        {
            Directory.Move(from, to);
            message = $"Moved {from} to {to}";
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            message = $"Could not move {from} to {to}: {ex.Message}";
        }
        yield return message;
    }
}
