namespace ScDataTunnel.Core.Settings;

/// <summary>Per-user folders: <c>%APPDATA%\sc-data-tunnel</c> on Windows, <c>~/.config/sc-data-tunnel</c> on Linux.</summary>
public static class AppPaths
{
    public const string AppName = "sc-data-tunnel";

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
}
