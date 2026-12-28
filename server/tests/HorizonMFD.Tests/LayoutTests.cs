using System.Net;
using System.Net.Http.Json;
using System.Runtime.Versioning;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core;
using HorizonMFD.Core.Backup;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Layouts;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Settings;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Tests;

/// <summary>
/// An in-process app with its own layout and device folders. <see cref="Remote"/> sets the client
/// address the way Kestrel would (TestServer leaves it empty).
/// </summary>
internal sealed class TestApp : IAsyncDisposable
{
    public static readonly IPAddress LanClient = IPAddress.Parse("192.168.1.50");

    private TestApp(WebApplication app, string webDir, string dataDir, FakeLocator game)
    {
        Game = game;
        App = app;
        WebDir = webDir;
        DataDir = dataDir;

    }

    public WebApplication App { get; }
    public string WebDir { get; }
    public string DataDir { get; }
    public HttpClient Http => _http ??= App.GetTestClient();
    private HttpClient? _http;
    public IPAddress? Remote { get; set; } = IPAddress.Loopback;

    public TestServer Server => App.GetTestServer();
    public TelemetryStore Telemetry => App.Services.GetRequiredService<TelemetryStore>();
    public LayoutStore Layouts => App.Services.GetRequiredService<LayoutStore>();
    public ImageStore Images => App.Services.GetRequiredService<ImageStore>();
    public DeviceStore Devices => App.Services.GetRequiredService<DeviceStore>();
    public SettingsStore Settings => App.Services.GetRequiredService<SettingsStore>();
    public FakeAppControl Control => (FakeAppControl)App.Services.GetRequiredService<IAppControl>();
    public FakeAppUpdates Updates => (FakeAppUpdates)App.Services.GetRequiredService<IAppUpdates>();

    /// <summary>Key presses land here, never on the real keyboard.</summary>
    public RecordingSink Keys => (RecordingSink)App.Services.GetRequiredService<IInputSink>();
    /// <summary>Game actions land here, never in a game that runs on this PC.</summary>
    public FakeGameActions GameActions => (FakeGameActions)App.Services.GetRequiredService<IGameActions>();
    public FakeFocus Focus => (FakeFocus)App.Services.GetRequiredService<IFocusProbe>();
    public FakeLocator Game { get; }

    /// <summary>Pretends Star Citizen runs as <paramref name="pid"/> and has focus.</summary>
    public void RunFocusedGame(int pid = 4242)
    {
        Game.Running = [new RunningGame(pid, null, "LIVE")];
        GameMonitor.Refresh(rescanInstalls: true);
        Focus.Focus(pid);
    }
    public GameMonitor GameMonitor => App.Services.GetRequiredService<GameMonitor>();

    public static async Task<TestApp> StartAsync(CancellationToken ct)
    {
        var webDir = TempDir.Create();
        var dataDir = TempDir.Create();
        await File.WriteAllTextAsync(Path.Combine(webDir, "index.html"), "<!doctype html><title>app</title>", ct);

        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        var settings = new AppSettings { WebDir = webDir };
        builder.Services.AddHorizonMFDCore(settings, startBackgroundServices: false);
        builder.Services.AddSingleton(new DeviceStore(dataDir));
        builder.Services.AddSingleton(new LayoutStore(dataDir));
        builder.Services.AddSingleton(new ImageStore(dataDir));
        builder.Services.AddSingleton(new SettingsStore(dataDir, settings, getEnv: _ => null));
        builder.Services.AddSingleton(new ProtoCache(Path.Combine(dataDir, "protos")));
        builder.Services.AddSingleton(sp => new BackupService(Path.Combine(dataDir, "backups"), sp.GetRequiredService<LayoutStore>(), sp.GetRequiredService<ImageStore>(), sp.GetRequiredService<SettingsStore>()));
        builder.Services.AddSingleton<IAppControl>(new FakeAppControl());
        builder.Services.AddSingleton<IAppUpdates>(new FakeAppUpdates());
        var locator = new FakeLocator();
        builder.Services.AddSingleton<IInputSink>(new RecordingSink());
        builder.Services.AddSingleton<IFocusProbe>(new FakeFocus());
        builder.Services.AddSingleton<IGameActions>(new FakeGameActions());
        builder.Services.AddSingleton(new GameMonitor(locator, "auto"));
        var app = builder.Build();
        TestApp? self = null;
        app.Use((ctx, next) =>
        {
            ctx.Connection.RemoteIpAddress = self!.Remote;
            return next(ctx);
        });
        app.MapHorizonMFD();
        self = new TestApp(app, webDir, dataDir, locator);
        await app.StartAsync(ct);
        return self;
    }

