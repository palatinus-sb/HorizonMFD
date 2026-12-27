using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using HorizonMFD.Core;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Settings;

namespace HorizonMFD.Tests;

/// <summary>Records restart requests instead of restarting.</summary>
internal sealed class FakeAppControl : IAppControl
{
    public bool CanRestart { get; set; }
    public int Restarts { get; private set; }

    public TaskCompletionSource Restarted { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public void RequestRestart()
    {
        Restarts++;
        Restarted.TrySetResult();
    }

    public bool CanOpenFolder { get; set; } = true;

    public List<string> OpenedFolders { get; } = [];

    public void OpenFolder(string path) => OpenedFolders.Add(path);
}

/// <summary>An updater that does nothing but record.</summary>
internal sealed class FakeAppUpdates : IAppUpdates
{
    public UpdateState State { get; set; } = new(Supported: false);
    public string? InstallError { get; set; }
    public int Checks { get; private set; }

    public TaskCompletionSource Quit { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public void Check() => Checks++;

    public string? StartInstall() => InstallError;

    public void QuitToInstall() => Quit.TrySetResult();
}

public sealed class SettingsStoreTests
{
    private static SettingsEdit Edit(AppSettings? s = null) => SettingsEdit.From(s ?? new AppSettings());

    [Fact]
    public void The_update_channel_applies_at_once_and_is_kept_when_left_out()
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        Assert.Equal("auto", store.ReadFile().UpdateChannel);

        var result = store.Save(Edit() with { UpdateChannel = " PreRelease ", CheckForUpdates = false });
        Assert.Null(result.Errors);
        Assert.Empty(result.RestartRequired);
        Assert.Equal("prerelease", store.ReadFile().UpdateChannel);
        Assert.Equal("prerelease", store.Current.UpdateChannel);
        Assert.False(store.Current.CheckForUpdates);

        store.Save(Edit() with { UpdateChannel = null });
        Assert.Equal("prerelease", store.ReadFile().UpdateChannel);

        Assert.Equal(["updateChannel"], store.Save(Edit() with { UpdateChannel = "nightly" }).Errors!.Keys);
        Assert.Equal("prerelease", store.ReadFile().UpdateChannel);
    }

