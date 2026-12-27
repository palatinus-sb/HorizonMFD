using System.Text.Json;
using Velopack;
using Velopack.Sources;

namespace HorizonMFD.App;

/// <summary>A GitHub release that has an installable package, with the version from that package's name.</summary>
internal sealed record AvailableRelease(SemanticVersion Version, bool IsPrerelease, GithubRelease Release);

/// <summary>The releases on GitHub that can be installed, newest version first.</summary>
internal sealed class ReleaseList
{
    private readonly List<AvailableRelease> _releases;

    private ReleaseList(List<AvailableRelease> releases) => _releases = releases;

    public static readonly ReleaseList Empty = new([]);

    /// <summary>
    /// Sorted by version, not by date: a fix for an older version can be published later. A release
    /// without a full package for <paramref name="appId"/> can't be installed and is left out.
    /// </summary>
    public static ReleaseList From(IEnumerable<GithubRelease> releases, string appId)
    {
        var available = new List<AvailableRelease>();
        foreach (var release in releases)
        {
            var version = (release.Assets ?? []).Select(a => VersionOf(a.Name, appId)).FirstOrDefault(v => v is not null);
            // The suffix counts too: the updater judges the installed version by it.
            if (version is not null) available.Add(new(version, release.Prerelease || version.IsPrerelease, release));
        }
        return new ReleaseList([.. available.OrderByDescending(r => r.Version)]);
    }

    public SemanticVersion? LatestRelease => _releases.Find(r => !r.IsPrerelease)?.Version;

    public SemanticVersion? LatestPrerelease => _releases.Find(r => r.IsPrerelease)?.Version;

    /// <summary>There is a pre-release newer than the latest release.</summary>
    public bool PrereleaseIsNewer => _releases is [{ IsPrerelease: true }, ..];

    /// <summary>
    /// The releases an update may use, the one to install first. The older ones after it are there for
    /// Velopack's delta updates, which can lead through several versions.
    /// </summary>
    public GithubRelease[] ToInstall(bool includePrereleases, int max) =>
        [.. _releases.Where(r => includePrereleases || !r.IsPrerelease).Take(max).Select(r => r.Release)];

    /// <summary>The version in <c>HorizonMFD-1.1.0-beta.2-full.nupkg</c>, or null for any other file.</summary>
    private static SemanticVersion? VersionOf(string? asset, string appId)
    {
        const string suffix = "-full.nupkg";
        var prefix = appId + "-";
        if (asset is null
            || asset.Length <= prefix.Length + suffix.Length
            || !asset.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
            || !asset.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return SemanticVersion.TryParse(asset[prefix.Length..^suffix.Length], out var version) ? version : null;
    }
}

/// <summary>
/// GitHub Releases, picked by version. Velopack's own source only looks at the 10 newest releases,
/// so it no longer finds the latest release once 10 pre-releases have followed it.
/// </summary>
internal sealed class ReleaseSource(string repoUrl, bool includePrereleases, string appId, IFileDownloader? downloader = null)
    : GithubSource(repoUrl, accessToken: null, includePrereleases, downloader)
{
    /// <summary>The most GitHub returns in one request.</summary>
    private const int PageSize = 100;

    /// <summary>Each of these costs a request for its list of packages.</summary>
    private const int MaxFeeds = 10;

    /// <summary>What the last request found; null before it.</summary>
    public ReleaseList? Found { get; private set; }

    protected override async Task<GithubRelease[]> GetReleases(bool includePrereleases)
    {
        var url = new Uri(GetApiBaseUrl(RepoUri), $"repos{RepoUri.AbsolutePath}/releases?per_page={PageSize}");
        var json = await Downloader.DownloadString(url.ToString(), GetRequestHeaders("application/vnd.github.v3+json"));
        Found = ReleaseList.From(JsonSerializer.Deserialize<GithubRelease[]>(json) ?? [], appId);
        return Found.ToInstall(includePrereleases, MaxFeeds);
    }
}
