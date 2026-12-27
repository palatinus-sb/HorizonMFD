using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using HorizonMFD.App;
using HorizonMFD.Core;
using HorizonMFD.Core.Backup;
using HorizonMFD.Core.Layouts;
using HorizonMFD.Core.Settings;
using Velopack;
using Velopack.Locators;
using Velopack.Sources;

namespace HorizonMFD.Tests;

public class ReleaseListTests
{
    private static GithubRelease Release(string version, bool? prerelease = null, string? asset = null) => new()
    {
        Name = $"HorizonMFD {version}",
        Prerelease = prerelease ?? version.Contains('-'),
        Assets = [new() { Name = "RELEASES" }, new() { Name = asset ?? $"HorizonMFD-{version}-full.nupkg" }],
    };

    private static ReleaseList List(params GithubRelease[] releases) => ReleaseList.From(releases, "HorizonMFD");

    private static string[] Names(GithubRelease[] releases) => [.. releases.Select(r => r.Name!["HorizonMFD ".Length..])];

    [Fact]
    public void Finds_a_newer_prerelease()
    {
        var list = List(Release("1.1.0-beta.2"), Release("1.1.0-beta.1"), Release("1.0.0"));
        Assert.Equal("1.0.0", list.LatestRelease?.ToString());
        Assert.Equal("1.1.0-beta.2", list.LatestPrerelease?.ToString());
        Assert.True(list.PrereleaseIsNewer);
        Assert.Equal(["1.1.0-beta.2", "1.1.0-beta.1", "1.0.0"], Names(list.ToInstall(includePrereleases: true, 10)));
        Assert.Equal(["1.0.0"], Names(list.ToInstall(includePrereleases: false, 10)));
    }

    [Fact]
    public void A_release_overtakes_its_prereleases()
    {
        var list = List(Release("1.1.0-beta.2"), Release("1.1.0"));
        Assert.False(list.PrereleaseIsNewer);
        Assert.Equal("1.1.0", Names(list.ToInstall(includePrereleases: true, 10))[0]);
    }

    [Fact]
    public void Sorts_by_version_and_not_by_the_order_on_github()
    {
        // 1.0.1 was published after 1.1.0; beta.10 comes after beta.9.
        var list = List(Release("1.0.1"), Release("1.2.0-beta.9"), Release("1.2.0-beta.10"), Release("1.1.0"));
        Assert.Equal("1.1.0", list.LatestRelease?.ToString());
        Assert.Equal("1.2.0-beta.10", list.LatestPrerelease?.ToString());
    }

    [Fact]
    public void Finds_the_release_behind_many_prereleases()
    {
        var list = List([.. Enumerable.Range(1, 25).Select(n => Release($"1.1.0-beta.{n}")), Release("1.0.0")]);
        Assert.Equal(["1.0.0"], Names(list.ToInstall(includePrereleases: false, 10)));
        Assert.Equal(10, list.ToInstall(includePrereleases: true, 10).Length);
    }

    [Fact]
    public void No_release_yet()
    {
        var list = List(Release("1.0.0-beta.8"));
        Assert.Null(list.LatestRelease);
        Assert.True(list.PrereleaseIsNewer);
        Assert.Empty(list.ToInstall(includePrereleases: false, 10));

        Assert.False(List().PrereleaseIsNewer);
    }

    [Fact]
    public void Leaves_out_what_cannot_be_installed()
    {
        var list = List(
            Release("3.0.0", asset: "HorizonMFD-win-Setup.exe"),
            Release("2.0.0", asset: "Other-2.0.0-full.nupkg"),
            Release("1.5.0", asset: "HorizonMFD-latest-full.nupkg"),
            new GithubRelease { Name = "HorizonMFD 1.4.0" },
            Release("1.0.0"));
        Assert.Equal(["1.0.0"], Names(list.ToInstall(includePrereleases: true, 10)));
    }

    [Theory]
    [InlineData("1.1.0", true)]
    [InlineData("1.1.0-rc.1", false)]
    public void The_github_flag_and_the_suffix_both_make_a_prerelease(string version, bool flag)
    {
        var list = List(Release(version, prerelease: flag), Release("1.0.0"));
        Assert.Equal("1.0.0", list.LatestRelease?.ToString());
        Assert.Equal(version, list.LatestPrerelease?.ToString());
    }
}

