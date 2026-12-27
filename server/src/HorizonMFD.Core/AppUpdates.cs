namespace HorizonMFD.Core;

/// <param name="Older">Installing it goes back to an earlier version.</param>
public sealed record ReadyUpdate(string Version, bool Older);

/// <summary>What the settings page shows about updates, as of the last check.</summary>
/// <param name="Supported">False for copies that can't update themselves (dev and headless runs).</param>
/// <param name="Channel">The choice in effect: <c>release</c> or <c>prerelease</c>, never <c>auto</c>.</param>
/// <param name="LatestRelease">Null when there is none, or before the first check (<paramref name="CheckedAt"/>).</param>
/// <param name="LatestPrerelease">The newest pre-release, also when a release is newer.</param>
/// <param name="PrereleaseIsNewer">There is a pre-release newer than the latest release.</param>
/// <param name="ReleaseIsOlder">A pre-release newer than the latest release is installed, so choosing the release goes back.</param>
/// <param name="Phase"><c>idle</c>, <c>checking</c> or <c>downloading</c>.</param>
/// <param name="Downloading">The version being downloaded.</param>
/// <param name="CheckedAt">The last check that succeeded since the app started.</param>
/// <param name="Error">Why the last check failed; null when it didn't.</param>
/// <param name="Ready">A downloaded version, installed by a restart.</param>
public sealed record UpdateState(
    bool Supported,
    string? Installed = null,
    string? Channel = null,
    string? LatestRelease = null,
    string? LatestPrerelease = null,
    bool PrereleaseIsNewer = false,
    bool ReleaseIsOlder = false,
    string Phase = UpdateState.Idle,
    string? Downloading = null,
    DateTimeOffset? CheckedAt = null,
    string? Error = null,
    ReadyUpdate? Ready = null)
{
    public const string Idle = "idle";
    public const string CheckingPhase = "checking";
    public const string DownloadingPhase = "downloading";
}

/// <summary>
/// The updater, for the settings page. The installed tray app provides it; headless runs and tests
/// have <see cref="NoAppUpdates"/>.
/// </summary>
public interface IAppUpdates
{
    UpdateState State { get; }

    /// <summary>Starts a check, and the download of what it finds. Returns at once.</summary>
    void Check();

    /// <summary>
    /// Starts installing <see cref="UpdateState.Ready"/>: the installer waits for this app to exit
    /// (<see cref="QuitToInstall"/>), then starts the new version.
    /// </summary>
    /// <returns>Null when it has started, else why not.</returns>
    string? StartInstall();

    /// <summary>Quits the app, so a started install can go on. Returns at once.</summary>
    void QuitToInstall();
}

public sealed class NoAppUpdates : IAppUpdates
{
    private const string Reason = "This copy of HorizonMFD can't update itself.";

    public UpdateState State { get; } = new(Supported: false);

    public void Check() => throw new InvalidOperationException(Reason);

    public string? StartInstall() => Reason;

    public void QuitToInstall() => throw new InvalidOperationException(Reason);
}
