using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using StarMFD.Core;
using StarMFD.Core.Http;
using StarMFD.Core.Pairing;
using StarMFD.Core.Settings;

namespace StarMFD.Tests;

public sealed class AccessControlTests : IAsyncLifetime
{
    private static readonly IPAddress LanClient = IPAddress.Parse("192.168.1.50");

    private readonly string _webDir = TempDir.Create();
    private DeviceStore _store = null!;
    private WebApplication _app = null!;
    private HttpClient _http = null!;
    private IPAddress? _remote = IPAddress.Loopback;
    private IPAddress? _local;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await File.WriteAllTextAsync(Path.Combine(_webDir, "index.html"), "<!doctype html><title>app</title>", Ct);
        Directory.CreateDirectory(Path.Combine(_webDir, "assets"));
        await File.WriteAllTextAsync(Path.Combine(_webDir, "assets", "app.js"), "console.log(1)", Ct);

        _store = new DeviceStore(TempDir.Create());
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddStarMFDCore(new AppSettings { WebDir = _webDir }, startBackgroundServices: false);
        builder.Services.AddSingleton(_store);
        _app = builder.Build();
        // TestServer leaves the remote address empty; set it like Kestrel would.
        _app.Use((ctx, next) =>
        {
            ctx.Connection.RemoteIpAddress = _remote;
            ctx.Connection.LocalIpAddress = _local;
            return next(ctx);
        });
        _app.MapStarMFD();
        await _app.StartAsync(Ct);
        _http = _app.GetTestClient();
    }

    public async ValueTask DisposeAsync()
    {
        _http.Dispose();
        await _app.DisposeAsync();
    }

    private Task<HttpResponseMessage> Send(HttpMethod method, string url, Action<HttpRequestMessage>? configure = null)
    {
        var request = new HttpRequestMessage(method, url);
        configure?.Invoke(request);
        return _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, Ct);
    }

    private static Action<HttpRequestMessage> Bearer(string token) =>
        r => r.Headers.Authorization = new("Bearer", token);

    private static Action<HttpRequestMessage> Cookie(string token) =>
        r => r.Headers.Add("Cookie", $"{AccessControl.CookieName}={token}");

    private static Action<HttpRequestMessage> Guarded() =>
        r => r.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);

    private string PairDirectly() => _store.Claim(_store.StartPairing().Code, "Phone").Token!;

    private static async Task<JsonElement> Body(HttpResponseMessage response) =>
        JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct)).RootElement;

    [Fact]
    public async Task This_pc_needs_no_token()
    {
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/status")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/debug/")).StatusCode);
    }

    [Fact]
    public async Task Ipv4_mapped_addresses_from_the_dual_mode_socket_are_classified_too()
    {
        _remote = IPAddress.Loopback.MapToIPv6();
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/status")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/devices/list")).StatusCode);
        _remote = IPAddress.IPv6Loopback;
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/status")).StatusCode);
        _remote = LanClient.MapToIPv6();
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Get, "/status")).StatusCode);
    }

    [Fact]
    public async Task A_lan_request_marks_the_firewall_check_ok()
    {
        _remote = LanClient;
        await Send(HttpMethod.Get, "/status");

        _remote = IPAddress.Loopback;
        var checks = (await Body(await Send(HttpMethod.Get, "/setup/checks"))).GetProperty("checks");
        var firewall = checks.EnumerateArray().Single(c => c.GetProperty("id").GetString() == "firewall");
        Assert.Equal("ok", firewall.GetProperty("status").GetString());
        Assert.Contains("192.168.1.50", firewall.GetProperty("detail").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task This_pc_calling_its_own_lan_address_proves_nothing()
    {
        _remote = LanClient;
        _local = LanClient.MapToIPv6();
        await Send(HttpMethod.Get, "/status");
        Assert.Null(_app.Services.GetRequiredService<LanActivity>().Last);
    }

    [Fact]
    public async Task Unpaired_lan_devices_get_401_for_the_api()
    {
        _remote = LanClient;
        var response = await Send(HttpMethod.Get, "/status");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("/pair", (await Body(response)).GetProperty("pair").GetString());
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Get, "/telemetry/stream")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Get, "/setup/checks")).StatusCode);
    }

    [Fact]
    public async Task Unpaired_lan_page_loads_go_to_the_pairing_page()
    {
        _remote = LanClient;
        var response = await Send(HttpMethod.Get, "/debug/", r => r.Headers.Add("Accept", "text/html,application/xhtml+xml"));
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal("/pair", response.Headers.Location!.ToString());
    }

    [Fact]
    public async Task Unpaired_lan_devices_can_load_the_pairing_page_and_its_assets()
    {
        _remote = LanClient;
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/pair")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/assets/app.js")).StatusCode);
        // The install files: not built here (404), but not refused (401) either.
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Get, "/manifest.webmanifest")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Get, "/icons/icon-192.png")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Get, "/sw.js")).StatusCode);
        var status = await Body(await Send(HttpMethod.Get, "/pair/status", r => r.Headers.Add("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)")));
        Assert.Equal("anonymous", status.GetProperty("client").GetString());
        Assert.Equal("iPhone", status.GetProperty("suggestedName").GetString());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Paired_devices_get_in_with_the_cookie_or_a_bearer_token(bool cookie)
    {
        var token = PairDirectly();
        _remote = LanClient;
        var auth = cookie ? Cookie(token) : Bearer(token);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/status", auth)).StatusCode);
        using var stream = await Send(HttpMethod.Get, "/telemetry/stream", auth);
        Assert.Equal(HttpStatusCode.OK, stream.StatusCode);
        var status = await Body(await Send(HttpMethod.Get, "/pair/status", auth));
        Assert.Equal("paired", status.GetProperty("client").GetString());
        Assert.Equal("Phone", status.GetProperty("name").GetString());
        Assert.False(string.IsNullOrEmpty(status.GetProperty("deviceId").GetString()));
    }

    [Fact]
    public async Task Devices_paired_before_the_rename_get_in_with_their_old_cookie()
    {
        var token = PairDirectly();
        _remote = LanClient;
        var status = await Body(await Send(HttpMethod.Get, "/pair/status",
            r => r.Headers.Add("Cookie", $"{AccessControl.LegacyCookieName}={token}")));
        Assert.Equal("paired", status.GetProperty("client").GetString());
    }

    [Fact]
    public async Task Paired_devices_may_use_any_host_name()
    {
        // The loopback Host rule is for this PC only: a device reaches the PC by its LAN address or name.
        var token = PairDirectly();
        _remote = LanClient;
        var response = await Send(HttpMethod.Get, "/layouts", r =>
        {
            Bearer(token)(r);
            r.Headers.Host = "my-pc:29100";
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Revoked_tokens_are_turned_away()
    {
        var token = PairDirectly();
        _store.Revoke(_store.List().Single().Id);
        _remote = LanClient;
        Assert.Equal(HttpStatusCode.Unauthorized, (await Send(HttpMethod.Get, "/status", Bearer(token))).StatusCode);
    }

    [Fact]
    public async Task Paired_devices_cannot_see_or_change_the_device_list()
    {
        var token = PairDirectly();
        _remote = LanClient;
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Get, "/devices/list", Bearer(token))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, "/devices/pairing", r => { Bearer(token)(r); Guarded()(r); })).StatusCode);
        var id = _store.List().Single().Id;
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Delete, $"/devices/{id}", r => { Bearer(token)(r); Guarded()(r); })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Put, $"/devices/{id}", r => { Bearer(token)(r); Guarded()(r); r.Content = JsonContent.Create(new { anyKey = true }); })).StatusCode);
        Assert.False(Assert.Single(_store.List()).AnyKey);
    }

    [Fact]
    public async Task A_device_is_allowed_any_key_on_the_pc()
    {
        PairDirectly();
        var id = _store.List().Single().Id;
        Task<HttpResponseMessage> Put(string deviceId, object body, bool guarded = true) => Send(HttpMethod.Put, $"/devices/{deviceId}", r =>
        {
            if (guarded) Guarded()(r);
            r.Content = JsonContent.Create(body);
        });
        async Task<bool> Listed() => (await Body(await Send(HttpMethod.Get, "/devices/list"))).GetProperty("devices")[0].GetProperty("anyKey").GetBoolean();

        Assert.False(await Listed());
        Assert.Equal(HttpStatusCode.Forbidden, (await Put(id, new { anyKey = true }, guarded: false)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Put(id, new { })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Put("nope", new { anyKey = true })).StatusCode);
        Assert.False(await Listed());

        Assert.Equal(HttpStatusCode.NoContent, (await Put(id, new { anyKey = true })).StatusCode);
        Assert.True(await Listed());
        Assert.Equal(HttpStatusCode.NoContent, (await Put(id, new { anyKey = false })).StatusCode);
        Assert.False(await Listed());
    }

    [Fact]
    public async Task The_device_list_is_not_shared_with_other_origins()
    {
        var response = await Send(HttpMethod.Get, "/devices/list");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Starting_pairing_needs_the_guard_header()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await Send(HttpMethod.Post, "/devices/pairing")).StatusCode);
        Assert.Null(_store.ActiveCode);
    }

    [Fact]
    public async Task A_device_pairs_with_the_code_shown_on_the_pc()
    {
        var started = await Body(await Send(HttpMethod.Post, "/devices/pairing", Guarded()));
        var code = started.GetProperty("code").GetString()!;
        var listed = await Body(await Send(HttpMethod.Get, "/devices/list"));
        Assert.Equal(code, listed.GetProperty("pairing").GetProperty("code").GetString());

        _remote = LanClient;
        var claim = await Send(HttpMethod.Post, "/pair/claim", r => r.Content = JsonContent.Create(new { code, name = "Tablet" }));
        Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
        var setCookie = claim.Headers.GetValues("Set-Cookie").Single();
        Assert.StartsWith(AccessControl.CookieName + "=", setCookie, StringComparison.Ordinal);
        Assert.Contains("httponly", setCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=lax", setCookie, StringComparison.OrdinalIgnoreCase);
        var token = (await Body(claim)).GetProperty("token").GetString()!;

        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Get, "/status", Cookie(token))).StatusCode);

        _remote = IPAddress.Loopback;
        var devices = (await Body(await Send(HttpMethod.Get, "/devices/list"))).GetProperty("devices");
        var device = devices.EnumerateArray().Single();
        Assert.Equal("Tablet", device.GetProperty("name").GetString());
        Assert.False(device.TryGetProperty("tokenHash", out _));

        var id = device.GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await Send(HttpMethod.Delete, $"/devices/{id}", Guarded())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Send(HttpMethod.Delete, $"/devices/{id}", Guarded())).StatusCode);
    }

    [Fact]
    public async Task A_wrong_code_gets_401_and_no_cookie()
    {
        _store.StartPairing();
        _remote = LanClient;
        var claim = await Send(HttpMethod.Post, "/pair/claim", r => r.Content = JsonContent.Create(new { code = "abc" }));
        Assert.Equal(HttpStatusCode.Unauthorized, claim.StatusCode);
        Assert.False(claim.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task Claims_must_be_json()
    {
        var code = _store.StartPairing().Code;
        _remote = LanClient;
        var claim = await Send(HttpMethod.Post, "/pair/claim", r => r.Content = new FormUrlEncodedContent([new("code", code)]));
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, claim.StatusCode);
        Assert.NotNull(_store.ActiveCode);
    }
}
