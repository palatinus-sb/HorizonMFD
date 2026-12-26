using System.Diagnostics;
using System.Runtime.Versioning;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Layouts;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Setup;

/// <summary>What the uninstaller may also remove, and whether each is there to remove.</summary>
/// <param name="Layouts">How many layouts removing the app data would delete.</param>
public sealed record UninstallFindings(bool FirewallRule, bool GameSetup, bool AppData, int Layouts);

/// <summary>
/// The uninstaller's "what else to remove" (the App's uninstall hook asks): the firewall rule, the
/// game setup changes (as <i>Disable telemetry</i> on <c>/setup</c>) and the app data folder.
/// Backups in Documents are never touched.
/// </summary>
/// <remarks>
/// Runs in Velopack's uninstall hook, before any of the app's services exist, and with 30 seconds
/// for everything including the question: every step is quick, and the firewall rule (which needs
/// admin rights, so a UAC prompt) is removed by a process that doesn't make the hook wait.
/// </remarks>
public sealed class UninstallCleanup(ISetupEnvironment environment, string appDataDir, string exePath, int port, IReadOnlyList<string> installDirs)
{
    /// <summary>For this PC: the installs found with the saved game folder, and the saved port.</summary>
    [SupportedOSPlatform("windows")]
    public static UninstallCleanup ForThisPc(string exePath)
    {
        var appData = AppPaths.AppDataDir;
        // Load would write a default settings file (and so the folder) when there is none.
        var settings = File.Exists(Path.Combine(appData, SettingsLoader.FileName)) ? TryLoad(appData) : new AppSettings();
        var installs = new WindowsGameLocator(settings.GameDir).FindInstalls([]).Select(i => i.Dir).ToList();
        return new UninstallCleanup(new WindowsSetupEnvironment(), appData, exePath, settings.HttpPort, installs);
    }

    private static AppSettings TryLoad(string appData)
    {
        try
        {
            return SettingsLoader.Load(appData);
        }
        catch (InvalidOperationException)
        {
            return new AppSettings();
        }
    }

    public UninstallFindings Detect()
    {
        var firewall = environment.ReadFirewall(exePath, port)?.Rules.Any(r => r.Name == Firewall.RuleName) ?? false;
        var gameSetup = environment.GetUserEnvVar(SetupChecker.EnvVar) is not null
            || installDirs.Any(dir => UserCfgFile.Read(dir) is var text && UserCfgFile.Remove(text) != text);
        var layoutsDir = Path.Combine(appDataDir, LayoutStore.DirName);
        var layouts = Directory.Exists(layoutsDir) ? Directory.EnumerateFiles(layoutsDir, "*.json").Count() : 0;
        return new UninstallFindings(firewall, gameSetup, Directory.Exists(appDataDir), layouts);
    }

    /// <summary>Removes the chosen items. Failures are skipped: the uninstall goes on regardless.</summary>
    public void Remove(bool firewall, bool gameSetup, bool appData)
    {
        if (gameSetup) Try(() => RemoveGameSetup(environment, installDirs));
        if (appData) Try(() => Directory.Delete(appDataDir, recursive: true));
        if (firewall) Try(StartFirewallRemoval);
    }

    /// <summary>
    /// Removes the environment variable and the <c>user.cfg</c> lines StarMFD added: the game
    /// stops serving telemetry. Shared with <i>Disable telemetry</i> on <c>/setup</c>.
    /// </summary>
    /// <returns>The folders whose <c>user.cfg</c> changed.</returns>
    public static IReadOnlyList<string> RemoveGameSetup(ISetupEnvironment environment, IEnumerable<string> installDirs)
    {
        environment.SetUserEnvVar(SetupChecker.EnvVar, null);
        var changed = new List<string>();
        foreach (var dir in installDirs)
        {
            var before = UserCfgFile.Read(dir);
            var after = UserCfgFile.Remove(before);
            if (after == before) continue;
            UserCfgFile.Write(dir, after);
            UserCfgFile.DropBackup(dir);
            changed.Add(dir);
        }
        return changed;
    }

    private static readonly string PowerShell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");

    /// <summary>
    /// Starts <see cref="Firewall.RemoveCommand"/> elevated through a PowerShell that isn't waited for:
    /// starting an elevated process directly blocks until the UAC prompt is answered.
    /// </summary>
    private void StartFirewallRemoval()
    {
        var arguments = Firewall.RemoveCommand(exePath).Replace("'", "''", StringComparison.Ordinal);
        var script = $"Start-Process -FilePath '{Firewall.Cmd}' -Verb RunAs -WindowStyle Hidden -ArgumentList '{arguments}'";
        using var _ = Process.Start(new ProcessStartInfo(PowerShell, ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
        {
            UseShellExecute = false,
            CreateNoWindow = true,
        });
    }

    private static void Try(Action action)
    {
        try
        {
            action();
        }
        catch (Exception)
        {
            // Best effort: whatever can't be removed stays, and the uninstall carries on.
        }
    }
}