/// <summary>The updater on Velopack's own code, with a pretend install and a pretend GitHub.</summary>
public sealed class UpdaterTests : IDisposable
{
    private const string Stable = "1.0.0";
    private const string Beta = "1.1.0-beta.1";

    private readonly string _data = TempDir.Create();
    private readonly string _packages = TempDir.Create();
    private readonly FakeGitHub _github = new();
    private readonly FakeProcess _process = new();
    private Updater? _updater;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private SettingsStore Store { get; }

    private BackupService Backups { get; }

    public UpdaterTests()
    {
        // No automatic checks: each test starts its own.
        Store = new SettingsStore(_data, new AppSettings { CheckForUpdates = false }, getEnv: _ => null);
        Backups = new BackupService(Path.Combine(_data, "backups"), new LayoutStore(_data), new ImageStore(_data), Store);
    }

    public void Dispose() => _updater?.Dispose();

    private Updater Install(string version, string channel = UpdateChannels.Auto)
    {
        Choose(channel);
        File.WriteAllBytes(Path.Combine(_packages, FakeGitHub.FileName(version)), FakeGitHub.Package(version));
        var updateExe = Path.Combine(_data, "Update.exe");
        File.WriteAllText(updateExe, "not a real program");
        return _updater = new Updater(Store, Backups, () => { }, "https://github.com/someone/app", _github,
            new FakeInstall(version, _packages, _data, updateExe, _process));
    }

    private void Choose(string channel, bool check = false) =>
        Assert.Null(Store.Save(SettingsEdit.From(Store.ReadFile()) with { UpdateChannel = channel, CheckForUpdates = check }).Errors);

    private string[] PackagesOnDisk() => [.. Directory.EnumerateFiles(_packages, "*.nupkg").Select(f => Path.GetFileName(f)!).Order()];

    private async Task Until(Func<UpdateState, bool> done)
    {
        for (var i = 0; i < 500 && !done(_updater!.State); i++) await Task.Delay(10, Ct);
        Assert.True(done(_updater!.State), _updater.State.ToString());
    }

    [Theory]
    // Never chosen: follows what is installed, and never goes back.
    [InlineData(Stable, "auto", "release", null)]
    [InlineData("0.9.0", "auto", "release", Stable)]
    [InlineData("1.0.0-beta.3", "auto", "prerelease", Beta)]
    [InlineData("1.2.0-beta.1", "auto", "prerelease", null)]
    // Chosen.
    [InlineData(Stable, "prerelease", "prerelease", Beta)]
    [InlineData(Beta, "prerelease", "prerelease", null)]
    [InlineData("1.0.0-beta.3", "release", "release", Stable)]
    [InlineData(Beta, "release", "release", Stable)]
    // A newer release than any on GitHub isn't a pre-release to go back from.
    [InlineData("1.2.0", "release", "release", null)]
    public async Task Installs_the_chosen_version(string installed, string choice, string inEffect, string? expected)
    {
        _github.Publish(Stable, Beta);
        var updater = Install(installed, choice);

        await updater.CheckNowAsync();

        var state = updater.State;
        Assert.Null(state.Error);
        Assert.Equal(inEffect, state.Channel);
        Assert.Equal((Stable, Beta, true), (state.LatestRelease, state.LatestPrerelease, state.PrereleaseIsNewer));
        Assert.Equal(expected, state.Ready?.Version);
        Assert.Equal(installed == Beta && expected == Stable, state.Ready?.Older ?? false);
        Assert.Equal(installed is Beta or "1.2.0-beta.1", state.ReleaseIsOlder);
        Assert.Equal(UpdateState.Idle, state.Phase);
        Assert.NotNull(state.CheckedAt);
    }

    [Fact]
    public async Task Leaving_prereleases_removes_the_downloaded_one()
    {
        _github.Publish(Stable, Beta);
        var updater = Install(Stable, UpdateChannels.Prerelease);
        await updater.CheckNowAsync();
        Assert.Equal(Beta, updater.State.Ready?.Version);
        Assert.Contains(FakeGitHub.FileName(Beta), PackagesOnDisk());

        Choose(UpdateChannels.Release);

        await Until(s => s.Ready is null);
        // Velopack would install it at the next start.
        Assert.DoesNotContain(FakeGitHub.FileName(Beta), PackagesOnDisk());
        Assert.Equal(UpdateChannels.Release, updater.State.Channel);
        Assert.NotNull(updater.StartInstall());
    }