    [Fact]
    public void An_unknown_update_channel_in_the_file_is_named()
    {
        var dir = TempDir.Create();
        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "settingsVersion": 3, "updateChannel": "nightly" }""");
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.Load(dir, getEnv: _ => null));
        Assert.Contains("updateChannel", ex.Message);

        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "settingsVersion": 3, "updateChannel": null }""");
        Assert.Equal("auto", SettingsLoader.Load(dir, getEnv: _ => null).UpdateChannel);
    }

    [Fact]
    public void Saves_the_edited_settings_and_keeps_the_rest_of_the_file()
    {
        var dir = TempDir.Create();
        var path = Path.Combine(dir, SettingsLoader.FileName);
        File.WriteAllText(path, """{ "settingsVersion": 3, "eventsBuffer": 42, "webDir": "elsewhere", "httpPort": 29100 }""");
        var store = new SettingsStore(dir, new AppSettings(), getEnv: _ => null);

        var result = store.Save(Edit() with { HttpPort = 29200, BringGameToFront = true, Channel = " PTU " });

        Assert.Null(result.Errors);
        var saved = store.ReadFile();
        Assert.Equal(29200, saved.HttpPort);
        Assert.Equal("PTU", saved.Channel);
        Assert.True(saved.BringGameToFront);
        Assert.Equal(42, saved.EventsBuffer);
        Assert.Equal("elsewhere", saved.WebDir);
        // The port and channel wait for a restart; bringing the game to front applies at once.
        Assert.Equal(["channel", "httpPort"], result.RestartRequired);
        Assert.True(store.Current.BringGameToFront);
        Assert.False(store.Running.BringGameToFront);
    }

    [Fact]
    public void The_started_notification_is_on_by_default_and_turns_off_without_a_restart()
    {
        Assert.True(new AppSettings().NotifyOnStart);
        // Older settings pages don't send it: it stays on.
        Assert.True(new SettingsEdit("auto", "auto", null, "0.0.0.0", 29100, false, true).NotifyOnStart);

        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        var result = store.Save(Edit() with { NotifyOnStart = false });

        Assert.Null(result.Errors);
        Assert.Empty(result.RestartRequired);
        Assert.False(store.ReadFile().NotifyOnStart);
        Assert.False(SettingsEdit.From(store.Current).NotifyOnStart);
    }

    [Fact]
    public void Sending_when_not_focused_applies_at_once_and_raises_saved()
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        var saved = 0;
        store.Saved += () => saved++;

        var result = store.Save(Edit() with { SendWhenNotFocused = true });

        Assert.Empty(result.RestartRequired);
        Assert.True(store.ReadFile().SendWhenNotFocused);
        Assert.True(store.Current.SendWhenNotFocused);
        Assert.Equal(1, saved);
        // A refused save raises nothing.
        store.Save(Edit() with { HttpPort = 0 });
        Assert.Equal(1, saved);
    }

    [Fact]
    public void System_keys_are_blocked_unless_turned_off_and_that_applies_at_once()
    {
        var dir = TempDir.Create();
        // A file from before the setting, and a client that doesn't know it.
        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "settingsVersion": 3 }""");
        var store = new SettingsStore(dir, new AppSettings(), getEnv: _ => null);
        Assert.True(store.ReadFile().BlockSystemKeys);
        const string olderClient = """{ "grpcAddress": "auto", "channel": "auto", "httpHost": "0.0.0.0", "httpPort": 29100 }""";
        Assert.True(JsonSerializer.Deserialize<SettingsEdit>(olderClient, Json.Options)!.BlockSystemKeys);

        Assert.Empty(store.Save(Edit() with { BlockSystemKeys = false }).RestartRequired);
        Assert.False(store.Current.BlockSystemKeys);
        Assert.False(store.ReadFile().BlockSystemKeys);
    }

    [Fact]
    public void Changing_a_setting_back_needs_no_restart()
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        Assert.Equal(["httpHost"], store.Save(Edit() with { HttpHost = "127.0.0.1" }).RestartRequired);
        Assert.Empty(store.Save(Edit()).RestartRequired);
        Assert.Empty(store.RestartPending);
    }

    [Theory]
    [InlineData("grpcAddress", "nope")]
    [InlineData("grpcAddress", "127.0.0.1:99999")]
    [InlineData("channel", "LIVE/../x")]
    [InlineData("httpHost", "my pc")]
    [InlineData("gameDir", "relative\\path")]
    public void Rejects_bad_values_without_writing(string field, string value)
    {
        var dir = TempDir.Create();
        var store = new SettingsStore(dir, new AppSettings(), getEnv: _ => null);
        var edit = field switch
        {
            "grpcAddress" => Edit() with { GrpcAddress = value },
            "channel" => Edit() with { Channel = value },
            "httpHost" => Edit() with { HttpHost = value },
            _ => Edit() with { GameDir = value },
        };
        var result = store.Save(edit);
        Assert.NotNull(result.Errors);
        Assert.True(result.Errors!.ContainsKey(field));
        Assert.False(File.Exists(store.FilePath));
    }

    [Fact]
    public void Accepts_auto_and_host_port_and_warns_about_a_missing_game_folder()
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        Assert.Null(store.Save(Edit() with { GrpcAddress = "192.168.1.10:2942" }).Errors);
        Assert.Null(store.Save(Edit() with { GrpcAddress = "AUTO", HttpHost = "::" }).Errors);
        var missing = Path.Combine(TempDir.Create(), "nothing-here");
        var result = store.Save(Edit() with { GameDir = missing });
        Assert.Null(result.Errors);
        Assert.Single(result.Warnings);
    }

    [Fact]
    public void Reports_the_environment_overrides()
    {
        var env = new Dictionary<string, string> { ["HORIZONMFD_HTTP_PORT"] = "4000" };
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: n => env.GetValueOrDefault(n));
        Assert.Equal(new Dictionary<string, string> { ["httpPort"] = "HORIZONMFD_HTTP_PORT" }, store.EnvironmentOverrides);
        // The file gets the edit; what the app would run on still has the variable's value.
        store.Save(Edit() with { HttpPort = 5000 });
        Assert.Equal(5000, store.ReadFile().HttpPort);
        Assert.Equal(4000, store.Current.HttpPort);
    }

    [Fact]
    public void Saves_the_telemetry_source_per_channel_for_after_a_restart()
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        var result = store.Save(Edit() with { ProtoSources = new Dictionary<string, string> { ["LIVE"] = "Bundled", [" PTU "] = "exe", ["EPTU"] = "auto" } });

        Assert.Null(result.Errors);
        Assert.Equal(["protoSources"], result.RestartRequired);
        var saved = store.ReadFile().ProtoSources;
        Assert.Equal(2, saved.Count); // auto isn't written
        Assert.Equal(ProtoSourceMode.Bundled, ProtoSourceModes.For(saved, "live"));
        Assert.Equal(ProtoSourceMode.Exe, ProtoSourceModes.For(saved, "PTU"));
        Assert.Equal(ProtoSourceMode.Auto, ProtoSourceModes.For(saved, "EPTU"));

        // Left out (an older page): kept. Back to automatic: nothing waits for a restart.
        store.Save(Edit() with { ProtoSources = null });
        Assert.Equal(2, store.ReadFile().ProtoSources.Count);
        Assert.Empty(store.Save(Edit() with { ProtoSources = new Dictionary<string, string> { ["LIVE"] = "auto" } }).RestartRequired);
        Assert.Empty(store.ReadFile().ProtoSources);
    }

    [Theory]
    [InlineData("LIVE", "file")]
    [InlineData("LIVE/..", "exe")]
    public void Rejects_a_bad_telemetry_source(string channel, string mode)
    {
        var store = new SettingsStore(TempDir.Create(), new AppSettings(), getEnv: _ => null);
        var result = store.Save(Edit() with { ProtoSources = new Dictionary<string, string> { [channel] = mode } });
        Assert.True(result.Errors!.ContainsKey("protoSources"));
        Assert.False(File.Exists(store.FilePath));
    }

    [Fact]
    public void A_hand_written_bad_telemetry_source_is_reported()
    {
        var dir = TempDir.Create();
        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "settingsVersion": 3, "protoSources": { "LIVE": "nonsense" } }""");
        var ex = Assert.Throws<InvalidOperationException>(() => new SettingsStore(dir, new AppSettings(), getEnv: _ => null).ReadFile());
        Assert.Contains("protoSources.LIVE", ex.Message);
    }
}

