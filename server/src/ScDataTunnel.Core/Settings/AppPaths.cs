namespace ScDataTunnel.Core.Settings;

/// <summary>Per-user folders: <c>%APPDATA%\sc-data-tunnel</c> on Windows, <c>~/.config/sc-data-tunnel</c> on Linux.</summary>
public static class AppPaths
{
    public const string AppName = "sc-data-tunnel";

    public static string AppDataDir { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppName);

    public static string LogDir => Path.Combine(AppDataDir, "logs");

    /// <summary>Resolves a possibly relative directory against the app's base directory, then the working directory.</summary>
    public static string ResolveDir(string dir)
    {
        if (Path.IsPathRooted(dir)) return Path.GetFullPath(dir);
        var nextToApp = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, dir));
        return Directory.Exists(nextToApp) ? nextToApp : Path.GetFullPath(dir);
    }
}