    [Fact]
    public async Task Changing_the_choice_checks_at_once_when_checks_are_on()
    {
        _github.Publish(Stable, Beta);
        var updater = Install(Beta);

        Choose(UpdateChannels.Release, check: true);

        await Until(s => s.Ready is not null);
        Assert.Equal(new ReadyUpdate(Stable, Older: true), updater.State.Ready);
    }

    [Fact]
    public async Task Changing_the_choice_stops_a_running_download()
    {
        _github.Publish(Stable, Beta);
        _github.Hold = new TaskCompletionSource();
        var updater = Install(Stable, UpdateChannels.Prerelease);
        var check = updater.CheckNowAsync();
        await Until(s => s.Phase == UpdateState.DownloadingPhase);

        Choose(UpdateChannels.Release);

        await check.WaitAsync(TimeSpan.FromSeconds(10), Ct);
        await Until(s => s.Phase == UpdateState.Idle);
        Assert.Null(updater.State.Ready);
        Assert.Null(updater.State.Error);
        Assert.DoesNotContain(FakeGitHub.FileName(Beta), PackagesOnDisk());
    }

    [Fact]
    public async Task Going_back_makes_a_backup_first()
    {
        _github.Publish(Stable, Beta);
        var updater = Install(Beta, UpdateChannels.Release);
        await updater.CheckNowAsync();

        Assert.Null(updater.StartInstall());

        Assert.Single(Backups.List());
        var args = Assert.Single(_process.Started);
        Assert.Contains(args, a => a.EndsWith(FakeGitHub.FileName(Stable), StringComparison.Ordinal));
        // The installer has the package now: no check may touch it.
        await updater.CheckNowAsync();
        Assert.NotNull(updater.StartInstall());
        Assert.Single(_process.Started);
    }

    [Fact]
    public async Task Does_not_go_back_without_a_backup()
    {
        _github.Publish(Stable, Beta);
        var updater = Install(Beta, UpdateChannels.Release);
        await updater.CheckNowAsync();
        // A file where the backup folder should be.
        File.WriteAllText(Backups.Directory, "");

        Assert.Contains("backup", updater.StartInstall());
        Assert.Empty(_process.Started);

        // Nothing is stuck: it works once the folder can be written.
        File.Delete(Backups.Directory);
        Assert.Null(updater.StartInstall());
    }

    [Fact]
    public async Task Updating_needs_no_backup()
    {
        _github.Publish(Stable, Beta);
        var updater = Install("0.9.0");
        await updater.CheckNowAsync();
        Assert.Null(updater.StartInstall());
        Assert.Empty(Backups.List());
        Assert.Single(_process.Started);
    }

    [Fact]
    public async Task A_failed_check_says_so_and_keeps_what_was_known()
    {
        _github.Publish(Stable, Beta);
        var updater = Install(Stable);
        await updater.CheckNowAsync();
        Assert.StartsWith("Up to date", updater.Status);

        _github.Fail = "404 (Not Found)";
        await updater.CheckNowAsync();
        Assert.Contains("404", updater.State.Error);
        Assert.Equal(Beta, updater.State.LatestPrerelease);
        Assert.Contains("failed", updater.Status);

        _github.Fail = null;
        await updater.CheckNowAsync();
        Assert.Null(updater.State.Error);
    }

    [Fact]
    public async Task Asks_for_more_than_the_newest_ten_releases()
    {
        _github.Publish([Stable, .. Enumerable.Range(1, 12).Select(n => $"1.1.0-beta.{n}")]);
        var updater = Install("1.1.0-beta.12", UpdateChannels.Release);
        await updater.CheckNowAsync();
        Assert.Equal(Stable, updater.State.Ready?.Version);
        Assert.Contains("per_page=100", _github.Requests[0]);
    }

    [Fact]
    public async Task Copies_that_are_not_installed_do_nothing()
    {
        using var updater = new Updater(Store, Backups, () => { }, downloader: _github);
        await updater.CheckNowAsync();
        Assert.False(updater.IsEnabled);
        Assert.False(updater.State.Supported);
        Assert.NotNull(updater.StartInstall());
        Assert.Empty(_github.Requests);
        updater.Dispose();
    }