    public string PairDevice(string name = "Phone") => Devices.Claim(Devices.StartPairing().Code, name).Token!;

    public async ValueTask DisposeAsync()
    {
        _http?.Dispose();
        await App.DisposeAsync();
    }
}

internal static class SampleLayouts
{
    public static JsonObject Minimal(string id, string name = "Test", int pages = 1) => new()
    {
        ["id"] = id,
        ["version"] = 1,
        ["name"] = name,
        ["grid"] = new JsonObject { ["columns"] = 4, ["rows"] = 3, ["gap"] = 8 },
        ["pages"] = new JsonArray([.. Enumerable.Range(0, pages).Select(i => (JsonNode)new JsonObject
        {
            ["id"] = $"p{i}",
            ["name"] = $"Page {i}",
            ["groups"] = new JsonArray(),
            ["widgets"] = new JsonArray(),
        })]),
    };
}

public sealed class LayoutStoreTests
{
    private readonly string _dataDir = TempDir.Create();

    private LayoutStore NewStore() => new(_dataDir);

    [Fact]
    public void Seeds_the_samples_once()
    {
        using (var store = NewStore())
        {
            var list = store.List();
            // Every bundled file is valid, or it would be missing here.
            Assert.Equal(BundledSamples().Select(s => s.Id).Order(StringComparer.Ordinal), list.Select(l => l.Id).Order(StringComparer.Ordinal));
            Assert.NotEmpty(list);
            foreach (var sample in list) Assert.True(store.Delete(sample.Id));
        }
        using var again = NewStore();
        Assert.Empty(again.List());
    }

    /// <summary>The bundled samples: the id each file's name stands for, and its text.</summary>
    private static IEnumerable<(string Id, string Text)> BundledSamples()
    {
        const string prefix = ".Layouts.Samples.";
        var assembly = typeof(LayoutStore).Assembly;
        foreach (var name in assembly.GetManifestResourceNames())
        {
            var at = name.IndexOf(prefix, StringComparison.Ordinal);
            if (at < 0) continue;
            using var reader = new StreamReader(assembly.GetManifestResourceStream(name)!);
            yield return (name[(at + prefix.Length)..^".json".Length], reader.ReadToEnd());
        }
    }

    /// <summary>The samples are public: an exported layout names the device it was made for, and images aren't bundled.</summary>
    [Fact]
    public void The_samples_name_no_device_and_no_uploaded_image()
    {
        foreach (var (id, text) in BundledSamples())
        {
            Assert.True(!text.Contains("\"deviceId\"", StringComparison.Ordinal), $"{id} has a deviceId");
            Assert.True(!text.Contains("\"deviceName\"", StringComparison.Ordinal), $"{id} has a deviceName");
            Assert.True(!text.Contains("\"image\"", StringComparison.Ordinal), $"{id} uses an uploaded image");
        }
    }

    [Fact]
    public void Round_trips_a_layout_and_changes_the_etag()
    {
        Directory.CreateDirectory(Path.Combine(_dataDir, LayoutStore.DirName));
        using var store = NewStore();
        Assert.Null(store.Put("test", SampleLayouts.Minimal("test"), out var saved));
        Assert.Equal(new LayoutSummary("test", "Test", 1, saved!.UpdatedAt), saved);

        var first = store.Get("test")!;
        Assert.Equal("Test", JsonNode.Parse(first.Json)!["name"]!.GetValue<string>());
        Assert.Null(store.Put("test", SampleLayouts.Minimal("test", "Renamed", 2), out _));
        var second = store.Get("test")!;
        Assert.NotEqual(first.ETag, second.ETag);

        var summary = Assert.Single(store.List());
        Assert.Equal(("Renamed", 2), (summary.Name, summary.Pages));
        Assert.True(store.Delete("test"));
        Assert.Null(store.Get("test"));
        Assert.False(store.Delete("test"));
    }

    [Fact]
    public void Lists_the_size_of_the_screen_a_layout_was_made_for()
    {
        Directory.CreateDirectory(Path.Combine(_dataDir, LayoutStore.DirName));
        using var store = NewStore();
        var layout = SampleLayouts.Minimal("tablet");
        layout["target"] = new JsonObject { ["width"] = 1180, ["height"] = 820.4, ["orientation"] = "landscape" };
        Assert.Null(store.Put("tablet", layout, out var saved));
        Assert.Equal(new LayoutTargetSize(1180, 820), saved!.Target);
        Assert.Equal(new LayoutTargetSize(1180, 820), Assert.Single(store.List()).Target);

        Assert.Null(LayoutStore.TargetSizeOf(null));
        Assert.Null(LayoutStore.TargetSizeOf(new JsonObject { ["width"] = "wide", ["height"] = 800 }));
        Assert.Null(LayoutStore.TargetSizeOf(new JsonObject { ["width"] = 0, ["height"] = 800 }));
    }

