using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Game;

/// <summary>
/// Finds installs from the settings, the running exe, the RSI Launcher log and the default folder;
/// finds the running game by process name. Only reads process info and files, never the game's memory.
/// </summary>
public sealed partial class WindowsGameLocator(string? configuredRoot, ILogger<WindowsGameLocator>? logger = null) : IGameLocator
{
    private const string ProcessName = "StarCitizen";
    private const uint ProcessQueryLimitedInformation = 0x1000;

    public IReadOnlyList<RunningGame> FindRunning()
    {
        var result = new List<RunningGame>();
        foreach (var process in Process.GetProcessesByName(ProcessName))
        {
            using (process)
            {
                var path = TryGetImagePath(process.Id);
                result.Add(new RunningGame(process.Id, path, GamePaths.ChannelFromExe(path), TryGetStartTime(process)));
            }
        }
        return result;
    }

    public GameLogHeader? ReadSessionLog(GameInstall install) => GameLogHeader.TryRead(install.Dir);

    /// <summary>Needs only limited query access (GetProcessTimes), like the image path.</summary>
    private static DateTimeOffset? TryGetStartTime(Process process)
    {
        try
        {
            return new DateTimeOffset(process.StartTime.ToUniversalTime(), TimeSpan.Zero);
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
        {
            return null;
        }
    }

    public IReadOnlyList<GameInstall> FindInstalls(IEnumerable<string> extraRoots)
    {
        var roots = new List<string>();
        void Add(string? root)
        {
            if (string.IsNullOrWhiteSpace(root)) return;
            // Trim after GetFullPath: "C:\" trimmed first becomes "C:", the current folder on drive C.
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
            if (!roots.Contains(full, StringComparer.OrdinalIgnoreCase)) roots.Add(full);
        }

        Add(configuredRoot);
        foreach (var root in extraRoots) Add(root);
        foreach (var root in LauncherLogRoots().Reverse()) Add(root);
        Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Roberts Space Industries", "StarCitizen"));

        var installs = new List<GameInstall>();
        foreach (var root in roots)
        {
            if (!Directory.Exists(root)) continue;
            IEnumerable<string> channelDirs;
            try
            {
                channelDirs = Directory.EnumerateDirectories(root).ToArray();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                continue;
            }
            foreach (var dir in channelDirs)
            {
                var exe = Path.Combine(dir, "Bin64", "StarCitizen.exe");
                if (!File.Exists(exe)) continue;
                var channel = Path.GetFileName(dir).ToUpperInvariant();
                if (installs.Any(i => i.Channel == channel)) continue; // first root wins
                installs.Add(new GameInstall(channel, dir, exe, BuildManifest.TryRead(dir), GamePaths.ReadUserCfgPort(dir)));
            }
        }
        return installs;
    }

    private IReadOnlyList<string> LauncherLogRoots()
    {
        var log = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "rsilauncher", "logs", "log.log");
        try
        {
            return File.Exists(log) ? GamePaths.ParseLauncherLog(BuildManifest.ReadShared(log)) : [];
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.LogDebug(ex, "Could not read the launcher log");
            return [];
        }
    }

    /// <summary>
    /// Limited query access is granted even for protected/anti-cheat processes, unlike
    /// <see cref="Process.MainModule"/> which needs PROCESS_VM_READ.
    /// </summary>
    private static unsafe string? TryGetImagePath(int pid)
    {
        if (!OperatingSystem.IsWindows()) return null;
        var handle = OpenProcess(ProcessQueryLimitedInformation, false, (uint)pid);
        if (handle == IntPtr.Zero) return null;
        try
        {
            var buffer = new char[32768];
            var size = (uint)buffer.Length;
            fixed (char* p = buffer)
            {
                return QueryFullProcessImageName(handle, 0, p, ref size) ? new string(buffer, 0, (int)size) : null;
            }
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    private static partial IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inheritHandle, uint processId);

    [LibraryImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool QueryFullProcessImageName(IntPtr process, uint flags, char* exeName, ref uint size);

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(IntPtr handle);
}