    private sealed class FakeInstall(string version, string packages, string root, string updateExe, IProcessImpl process)
        : TestVelopackLocator("HorizonMFD", version, packages, root, root, updateExe, "win")
    {
        public override IProcessImpl Process => process;
    }

    /// <summary>Records what would be started.</summary>
    private sealed class FakeProcess : IProcessImpl
    {
        public List<string[]> Started { get; } = [];

        public string GetCurrentProcessPath() => "HorizonMFD.exe";

        public uint GetCurrentProcessId() => 1;

        public void StartProcess(string exePath, IEnumerable<string> args, string workDir, bool showWindow) => Started.Add([.. args]);

        public void Exit(int exitCode) => throw new InvalidOperationException("The app quits by itself.");
    }

    /// <summary>GitHub's release list and downloads, with real (nearly empty) packages.</summary>
    private sealed class FakeGitHub : IFileDownloader
    {
        private const string Host = "https://downloads.test/";
        private readonly Dictionary<string, byte[]> _files = [];
        private readonly List<object> _releases = [];

        public List<string> Requests { get; } = [];

        public string? Fail { get; set; }

        /// <summary>Package downloads wait for this, or until they are cancelled.</summary>
        public TaskCompletionSource? Hold { get; set; }

        public static string FileName(string version) => $"HorizonMFD-{version}-full.nupkg";

        public void Publish(params string[] versions)
        {
            foreach (var version in versions)
            {
                var package = Package(version);
                var feed = JsonSerializer.SerializeToUtf8Bytes(new
                {
                    Assets = new[]
                    {
                        new
                        {
                            PackageId = "HorizonMFD", Version = version, Type = "Full", FileName = FileName(version),
                            SHA1 = Convert.ToHexString(SHA1.HashData(package)), SHA256 = Convert.ToHexString(SHA256.HashData(package)),
                            Size = package.Length,
                        },
                    },
                });
                _files[$"{Host}{version}/{FileName(version)}"] = package;
                _files[$"{Host}{version}/releases.win.json"] = feed;
                _releases.Insert(0, new
                {
                    name = $"HorizonMFD {version}",
                    prerelease = version.Contains('-'),
                    published_at = "2026-12-01T00:00:00Z",
                    assets = new[] { FileName(version), "releases.win.json" }
                        .Select(n => new { name = n, browser_download_url = $"{Host}{version}/{n}" }).ToArray(),
                });
            }
        }

        public static byte[] Package(string version)
        {
            using var memory = new MemoryStream();
            using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, leaveOpen: true))
            {
                using var nuspec = zip.CreateEntry("HorizonMFD.nuspec").Open();
                nuspec.Write(Encoding.UTF8.GetBytes($"""
                    <?xml version="1.0" encoding="utf-8"?>
                    <package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">
                      <metadata>
                        <id>HorizonMFD</id><title>HorizonMFD</title><description>HorizonMFD</description><authors>test</authors>
                        <version>{version}</version><channel>win</channel><mainExe>HorizonMFD.exe</mainExe><os>win</os><rid>win</rid>
                      </metadata>
                    </package>
                    """));
            }
            return memory.ToArray();
        }

        private T Answer<T>(string url, Func<T> answer)
        {
            Requests.Add(url);
            return Fail is null ? answer() : throw new HttpRequestException(Fail);
        }

        public Task<string> DownloadString(string url, IDictionary<string, string>? headers = null, double timeout = 30) =>
            Task.FromResult(Answer(url, () => JsonSerializer.Serialize(_releases)));

        public Task<byte[]> DownloadBytes(string url, IDictionary<string, string>? headers = null, double timeout = 30) =>
            Task.FromResult(Answer(url, () => _files[url]));

        public async Task DownloadFile(string url, string targetFile, Action<int> progress, IDictionary<string, string>? headers = null,
            double timeout = 30, CancellationToken cancelToken = default)
        {
            var bytes = Answer(url, () => _files[url]);
            if (Hold is { } hold) await hold.Task.WaitAsync(cancelToken);
            await File.WriteAllBytesAsync(targetFile, bytes, cancelToken);
        }
    }
}