    [Theory]
    [InlineData("..")]
    [InlineData("../devices")]
    [InlineData("UPPER")]
    [InlineData("-dash-first")]
    [InlineData("line-break\n")]
    [InlineData("")]
    public void Rejects_bad_ids(string id)
    {
        using var store = NewStore();
        Assert.NotNull(store.Put(id, SampleLayouts.Minimal(id), out _));
        Assert.Null(store.Get(id));
        Assert.False(store.Delete(id));
    }

    [Fact]
    public void Validates_the_fields_the_server_needs()
    {
        using var store = NewStore();
        Assert.Contains("match", store.Put("a", SampleLayouts.Minimal("b"), out _));
        var noName = SampleLayouts.Minimal("a");
        noName["name"] = " ";
        Assert.Contains("name", store.Put("a", noName, out _));
        var badVersion = SampleLayouts.Minimal("a");
        badVersion["version"] = "1";
        Assert.Contains("version", store.Put("a", badVersion, out _));
        var noPages = SampleLayouts.Minimal("a");
        noPages.Remove("pages");
        Assert.Contains("pages", store.Put("a", noPages, out _));
        Assert.Contains("object", store.Put("a", new JsonArray(), out _));
    }

    [Fact]
    public void Rejects_oversize_layouts()
    {
        using var store = NewStore();
        var big = SampleLayouts.Minimal("big");
        big["notes"] = new string('x', LayoutStore.MaxBytes);
        Assert.Contains("too large", store.Put("big", big, out _));
    }

    [Fact]
    public void Skips_corrupt_files()
    {
        var dir = Path.Combine(_dataDir, LayoutStore.DirName);
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "broken.json"), "{ not json");
        File.WriteAllText(Path.Combine(dir, "nameless.json"), """{ "id": "nameless", "version": 1, "pages": [] }""");
        using var store = NewStore();
        Assert.Null(store.Put("ok", SampleLayouts.Minimal("ok"), out _));
        Assert.Equal(["ok"], store.List().Select(l => l.Id));
    }

    [Fact]
    public async Task Reports_hand_edits_once()
    {
        Directory.CreateDirectory(Path.Combine(_dataDir, LayoutStore.DirName));
        using var store = NewStore();
        var changes = new List<LayoutChange>();
        var got = new TaskCompletionSource();
        store.Changed += c =>
        {
            lock (changes) changes.Add(c);
            got.TrySetResult();
        };
        store.StartWatching();

        var path = Path.Combine(store.Directory, "hand.json");
        await File.WriteAllTextAsync(path, SampleLayouts.Minimal("hand").ToJsonString(), TestContext.Current.CancellationToken);
        await got.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        await Task.Delay(600, TestContext.Current.CancellationToken);

        var change = Assert.Single(changes);
        Assert.Equal("hand", change.Id);
        Assert.False(change.Deleted);
        Assert.Equal(store.Get("hand")!.ETag, change.ETag);
    }

    [Fact]
    public async Task A_write_and_its_file_event_are_one_change()
    {
        Directory.CreateDirectory(Path.Combine(_dataDir, LayoutStore.DirName));
        using var store = NewStore();
        var changes = new List<LayoutChange>();
        store.Changed += c =>
        {
            lock (changes) changes.Add(c);
        };
        store.StartWatching();
        Assert.Null(store.Put("mine", SampleLayouts.Minimal("mine"), out _));
        await Task.Delay(800, TestContext.Current.CancellationToken);
        Assert.Single(changes);
    }

    [Fact]
    [SupportedOSPlatform("windows")]
    public void An_edit_to_a_file_it_may_not_read_is_not_reported()
    {
        using var store = NewStore();
        store.Put("alpha", SampleLayouts.Minimal("alpha"), out _);
        var changes = new List<LayoutChange>();
        store.Changed += changes.Add;
        using (FileFaults.DenyRead(Path.Combine(store.Directory, "alpha.json")))
        {
            // Runs on a timer thread: an exception there would end the process.
            store.Flush("alpha");
        }
        Assert.Empty(changes);
    }

    [Fact]
    public void A_folder_deleted_while_running_comes_back_empty()
    {
        using var store = NewStore();
        store.Put("alpha", SampleLayouts.Minimal("alpha"), out _);
        System.IO.Directory.Delete(store.Directory, recursive: true);
        Assert.Empty(store.List());
        Assert.Null(store.Put("beta", SampleLayouts.Minimal("beta"), out _));
        Assert.Equal(["beta"], store.List().Select(l => l.Id));
    }

    [Fact]
    public void A_file_with_a_property_written_twice_does_not_hide_the_others()
    {
        using var store = NewStore();
        foreach (var layout in store.List()) store.Delete(layout.Id);
        store.Put("alpha", SampleLayouts.Minimal("alpha"), out _);
        File.WriteAllText(Path.Combine(store.Directory, "twice.json"), """{ "id": "twice", "name": "A", "name": "B", "version": 1, "pages": [] }""");
        File.WriteAllText(Path.Combine(store.Directory, "target.json"),
            """{ "id": "target", "name": "T", "version": 1, "pages": [], "target": { "width": 1, "width": 2, "height": 3 } }""");
        Assert.Equal(["target", "alpha"], store.List().Select(l => l.Id));
    }
}

