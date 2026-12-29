using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using HorizonMFD.Core;
using HorizonMFD.Core.Settings;
using HorizonMFD.Core.Store;
using EventType = Sc.Game.Telemetry.V1.GameEvent.Types.GameEventType;

namespace HorizonMFD.Tests;

public sealed class EndpointTests : IAsyncLifetime
{
    private readonly string _webDir = Path.Combine(Path.GetTempPath(), "horizonmfd-tests", Guid.NewGuid().ToString("N"));
    private WebApplication _app = null!;
    private HttpClient _http = null!;
    private TelemetryStore Store => _app.Services.GetRequiredService<TelemetryStore>();

    public async ValueTask InitializeAsync()
    {
        Directory.CreateDirectory(Path.Combine(_webDir, "assets"));
        await File.WriteAllTextAsync(Path.Combine(_webDir, "index.html"), "<!doctype html><title>debug</title>");
        await File.WriteAllTextAsync(Path.Combine(_webDir, "assets", "app-123.js"), "console.log(1)");
        Directory.CreateDirectory(Path.Combine(_webDir, "icons"));
        await File.WriteAllTextAsync(Path.Combine(_webDir, "icons", "icon-192.png"), "png");
        await File.WriteAllTextAsync(Path.Combine(_webDir, "manifest.webmanifest"), "{}");
        await File.WriteAllTextAsync(Path.Combine(_webDir, "sw.js"), "// sw");
        await File.WriteAllTextAsync(Path.Combine(_webDir, "workbox-abc123.js"), "// workbox");

        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddHorizonMFDCore(new AppSettings { WebDir = _webDir }, startBackgroundServices: false);
        _app = builder.Build();
        _app.MapHorizonMFD();
        await _app.StartAsync();
        _http = _app.GetTestClient();
    }

    public async ValueTask DisposeAsync()
    {
        _http.Dispose();
        await _app.DisposeAsync();
        try { Directory.Delete(_webDir, recursive: true); } catch (IOException) { }
    }