public sealed class SettingsEndpointTests : IAsyncLifetime
{
    private TestApp _t = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public ValueTask DisposeAsync() => _t.DisposeAsync();

    private Task<HttpResponseMessage> Send(HttpMethod method, string path, JsonNode? body = null, bool guard = true)
    {
        var request = new HttpRequestMessage(method, path);
        if (body is not null) request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        if (guard) request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        return _t.Http.SendAsync(request, Ct);
    }

    private static JsonObject Body(int port = 29100) => new()
    {
        ["grpcAddress"] = "auto",
        ["channel"] = "auto",
        ["gameDir"] = null,
        ["httpHost"] = "0.0.0.0",
        ["httpPort"] = port,
        ["bringGameToFront"] = false,
        ["checkForUpdates"] = true,
        ["sendWhenNotFocused"] = false,
    };

    [Fact]
    public async Task Update_state_check_and_install()
    {
        // A copy that can't update itself says so, and refuses the rest.
        var state = JsonNode.Parse(await (await Send(HttpMethod.Get, "/settings/updates", guard: false)).Content.ReadAsStringAsync(Ct))!;
        Assert.False(state["supported"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, "/settings/updates/check")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, "/settings/updates/install")).StatusCode);
        Assert.Equal(0, _t.Updates.Checks);

        _t.Updates.State = new UpdateState(Supported: true, Installed: "1.1.0-beta.1", Channel: "release", LatestRelease: "1.0.0");
        Assert.Equal(HttpStatusCode.Accepted, (await Send(HttpMethod.Post, "/settings/updates/check")).StatusCode);
        Assert.Equal(1, _t.Updates.Checks);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, "/settings/updates/install")).StatusCode);

        _t.Updates.State = _t.Updates.State with { Ready = new ReadyUpdate("1.0.0", Older: true) };
        state = JsonNode.Parse(await (await Send(HttpMethod.Get, "/settings/updates", guard: false)).Content.ReadAsStringAsync(Ct))!;
        Assert.Equal("1.0.0", state["ready"]!["version"]!.GetValue<string>());
        Assert.True(state["ready"]!["older"]!.GetValue<bool>());
        Assert.Equal("idle", state["phase"]!.GetValue<string>());

        _t.Updates.InstallError = "Could not make a backup";
        var failed = await Send(HttpMethod.Post, "/settings/updates/install");
        Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
        Assert.Contains("backup", await failed.Content.ReadAsStringAsync(Ct));
        Assert.False(_t.Updates.Quit.Task.IsCompleted);

        _t.Updates.InstallError = null;
        Assert.Equal(HttpStatusCode.Accepted, (await Send(HttpMethod.Post, "/settings/updates/install")).StatusCode);
        await _t.Updates.Quit.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
    }

    [Fact]
    public async Task Updates_are_for_this_pc_only()
    {
        _t.Updates.State = new UpdateState(Supported: true, Ready: new ReadyUpdate("1.0.0", Older: true));
        foreach (var path in new[] { "/settings/updates/check", "/settings/updates/install" })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, path, guard: false)).StatusCode);
        }
        // Another device, even a paired one.
        _t.Remote = IPAddress.Parse("192.168.1.50");
        var token = _t.PairDevice();
        foreach (var (method, path) in new[] { (HttpMethod.Get, "/settings/updates"), (HttpMethod.Post, "/settings/updates/check"), (HttpMethod.Post, "/settings/updates/install") })
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
            request.Headers.Authorization = new("Bearer", token);
            Assert.Equal(HttpStatusCode.Forbidden, (await _t.Http.SendAsync(request, Ct)).StatusCode);
        }
        Assert.Equal(0, _t.Updates.Checks);
        Assert.False(_t.Updates.Quit.Task.IsCompleted);
    }

    [Fact]
    public async Task Reports_the_protos_in_use()
    {
        var response = await Send(HttpMethod.Get, "/settings/protos", guard: false);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var info = JsonNode.Parse(await response.Content.ReadAsStringAsync(Ct))!;
        Assert.Equal("bundled", info["source"]!.GetValue<string>());
        Assert.False(info["extracting"]!.GetValue<bool>());
        Assert.Empty(info["cached"]!.AsArray());
        Assert.Null(info["install"]);
    }

    [Fact]
    public async Task Exports_the_protos_as_a_zip()
    {
        var response = await Send(HttpMethod.Get, "/settings/protos/export", guard: false);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/zip", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("sc-telemetry-protos-bundled.zip", response.Content.Headers.ContentDisposition!.FileName!.Trim('"'));

        using var zip = new ZipArchive(await response.Content.ReadAsStreamAsync(Ct));
        Assert.Contains(zip.Entries, e => e.FullName == "descriptors.binpb");
        var api = zip.GetEntry("sc/game/telemetry/v1/api.proto");
        Assert.NotNull(api);
        using var reader = new StreamReader(api.Open());
        var text = await reader.ReadToEndAsync(Ct);
        Assert.StartsWith("""syntax = "proto3";""", text);
        Assert.Contains("""import "sc/game/telemetry/v1/types.proto";""", text);
    }

    [Fact]
    public async Task Exports_a_cached_build()
    {
        var cache = _t.App.Services.GetRequiredService<ProtoCache>();
        cache.Save(BundledProtoSource.DescriptorSet(), new ProtoCacheMeta { Channel = "LIVE", BuildKey = "export-test", Branch = "sc-alpha-4.x", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow });

        var response = await Send(HttpMethod.Get, "/settings/protos/export?channel=LIVE&buildKey=export-test", guard: false);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("sc-telemetry-protos-LIVE-sc-alpha-4.x.zip", response.Content.Headers.ContentDisposition!.FileName!.Trim('"'));
        using var zip = new ZipArchive(await response.Content.ReadAsStreamAsync(Ct));
        Assert.Contains(zip.Entries, e => e.FullName == "descriptors.binpb");
    }

    [Fact]
    public async Task Exporting_an_uncached_build_is_404()
    {
        var response = await Send(HttpMethod.Get, "/settings/protos/export?channel=PTU&buildKey=nope", guard: false);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Reextract_is_a_local_write()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, "/settings/protos/reextract", guard: false)).StatusCode);
        var response = await Send(HttpMethod.Post, "/settings/protos/reextract");
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        Assert.True(_t.App.Services.GetRequiredService<ProtoResolver>().Status.Extracting);
        // One at a time.
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, "/settings/protos/reextract")).StatusCode);
    }

    [Fact]
    public async Task Reads_and_saves_on_this_pc()
    {
        var get = await Send(HttpMethod.Get, SettingsEndpoints.ValuesPath, guard: false);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        Assert.False(get.Headers.Contains("Access-Control-Allow-Origin"));
        var values = JsonNode.Parse(await get.Content.ReadAsStringAsync(Ct))!;
        Assert.Equal(29100, values["file"]!["httpPort"]!.GetValue<int>());
        Assert.False(values["canRestart"]!.GetValue<bool>());

        var put = await Send(HttpMethod.Put, SettingsEndpoints.ValuesPath, Body(29300));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        var saved = JsonNode.Parse(await put.Content.ReadAsStringAsync(Ct))!;
        Assert.Equal("httpPort", saved["restartRequired"]![0]!.GetValue<string>());
        Assert.Equal(29300, _t.Settings.ReadFile().HttpPort);
    }

    [Fact]
    public async Task Answers_bad_values_with_the_field_names()
    {
        var put = await Send(HttpMethod.Put, SettingsEndpoints.ValuesPath, Body(0));
        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
        var body = JsonNode.Parse(await put.Content.ReadAsStringAsync(Ct))!;
        Assert.NotNull(body["errors"]!["httpPort"]);
    }

    [Fact]
    public async Task Is_off_limits_to_paired_devices_and_needs_the_header()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Put, SettingsEndpoints.ValuesPath, Body(), guard: false)).StatusCode);

        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        _t.Http.DefaultRequestHeaders.Authorization = new("Bearer", token);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Get, SettingsEndpoints.ValuesPath, guard: false)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Put, SettingsEndpoints.ValuesPath, Body())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, SettingsEndpoints.RestartPath)).StatusCode);
    }

    [Fact]
    public async Task Restarts_only_when_the_app_can()
    {
        Assert.Equal(HttpStatusCode.Conflict, (await Send(HttpMethod.Post, SettingsEndpoints.RestartPath)).StatusCode);
        Assert.Equal(0, _t.Control.Restarts);

        _t.Control.CanRestart = true;
        var restart = await Send(HttpMethod.Post, SettingsEndpoints.RestartPath);
        Assert.Equal(HttpStatusCode.Accepted, restart.StatusCode);
        // Only once the answer has gone out.
        await _t.Control.Restarted.Task.WaitAsync(TimeSpan.FromSeconds(5), Ct);
        Assert.Equal(1, _t.Control.Restarts);
    }

    [Fact]
    public async Task Serves_the_page_without_cors()
    {
        var page = await Send(HttpMethod.Get, SettingsEndpoints.SettingsPage, guard: false);
        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        Assert.Contains("<title>app</title>", await page.Content.ReadAsStringAsync(Ct));
        Assert.False(page.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
