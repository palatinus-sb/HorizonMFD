using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Store;
using EventType = Sc.Game.Telemetry.V1.GameEvent.Types.GameEventType;

namespace ScDataTunnel.Tests;

public sealed class EndpointTests : IAsyncLifetime
{
    private readonly string _webDir = Path.Combine(Path.GetTempPath(), "sc-data-tunnel-tests", Guid.NewGuid().ToString("N"));
    private WebApplication _app = null!;
    private HttpClient _http = null!;
    private TelemetryStore Store => _app.Services.GetRequiredService<TelemetryStore>();

    public async ValueTask InitializeAsync()
    {
        Directory.CreateDirectory(Path.Combine(_webDir, "assets"));
        await File.WriteAllTextAsync(Path.Combine(_webDir, "index.html"), "<!doctype html><title>debug</title>");
        await File.WriteAllTextAsync(Path.Combine(_webDir, "assets", "app-123.js"), "console.log(1)");

        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddScDataTunnelCore(new AppSettings { WebDir = _webDir }, startTelemetryClient: false);
        _app = builder.Build();
        _app.MapScDataTunnel();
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
    public async Task Root_lists_endpoints_with_kebab_case_sections()
    {
        var (status, body, response) = await GetJson("/");
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("*", response.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("no-store", response.Headers.CacheControl!.ToString());
        var endpoints = body.GetProperty("endpoints").EnumerateArray().Select(e => e.GetString()).ToArray();
        Assert.Contains("/telemetry/force-feedback", endpoints);
        Assert.Contains("/debug/", endpoints);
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
        Assert.Equal(6, body.GetProperty("sections").GetArrayLength());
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

    [Fact]
    public async Task Telemetry_returns_status_and_all_sections()
    {
        var (_, body, _) = await GetJson("/telemetry");
        Assert.True(body.TryGetProperty("status", out _));
        Assert.Equal(6, body.GetProperty("sections").EnumerateObject().Count());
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
    public async Task Debug_page_serves_files_with_spa_fallback()
    {
        var ct = TestContext.Current.CancellationToken;
        var redirect = await _http.GetAsync("/debug", ct);
        Assert.Equal(HttpStatusCode.Redirect, redirect.StatusCode);
        Assert.Equal("/debug/", redirect.Headers.Location!.ToString());

        var index = await _http.GetAsync("/debug/", ct);
        Assert.Equal("text/html; charset=utf-8", index.Content.Headers.ContentType!.ToString());
        Assert.Equal("no-cache", index.Headers.CacheControl!.ToString());

        var asset = await _http.GetAsync("/debug/assets/app-123.js", ct);
        Assert.Equal("console.log(1)", await asset.Content.ReadAsStringAsync(ct));
        Assert.Contains("immutable", asset.Headers.CacheControl!.ToString());

        var fallback = await _http.GetAsync("/debug/some/route", ct);
        Assert.Contains("<title>debug</title>", await fallback.Content.ReadAsStringAsync(ct));

        var escape = await _http.GetAsync("/debug/..%2F..%2Fsecret.txt", ct);
        Assert.Contains("<title>debug</title>", await escape.Content.ReadAsStringAsync(ct));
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