    private async Task<(HttpStatusCode Status, JsonElement Body, HttpResponseMessage Response)> GetJson(string url)
    {
        var response = await _http.GetAsync(url, TestContext.Current.CancellationToken);
        var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)).RootElement;
        return (response.StatusCode, body, response);
    }

    [Fact]
    public async Task Api_lists_endpoints_with_kebab_case_sections()
    {
        var (status, body, response) = await GetJson("/api");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("*", response.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("no-store", response.Headers.CacheControl!.ToString());
        var endpoints = body.GetProperty("endpoints").EnumerateArray().Select(e => e.GetString()).ToArray();
        Assert.Contains("/telemetry/force-feedback", endpoints);
        Assert.Contains("/debug/", endpoints);
        Assert.Contains("/", endpoints);
    }

    [Theory]
    [InlineData("/status")]
    [InlineData("/schema")]
    [InlineData("/telemetry")]
    [InlineData("/telemetry/actor")]
    public async Task Any_website_may_read_the_telemetry(string path)
    {
        var response = await _http.GetAsync(path, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("*", response.Headers.GetValues("Access-Control-Allow-Origin").Single());
    }

    [Theory]
    [InlineData("/layouts")]
    [InlineData("/layouts/any")]
    [InlineData("/images")]
    [InlineData("/setup/checks")]
    [InlineData("/input/keys")]
    [InlineData("/game-actions")]
    [InlineData("/settings/values")]
    [InlineData("/devices/list")]
    [InlineData("/pair/status")]
    [InlineData("/view")]
    [InlineData("/nope")]
    public async Task Nothing_else_is_shared_with_other_websites(string path)
    {
        var ct = TestContext.Current.CancellationToken;
        Assert.False((await _http.GetAsync(path, ct)).Headers.Contains("Access-Control-Allow-Origin"));

        var preflight = await _http.SendAsync(new HttpRequestMessage(HttpMethod.Options, path), ct);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, preflight.StatusCode);
        Assert.False(preflight.Headers.Contains("Access-Control-Allow-Origin"));

        // DNS rebinding: the page's own host name, now pointing at 127.0.0.1.
        var rebound = new HttpRequestMessage(HttpMethod.Get, path);
        rebound.Headers.Host = "evil.example:29100";
        Assert.Equal(HttpStatusCode.Forbidden, (await _http.SendAsync(rebound, ct)).StatusCode);
    }

    [Fact]
    public async Task Pages_say_what_they_may_load_and_that_they_cannot_be_framed()
    {
        var ct = TestContext.Current.CancellationToken;
        var page = await _http.GetAsync("/", ct);
        var policy = page.Headers.GetValues("Content-Security-Policy").Single();
        Assert.Contains("frame-ancestors 'none'", policy);
        Assert.Contains("script-src 'self';", policy);
        Assert.Contains("img-src 'self' data: blob:;", policy);
        Assert.Equal("no-referrer", page.Headers.GetValues("Referrer-Policy").Single());
        Assert.Equal("nosniff", page.Headers.GetValues("X-Content-Type-Options").Single());

        var asset = await _http.GetAsync("/assets/app-123.js", ct);
        Assert.Equal("nosniff", asset.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.False(asset.Headers.Contains("Content-Security-Policy"));
    }

    [Fact]
    public async Task Status_uses_camel_case_and_iso_dates()
    {
        Store.Ingest(Frames.Decode(Frames.Actor()));
        var (_, body, _) = await GetJson("/status");

        Assert.True(body.GetProperty("connected").GetBoolean());
        Assert.Equal(1, body.GetProperty("framesReceived").GetInt32());
        Assert.Equal("bundled", body.GetProperty("protoSource").GetString());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("lastError").ValueKind);
        Assert.Matches(@"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$", body.GetProperty("lastFrameAt").GetString());
    }

    [Theory]
    [InlineData("/telemetry/force-feedback")]
    [InlineData("/telemetry/force_feedback")]
    [InlineData("/telemetry/Force-Feedback")]
    public async Task Section_lookup_accepts_aliases(string url)
    {
        var (status, body, _) = await GetJson(url);
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("data").ValueKind);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("updatedAt").ValueKind);
        Assert.False(body.GetProperty("connected").GetBoolean());
    }

    [Fact]
    public async Task Section_returns_data_with_proto_field_names()
    {
        Store.Ingest(Frames.Decode(Frames.Actor(seat: "turret")));
        var (_, body, _) = await GetJson("/telemetry/actor");
        Assert.Equal("turret", body.GetProperty("data").GetProperty("state").GetProperty("seat_name").GetString());
    }

    [Fact]
    public async Task Unknown_section_is_404_with_the_section_list()
    {
        var (status, body, _) = await GetJson("/telemetry/nope");
        Assert.Equal(HttpStatusCode.NotFound, status);
        Assert.Equal("Unknown section \"nope\"", body.GetProperty("error").GetString());
        Assert.Equal(12, body.GetProperty("sections").GetArrayLength());
    }

    [Fact]
    public async Task Events_support_since_and_reject_bad_values()
    {
        Store.Ingest(Frames.Decode(Frames.Events(EventType.ActorSpawn)));
        var receivedAt = Store.GetEvents()[0].ReceivedAt;

        var (_, all, _) = await GetJson("/telemetry/events");
        Assert.Equal(1, all.GetProperty("events").GetArrayLength());
        Assert.Equal(1, all.GetProperty("events")[0].GetProperty("seq").GetInt32());

        var (_, none, _) = await GetJson($"/telemetry/events?since={receivedAt.ToUnixTimeMilliseconds()}");
        Assert.Equal(0, none.GetProperty("events").GetArrayLength());

        var iso = Uri.EscapeDataString(receivedAt.AddSeconds(-1).ToString("O"));
        var (_, some, _) = await GetJson($"/telemetry/events?since={iso}");
        Assert.Equal(1, some.GetProperty("events").GetArrayLength());

        var response = await _http.GetAsync("/telemetry/events?since=yesterday-ish", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(
            """{"error":"Invalid 'since' (use epoch ms or an ISO date)"}""",
            await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Theory]
    [InlineData("2000", 2000)]
    [InlineData("500ms", 500)]
    [InlineData("2s", 2000)]
    [InlineData("1.5m", 90000)]
    [InlineData(" 3S ", 3000)]
    public void Parses_max_age(string raw, double ms)
    {
        Assert.True(HorizonMFD.Core.Http.Endpoints.TryParseDuration(raw, out var duration));
        Assert.Equal(TimeSpan.FromMilliseconds(ms), duration);
    }

    [Theory]
    [InlineData("soon")]
    [InlineData("-5")]
    [InlineData("2h")]
    [InlineData("ms")]
    [InlineData("99999999999999999999")]
    [InlineData("99999999999999999m")]
    public void Rejects_bad_max_age(string raw) =>
        Assert.False(HorizonMFD.Core.Http.Endpoints.TryParseDuration(raw, out _));

    [Theory]
    [InlineData("/telemetry?maxAge=99999999999999999999")]
    [InlineData("/telemetry/actor?maxAge=99999999999999999999")]
    [InlineData("/telemetry/events?since=1e20")]
    [InlineData("/telemetry/events?since=-1e20")]
    public async Task Out_of_range_values_are_a_400_not_a_500(string url)
    {
        var response = await _http.GetAsync(url, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Stream_ends_when_the_app_stops()
    {
        var ct = TestContext.Current.CancellationToken;
        using var response = await _http.GetAsync("/telemetry/stream", HttpCompletionOption.ResponseHeadersRead, ct);
        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(ct));
        Assert.Equal("snapshot", (await ReadEvent(reader, ct)).Name);

        _app.Services.GetRequiredService<Microsoft.Extensions.Hosting.IHostApplicationLifetime>().StopApplication();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        while (await reader.ReadLineAsync(timeout.Token) is not null) { }
    }

    [Fact]
    public async Task Debug_page_works_with_a_trailing_slash_on_the_web_root()
    {
        var ct = TestContext.Current.CancellationToken;
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddHorizonMFDCore(new AppSettings { WebDir = _webDir }, startBackgroundServices: false);
        builder.Services.AddSingleton(new HorizonMFD.Core.Http.WebRoot(_webDir + Path.DirectorySeparatorChar));
        await using var app = builder.Build();
        app.MapHorizonMFD();
        await app.StartAsync(ct);
        using var http = app.GetTestClient();

        var asset = await http.GetAsync("/assets/app-123.js", ct);
        Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        Assert.Equal("console.log(1)", await asset.Content.ReadAsStringAsync(ct));
        Assert.Equal(_webDir, AppPaths.ResolveDir(_webDir + Path.DirectorySeparatorChar));
    }

    [Fact]
    public async Task Max_age_hides_stale_sections()
    {
        Store.Ingest(Frames.Decode(Frames.Actor()));
        await Task.Delay(30, TestContext.Current.CancellationToken);

        var (_, fresh, _) = await GetJson("/telemetry/actor?maxAge=1m");
        Assert.False(fresh.GetProperty("stale").GetBoolean());
        Assert.Equal(JsonValueKind.Object, fresh.GetProperty("data").ValueKind);

        var (_, stale, _) = await GetJson("/telemetry/actor?maxAge=10ms");
        Assert.True(stale.GetProperty("stale").GetBoolean());
        Assert.Equal(JsonValueKind.Null, stale.GetProperty("data").ValueKind);
        Assert.Equal(JsonValueKind.String, stale.GetProperty("updatedAt").ValueKind);

        var (_, never, _) = await GetJson("/telemetry/turret?maxAge=10ms");
        Assert.False(never.GetProperty("stale").GetBoolean());

        var (_, plain, _) = await GetJson("/telemetry/actor");
        Assert.False(plain.TryGetProperty("stale", out _));

        var (_, all, _) = await GetJson("/telemetry?maxAge=10ms");
        Assert.True(all.GetProperty("sections").GetProperty("actor").GetProperty("stale").GetBoolean());
        var (_, allPlain, _) = await GetJson("/telemetry");
        Assert.False(allPlain.GetProperty("sections").GetProperty("actor").TryGetProperty("stale", out _));

        var (status, bad, _) = await GetJson("/telemetry/actor?maxAge=later");
        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.StartsWith("Invalid 'maxAge'", bad.GetProperty("error").GetString());
    }

    [Fact]
    public async Task Schema_lists_sections_messages_and_enums()
    {
        var (status, body, _) = await GetJson("/schema");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("bundled", body.GetProperty("protoSource").GetString());
        Assert.Equal("sc.game.telemetry.v1.TelemetryStreamResponse", body.GetProperty("root").GetString());
        Assert.Equal("sc.game.telemetry.v1.ActorFrame", body.GetProperty("sections").GetProperty("actor").GetString());

        var actorState = body.GetProperty("messages").GetProperty("sc.game.telemetry.v1.ActorState").GetProperty("fields").EnumerateArray().ToArray();
        var uec = actorState.Single(f => f.GetProperty("name").GetString() == "uec_balance");
        Assert.Equal("int64", uec.GetProperty("type").GetString());
        Assert.Equal("string", uec.GetProperty("jsonType").GetString());
        var locomotion = actorState.Single(f => f.GetProperty("name").GetString() == "locomotion");
        Assert.Equal("sc.game.telemetry.v1.ActorLocomotionState", locomotion.GetProperty("typeName").GetString());

        var values = body.GetProperty("enums").GetProperty("sc.game.telemetry.v1.ActorLocomotionState").EnumerateArray().Select(v => v.GetString());
        Assert.Contains("ACTOR_LOCOMOTION_STATE_SEATED", values);

        var events = body.GetProperty("messages").GetProperty("sc.game.telemetry.v1.EventsFrame").GetProperty("fields")[0];
        Assert.True(events.GetProperty("repeated").GetBoolean());
        Assert.Equal("array", events.GetProperty("jsonType").GetString());
    }

    [Fact]
    public async Task Sections_from_the_game_log_are_listed_and_served()
    {
        var (_, schema, _) = await GetJson("/schema");
        Assert.Equal("horizonmfd.gamelog.v1.LogLoadout", schema.GetProperty("sections").GetProperty("log_loadout").GetString());
        var armor = schema.GetProperty("messages").GetProperty("horizonmfd.gamelog.v1.LogArmor").GetProperty("fields").EnumerateArray();
        Assert.Contains(armor, f => f.GetProperty("name").GetString() == "weight");

        _app.Services.GetRequiredService<TelemetryStore>().SetLogSection("log_loadout", JsonSerializer.SerializeToElement(new { weapons = Array.Empty<string>() }));
        var (status, body, _) = await GetJson("/telemetry/log-loadout");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Contains("weapons", body.GetRawText());
    }

    [Fact]
    public async Task Status_includes_game_and_proto_build()
    {
        var (_, body, _) = await GetJson("/status");
        Assert.False(body.GetProperty("game").GetProperty("running").GetBoolean());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("protoBuild").ValueKind);
    }

    [Fact]
    public async Task Telemetry_returns_status_and_all_sections()
    {
        var (_, body, _) = await GetJson("/telemetry");
        Assert.True(body.TryGetProperty("status", out _));
        Assert.Equal(12, body.GetProperty("sections").EnumerateObject().Count());
    }

    [Fact]
    public async Task Unknown_paths_and_methods_are_rejected()
    {
        var (status, body, _) = await GetJson("/nope/really");
        Assert.Equal(HttpStatusCode.NotFound, status);
        Assert.Equal("Not found", body.GetProperty("error").GetString());

        var post = await _http.PostAsync("/status", null, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, post.StatusCode);

        var options = await _http.SendAsync(new HttpRequestMessage(HttpMethod.Options, "/status"), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NoContent, options.StatusCode);
        Assert.Equal("GET, OPTIONS", options.Headers.GetValues("Access-Control-Allow-Methods").Single());
    }

    [Fact]
    public async Task Web_app_serves_assets_and_client_routes()
    {
        var ct = TestContext.Current.CancellationToken;
        var redirect = await _http.GetAsync("/debug", ct);
        Assert.Equal(HttpStatusCode.Redirect, redirect.StatusCode);
        Assert.Equal("/debug/", redirect.Headers.Location!.ToString());

        var index = await _http.GetAsync("/debug/", ct);
        Assert.Equal("text/html; charset=utf-8", index.Content.Headers.ContentType!.ToString());
        Assert.Equal("no-cache", index.Headers.CacheControl!.ToString());

        // The home page is a client route too; the JSON list of endpoints moved to /api.
        var home = await _http.GetAsync("/", ct);
        Assert.Equal("text/html; charset=utf-8", home.Content.Headers.ContentType!.ToString());

        var asset = await _http.GetAsync("/assets/app-123.js", ct);
        Assert.Equal("console.log(1)", await asset.Content.ReadAsStringAsync(ct));
        Assert.Contains("immutable", asset.Headers.CacheControl!.ToString());

        var fallback = await _http.GetAsync("/debug/some/route", ct);
        Assert.Contains("<title>debug</title>", await fallback.Content.ReadAsStringAsync(ct));

        var escape = await _http.GetAsync("/debug/..%2F..%2Fsecret.txt", ct);
        Assert.Contains("<title>debug</title>", await escape.Content.ReadAsStringAsync(ct));

        var setup = await _http.GetAsync("/setup", ct);
        Assert.Contains("<title>debug</title>", await setup.Content.ReadAsStringAsync(ct));

        // Assets have no index.html fallback, and can't escape the web root.
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/assets/missing.js", ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/assets/..%2F..%2Fsecret.txt", ct)).StatusCode);
    }

    [Fact]
    public async Task Web_app_serves_the_install_files_at_the_root()
    {
        var ct = TestContext.Current.CancellationToken;
        var manifest = await _http.GetAsync("/manifest.webmanifest", ct);
        Assert.Equal("application/manifest+json", manifest.Content.Headers.ContentType!.MediaType);
        Assert.Equal("no-cache", manifest.Headers.CacheControl!.ToString());

        var worker = await _http.GetAsync("/sw.js", ct);
        Assert.Equal("// sw", await worker.Content.ReadAsStringAsync(ct));
        Assert.Equal("no-cache", worker.Headers.CacheControl!.ToString());
        Assert.Equal("// workbox", await _http.GetStringAsync("/workbox-abc123.js", ct));
        Assert.Equal("png", await _http.GetStringAsync("/icons/icon-192.png", ct));

        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/icons/missing.png", ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _http.GetAsync("/icons/..%2Findex.html", ct)).StatusCode);
    }

    [Fact]
    public async Task Stream_sends_snapshot_then_updates()
    {
        var ct = TestContext.Current.CancellationToken;
        using var request = new HttpRequestMessage(HttpMethod.Get, "/telemetry/stream");
        using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        Assert.Equal("text/event-stream; charset=utf-8", response.Content.Headers.ContentType!.ToString());

        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync(ct));
        var (name, snapshot) = await ReadEvent(reader, ct);
        Assert.Equal("snapshot", name);
        Assert.False(snapshot.GetProperty("sections").TryGetProperty("events", out _));
        Assert.True(snapshot.GetProperty("sections").TryGetProperty("actor", out _));

        Store.Ingest(Frames.Decode(Frames.Turret(true)));
        JsonElement update;
        do (name, update) = await ReadEvent(reader, ct); while (name != "update");

        Assert.Equal(["turret"], update.GetProperty("sections").EnumerateObject().Select(p => p.Name));
        Assert.True(update.GetProperty("sections").GetProperty("turret").GetProperty("data").GetProperty("light_amplification").GetBoolean());
    }

    private static async Task<(string Name, JsonElement Data)> ReadEvent(StreamReader reader, CancellationToken ct)
    {
        string? name = null, data = null;
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            if (line.StartsWith("event: ", StringComparison.Ordinal)) name = line[7..];
            else if (line.StartsWith("data: ", StringComparison.Ordinal)) data = line[6..];
            else if (line.Length == 0 && name is not null && data is not null) return (name, JsonDocument.Parse(data).RootElement);
        }
        throw new EndOfStreamException();
    }
}
