namespace ScDataTunnel.Core.Setup;

/// <summary>The running RSI Launcher (its main process).</summary>
public sealed record LauncherProcess(int Pid, string? ExePath, DateTimeOffset? StartedAt);

/// <summary>
/// What the setup assistant reads and changes outside the game folder (docs/PLAN.md 2.9): the user
/// environment and the RSI Launcher. Platform-specific, like <c>IGameLocator</c>.
/// </summary>
public interface ISetupEnvironment
{
    /// <summary>False where the assistant can't check or fix anything (e.g. Linux, for now).</summary>
    bool IsSupported { get; }

    /// <summary>A variable from the user environment (not this process's, which is fixed at start).</summary>
    string? GetUserEnvVar(string name);

    /// <summary>Sets (or with null removes) a user environment variable and tells running apps about it.</summary>
    void SetUserEnvVar(string name, string? value);

    /// <summary>
    /// When the user environment last changed. There is no per-variable timestamp, so this stands
    /// in for "when the variable was set".
    /// </summary>
    DateTimeOffset? UserEnvLastWrite();

    LauncherProcess? FindLauncher();

    /// <summary>
    /// TCP ports <paramref name="pid"/> is listening on, from the system's connection table (the
    /// process itself is never opened). Null when it can't be told.
    /// </summary>
    IReadOnlyList<int>? ListeningPorts(int pid);

    /// <summary>
    /// Closes every launcher process (including the one behind its tray icon) and starts it again
    /// with <paramref name="environment"/> added to its environment. Returns false with a reason when
    /// it could not.
    /// </summary>
    Task<(bool Ok, string Message)> RestartLauncherAsync(
        LauncherProcess launcher, IReadOnlyDictionary<string, string> environment, CancellationToken ct);

    /// <summary>
    /// The inbound firewall rules that apply to <paramref name="exePath"/> or TCP <paramref name="port"/>
    /// (see <see cref="Firewall.Applies"/>). Reading needs no admin rights. Null when they can't be read.
    /// </summary>
    FirewallState? ReadFirewall(string exePath, int port);

    /// <summary>
    /// Replaces the app's firewall rules with one that lets devices on private networks reach
    /// <paramref name="port"/>. Asks for admin rights (UAC); false with a reason when not applied.
    /// </summary>
    Task<(bool Ok, string Message)> AllowThroughFirewallAsync(string exePath, int port, CancellationToken ct);
}

/// <summary>Platforms the assistant doesn't support yet.</summary>
public sealed class NoSetupEnvironment : ISetupEnvironment
{
    public bool IsSupported => false;
    public string? GetUserEnvVar(string name) => null;
    public void SetUserEnvVar(string name, string? value) => throw new PlatformNotSupportedException();
    public DateTimeOffset? UserEnvLastWrite() => null;
    public LauncherProcess? FindLauncher() => null;
    public IReadOnlyList<int>? ListeningPorts(int pid) => null;

    public Task<(bool Ok, string Message)> RestartLauncherAsync(
        LauncherProcess launcher, IReadOnlyDictionary<string, string> environment, CancellationToken ct) =>
        Task.FromResult((false, "Not supported on this platform."));

    public FirewallState? ReadFirewall(string exePath, int port) => null;

    public Task<(bool Ok, string Message)> AllowThroughFirewallAsync(string exePath, int port, CancellationToken ct) =>
        Task.FromResult((false, "Not supported on this platform."));
}
