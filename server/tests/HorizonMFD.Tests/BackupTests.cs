using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core.Backup;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Settings;

namespace HorizonMFD.Tests;

public sealed class BackupTests : IAsyncLifetime
{
    private TestApp _t = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private BackupService Backups => _t.App.Services.GetRequiredService<BackupService>();

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public ValueTask DisposeAsync() => _t.DisposeAsync();

    private Task<HttpResponseMessage> Post(string path, bool guard = true)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path);
        if (guard) request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        return _t.Http.SendAsync(request, Ct);
    }

    private async Task<JsonNode> Json(HttpResponseMessage response) => JsonNode.Parse(await response.Content.ReadAsStringAsync(Ct))!;

    private void PutLayout(string id, string name)
    {
        Assert.Null(_t.Layouts.Put(id, SampleLayouts.Minimal(id, name), out _));
    }

    private static SettingsEdit Edit(int port) => SettingsEdit.From(new AppSettings()) with { HttpPort = port };

    [Fact]
    public async Task Backs_up_layouts_images_and_settings_but_not_devices()
    {
        PutLayout("alpha", "Alpha");
        _t.Images.Add("gear.png", SampleImages.Png);
        _t.Settings.Save(Edit(29300));
        _t.PairDevice();

        var created = await Post("/settings/backups");
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var name = (await Json(created))["backup"]!["name"]!.GetValue<string>();
        Assert.Matches(@"^HorizonMFD-backup-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.zip$", name);

        var list = await Json(await _t.Http.GetAsync("/settings/backups", Ct));
        Assert.Equal(name, list["backups"]![0]!["name"]!.GetValue<string>());
        Assert.Equal(Backups.Directory, list["folder"]!.GetValue<string>());

        using var zip = ZipFile.OpenRead(Path.Combine(Backups.Directory, name));
        var entries = zip.Entries.Select(e => e.FullName).ToList();
        Assert.Contains("backup.json", entries);
        Assert.Contains("settings.json", entries);
        Assert.Contains("layouts/alpha.json", entries);
        Assert.Contains("layouts/images/gear.png", entries);
        Assert.DoesNotContain(entries, e => e.Contains("devices", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Two_backups_in_the_same_second_get_different_names()
    {
        var now = DateTimeOffset.Now;
        var first = Backups.Create(now);
        var second = Backups.Create(now);
        Assert.NotEqual(first.Name, second.Name);
        Assert.EndsWith("-2.zip", second.Name);
        Assert.Equal(2, (await Json(await _t.Http.GetAsync("/settings/backups", Ct)))["backups"]!.AsArray().Count);
    }

    [Fact]
    public async Task Restore_replaces_the_layouts_images_and_settings()
    {
        PutLayout("alpha", "Alpha");
        PutLayout("beta", "Beta");
        _t.Images.Add("gear.png", SampleImages.Png);
        _t.Settings.Save(Edit(29300));
        var backup = Backups.Create();

        PutLayout("alpha", "Alpha changed");
        _t.Layouts.Delete("beta");
        PutLayout("gamma", "Gamma");
        _t.Images.Delete("gear.png");
        _t.Images.Add("other.png", SampleImages.OtherPng);
        _t.Settings.Save(Edit(29400));

        Assert.Equal(HttpStatusCode.Forbidden, (await Post($"/settings/backups/{backup.Name}/restore", guard: false)).StatusCode);
        var restored = await Post($"/settings/backups/{backup.Name}/restore");
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var body = await Json(restored);
        Assert.Contains("httpPort", body["restartRequired"]!.AsArray().Select(n => n!.GetValue<string>()));

        Assert.Contains("\"Alpha\"", _t.Layouts.Get("alpha")!.Json);
        Assert.NotNull(_t.Layouts.Get("beta"));
        Assert.Null(_t.Layouts.Get("gamma"));
        Assert.NotNull(_t.Images.Get("gear.png"));
        Assert.Null(_t.Images.Get("other.png"));
        Assert.Equal(29300, _t.Settings.ReadFile().HttpPort);
        Assert.Equal(29300, _t.Settings.Current.HttpPort);
    }

    [Fact]
    public async Task Restore_keeps_the_web_folder_and_names_changed_security_settings()
    {
        _t.Settings.Save(Edit(29300));
        var webDir = _t.Settings.ReadFile().WebDir;
        var backup = WriteZip(
            ("backup.json", """{ "format": 1 }"""),
            ("settings.json", """{ "settingsVersion": 3, "webDir": "C:/evil", "sendWhenNotFocused": true, "blockSystemKeys": false, "httpPort": 29400 }"""));

        var body = await Json(await Post($"/settings/backups/{backup}/restore"));

        Assert.Equal(["sendWhenNotFocused", "blockSystemKeys"], body["securityChanges"]!.AsArray().Select(n => n!.GetValue<string>()));
        var file = _t.Settings.ReadFile();
        Assert.Equal(webDir, file.WebDir);
        Assert.Equal(webDir, _t.Settings.Current.WebDir);
        Assert.Equal(29400, file.HttpPort);
        Assert.True(file.SendWhenNotFocused);
        Assert.False(file.BlockSystemKeys);

        // The same backup again changes nothing.
        body = await Json(await Post($"/settings/backups/{backup}/restore"));
        Assert.Empty(body["securityChanges"]!.AsArray());
    }

    [Fact]
    public async Task A_broken_settings_file_can_be_replaced_from_a_backup()
    {
        _t.Settings.Save(Edit(29300));
        var backup = Backups.Create();
        await File.WriteAllTextAsync(_t.Settings.FilePath, "{ not json", Ct);
        Assert.Equal(HttpStatusCode.OK, (await Post($"/settings/backups/{backup.Name}/restore")).StatusCode);
        Assert.Equal(29300, _t.Settings.ReadFile().HttpPort);
    }

    [Fact]
    public async Task A_backup_with_a_path_outside_the_folders_changes_nothing()
    {
        PutLayout("alpha", "Alpha");
        var name = WriteZip(("backup.json", """{ "format": 1 }"""), ("layouts/../../evil.json", "{}"));

        var response = await Post($"/settings/backups/{name}/restore");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("Unexpected file", (await Json(response))["error"]!.GetValue<string>());
        Assert.NotNull(_t.Layouts.Get("alpha"));
    }

    [Fact]
    public async Task A_backup_with_a_bad_layout_changes_nothing()
    {
        PutLayout("alpha", "Alpha");
        var name = WriteZip(("backup.json", """{ "format": 1 }"""), ("layouts/beta.json", """{ "id": "not-beta", "name": "B", "version": 1, "pages": [] }"""));

        var response = await Post($"/settings/backups/{name}/restore");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(_t.Layouts.Get("alpha"));
        Assert.Null(_t.Layouts.Get("beta"));
    }

    [Fact]
    public async Task Bad_settings_or_a_missing_manifest_change_nothing()
    {
        PutLayout("alpha", "Alpha");
        var badSettings = WriteZip(("backup.json", """{ "format": 1 }"""), ("settings.json", """{ "httpPort": 0 }"""));
        Assert.Equal(HttpStatusCode.BadRequest, (await Post($"/settings/backups/{badSettings}/restore")).StatusCode);

        var noManifest = WriteZip(("layouts/beta.json", SampleLayouts.Minimal("beta").ToJsonString()));
        Assert.Equal(HttpStatusCode.BadRequest, (await Post($"/settings/backups/{noManifest}/restore")).StatusCode);
        Assert.NotNull(_t.Layouts.Get("alpha"));
        Assert.Null(_t.Layouts.Get("beta"));
    }

    [Fact]
    public async Task Unknown_backups_are_not_found()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/settings/backups/HorizonMFD-backup-2020-01-01_00-00-00.zip/restore")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/settings/backups/settings.json/restore")).StatusCode);
    }

    [Fact]
    public void Names_this_app_makes_are_backups()
    {
        Assert.True(BackupService.IsValidName("HorizonMFD-backup-2020-01-01_00-00-00.zip"));
        Assert.True(BackupService.IsValidName("HorizonMFD-backup-2020-01-01_00-00-00-2.zip"));
        Assert.False(BackupService.IsValidName("other-backup-2020-01-01_00-00-00.zip"));
    }

    [Theory]
    [InlineData("..\\HorizonMFD-backup-2020-01-01_00-00-00.zip")]
    [InlineData("HorizonMFD-backup-2020-01-01_00-00-00.zip\n")]
    public void Other_names_are_not_backups(string name) => Assert.False(BackupService.IsValidName(name));

    [Fact]
    public async Task Open_folder_asks_the_app()
    {
        var response = await Post("/settings/backups/open-folder");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([Backups.Directory], _t.Control.OpenedFolders);
    }

    private int _zips;

    private string WriteZip(params (string Name, string Text)[] entries)
    {
        Directory.CreateDirectory(Backups.Directory);
        var name = $"HorizonMFD-backup-2020-01-01_00-00-{_zips++:00}.zip";
        using var zip = ZipFile.Open(Path.Combine(Backups.Directory, name), ZipArchiveMode.Create);
        foreach (var (entryName, text) in entries)
        {
            using var stream = zip.CreateEntry(entryName).Open();
            stream.Write(Encoding.UTF8.GetBytes(text));
        }
        return name;
    }

    [Fact]
    public async Task What_was_there_is_backed_up_before_a_restore()
    {
        PutLayout("alpha", "Alpha");
        var backup = Backups.Create();
        PutLayout("alpha", "Alpha changed");

        var body = await Json(await Post($"/settings/backups/{backup.Name}/restore"));
        var before = body["previous"]!.GetValue<string>();
        Assert.Contains("\"Alpha\"", _t.Layouts.Get("alpha")!.Json);
        Assert.Null(Backups.Restore(before).Error);
        Assert.Contains("Alpha changed", _t.Layouts.Get("alpha")!.Json);
    }

    [Fact]
    public async Task A_file_that_cannot_be_written_is_reported_and_loses_nothing()
    {
        PutLayout("alpha", "Alpha");
        PutLayout("beta", "Beta");
        var backup = Backups.Create();
        PutLayout("beta", "Beta changed");
        PutLayout("gamma", "Gamma");

        JsonNode body;
        // Readable, so it can be backed up, but not replaceable.
        using (new FileStream(Path.Combine(_t.Layouts.Directory, "beta.json"), FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            var response = await Post($"/settings/backups/{backup.Name}/restore");
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
            body = await Json(response);
        }
        var previous = Backups.List().Single(b => b.Name != backup.Name).Name;
        Assert.Contains(previous, body["error"]!.GetValue<string>());
        Assert.Contains("layout beta", body["error"]!.GetValue<string>());
        // Others are only deleted once everything from the backup is in place.
        Assert.NotNull(_t.Layouts.Get("gamma"));
        Assert.Null(Backups.Restore(previous).Error);
        Assert.Contains("Beta changed", _t.Layouts.Get("beta")!.Json);
    }

    [Fact]
    public void A_backup_that_fails_leaves_no_half_written_file()
    {
        PutLayout("alpha", "Alpha");
        using (FileFaults.Lock(Path.Combine(_t.Layouts.Directory, "alpha.json")))
        {
            Assert.ThrowsAny<IOException>(() => Backups.Create());
        }
        Assert.Empty(Directory.GetFiles(Backups.Directory));
    }
}