public sealed class LayoutEndpointTests : IAsyncLifetime
{
    private TestApp _t = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public ValueTask DisposeAsync() => _t.DisposeAsync();

    private Task<HttpResponseMessage> Put(string id, JsonNode body, Action<HttpRequestMessage>? configure = null, bool guard = true)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, $"/layouts/{id}")
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        if (guard) request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        configure?.Invoke(request);
        return _t.Http.SendAsync(request, Ct);
    }

    [Fact]
    public async Task Lists_and_gets_layouts_with_an_etag_and_no_cors()
    {
        foreach (var sample in _t.Layouts.List()) _t.Layouts.Delete(sample.Id);
        Assert.Null(_t.Layouts.Put("mine", SampleLayouts.Minimal("mine", "Mine"), out _));

        var list = await _t.Http.GetAsync("/layouts", Ct);
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.False(list.Headers.Contains("Access-Control-Allow-Origin"));
        var body = await list.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("mine", body.GetProperty("layouts")[0].GetProperty("id").GetString());

        var get = await _t.Http.GetAsync("/layouts/mine", Ct);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        var etag = get.Headers.ETag!.Tag;
        Assert.Equal("Mine", (await get.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("name").GetString());

        var again = new HttpRequestMessage(HttpMethod.Get, "/layouts/mine");
        again.Headers.TryAddWithoutValidation("If-None-Match", etag);
        Assert.Equal(HttpStatusCode.NotModified, (await _t.Http.SendAsync(again, Ct)).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await _t.Http.GetAsync("/layouts/nope", Ct)).StatusCode);
    }

    [Fact]
    public async Task This_pc_saves_and_deletes_layouts()
    {
        var put = await Put("mine", SampleLayouts.Minimal("mine", "Mine"));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        Assert.Equal("Mine", (await put.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("name").GetString());
        Assert.NotNull(_t.Layouts.Get("mine"));

        Assert.Equal(HttpStatusCode.BadRequest, (await Put("mine", SampleLayouts.Minimal("other"))).StatusCode);

        var delete = new HttpRequestMessage(HttpMethod.Delete, "/layouts/mine");
        delete.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        Assert.Equal(HttpStatusCode.NoContent, (await _t.Http.SendAsync(delete, Ct)).StatusCode);
        Assert.Null(_t.Layouts.Get("mine"));
    }

    [Fact]
    public async Task Writes_need_the_header_and_the_same_origin()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await Put("mine", SampleLayouts.Minimal("mine"), guard: false)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await Put("mine", SampleLayouts.Minimal("mine"), r => r.Headers.Add("Origin", "http://evil.example"))).StatusCode);
        Assert.Null(_t.Layouts.Get("mine"));
    }

    [Fact]
    public async Task Paired_devices_cannot_write_yet()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        var put = await Put("mine", SampleLayouts.Minimal("mine"), r => r.Headers.Authorization = new("Bearer", token));
        Assert.Equal(HttpStatusCode.Forbidden, put.StatusCode);

        var read = new HttpRequestMessage(HttpMethod.Get, "/layouts");
        read.Headers.Authorization = new("Bearer", token);
        Assert.Equal(HttpStatusCode.OK, (await _t.Http.SendAsync(read, Ct)).StatusCode);
    }

    [Fact]
    public async Task Only_json_is_accepted()
    {
        var request = new HttpRequestMessage(HttpMethod.Put, "/layouts/mine") { Content = new StringContent("id=mine") };
        request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, (await _t.Http.SendAsync(request, Ct)).StatusCode);

        var broken = new HttpRequestMessage(HttpMethod.Put, "/layouts/mine") { Content = new StringContent("{", Encoding.UTF8, "application/json") };
        broken.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        Assert.Equal(HttpStatusCode.BadRequest, (await _t.Http.SendAsync(broken, Ct)).StatusCode);
    }

    [Fact]
    public async Task Saves_only_over_the_version_the_editor_loaded()
    {
        var first = await Put("mine", SampleLayouts.Minimal("mine", "One"));
        var etag = first.Headers.ETag!.Tag;
        Assert.Equal(_t.Layouts.Get("mine")!.ETag, etag);

        var second = await Put("mine", SampleLayouts.Minimal("mine", "Two"), r => r.Headers.TryAddWithoutValidation("If-Match", etag));
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        var newEtag = second.Headers.ETag!.Tag;
        Assert.NotEqual(etag, newEtag);

        // A second editor still holding the first version.
        var stale = await Put("mine", SampleLayouts.Minimal("mine", "Three"), r => r.Headers.TryAddWithoutValidation("If-Match", etag));
        Assert.Equal(HttpStatusCode.PreconditionFailed, stale.StatusCode);
        Assert.Equal(newEtag, (await stale.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("etag").GetString());
        Assert.Equal("Two", JsonNode.Parse(_t.Layouts.Get("mine")!.Json)!["name"]!.GetValue<string>());

        var gone = await Put("gone", SampleLayouts.Minimal("gone"), r => r.Headers.TryAddWithoutValidation("If-Match", etag));
        Assert.Equal(HttpStatusCode.PreconditionFailed, gone.StatusCode);
        Assert.Null(_t.Layouts.Get("gone"));
    }

    [Fact]
    public async Task New_layouts_never_replace_one()
    {
        Assert.Equal(HttpStatusCode.OK, (await Put("fresh", SampleLayouts.Minimal("fresh", "A"), r => r.Headers.TryAddWithoutValidation("If-None-Match", "*"))).StatusCode);
        var again = await Put("fresh", SampleLayouts.Minimal("fresh", "B"), r => r.Headers.TryAddWithoutValidation("If-None-Match", "*"));
        Assert.Equal(HttpStatusCode.PreconditionFailed, again.StatusCode);
        Assert.Equal("A", JsonNode.Parse(_t.Layouts.Get("fresh")!.Json)!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task Lists_the_key_names()
    {
        var body = await _t.Http.GetFromJsonAsync<JsonElement>("/input/keys", Ct);
        var keys = body.GetProperty("keys").EnumerateArray().Select(k => k.GetString()).ToList();
        Assert.Contains("n", keys);
        Assert.Contains("np_1", keys);
        Assert.Contains("lalt", keys);
        Assert.Equal(6, body.GetProperty("modifiers").GetArrayLength());
    }

    [Theory]
    [InlineData("/view")]
    [InlineData("/view/mine")]
    [InlineData("/edit")]
    [InlineData("/edit/mine")]
    public async Task Viewer_pages_serve_the_app(string url)
    {
        var response = await _t.Http.GetAsync(url, Ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("<title>app</title>", await response.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task A_locked_file_is_an_error_message_not_a_blank_500()
    {
        _t.Layouts.Put("alpha", SampleLayouts.Minimal("alpha"), out _);
        using var held = FileFaults.Lock(Path.Combine(_t.Layouts.Directory, "alpha.json"));

        async Task Check(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
            Assert.Contains("alpha", JsonNode.Parse(await response.Content.ReadAsStringAsync(Ct))!["error"]!.GetValue<string>());
        }
        await Check(await _t.Http.GetAsync("/layouts/alpha", Ct));
        foreach (var method in new[] { HttpMethod.Put, HttpMethod.Delete })
        {
            var request = new HttpRequestMessage(method, "/layouts/alpha");
            request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
            if (method == HttpMethod.Put) request.Content = JsonContent.Create(SampleLayouts.Minimal("alpha", "New"));
            await Check(await _t.Http.SendAsync(request, Ct));
        }
    }

    [Fact]
    public async Task New_layouts_cannot_take_a_device_name()
    {
        async Task<HttpResponseMessage> Put(string id)
        {
            var request = new HttpRequestMessage(HttpMethod.Put, "/layouts/" + id) { Content = JsonContent.Create(SampleLayouts.Minimal(id)) };
            request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
            return await _t.Http.SendAsync(request, Ct);
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await Put("aux")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Put("aux-layout")).StatusCode);
    }
}
