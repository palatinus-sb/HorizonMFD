using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Pairing;
using ScDataTunnel.Core.Settings;
using ScDataTunnel.Core.Setup;

namespace ScDataTunnel.Tests;

public sealed class SetupEndpointTests : IAsyncLifetime
{
    private readonly FakeSetupEnvironment _env = new();
    private readonly DeviceStore _devices = new(TempDir.Create());
    private WebApplication _app = null!;
    private HttpClient _http = null!;
    private IPAddress? _remote = IPAddress.Loopback;

    public async ValueTask InitializeAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddScDataTunnelCore(new AppSettings { WebDir = TempDir.Create() }, startBackgroundServices: false);
        builder.Services.AddSingleton<ISetupEnvironment>(_env);
        builder.Services.AddSingleton(_devices);
        _app = builder.Build();
        // TestServer leaves the remote address empty; set it like Kestrel would.
        _app.Use((ctx, next) =>
        {
            ctx.Connection.RemoteIpAddress = _remote;
            return next(ctx);
        });
        _app.MapScDataTunnel();
        await _app.StartAsync();
        _http = _app.GetTestClient();
    }

    public async ValueTask DisposeAsync()
    {
        _http.Dispose();
        await _app.DisposeAsync();
    }

    private Task<HttpResponseMessage> Post(string url, Action<HttpRequestMessage>? configure = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        configure?.Invoke(request);
        return _http.SendAsync(request, TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task Checks_are_listed_in_camel_case()
    {
        var response = await _http.GetAsync("/setup/checks", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)).RootElement;
        var checks = body.GetProperty("checks").EnumerateArray().ToArray();
        Assert.Equal(9, checks.Length);
        Assert.Equal("envVar", checks[1].GetProperty("id").GetString());
        Assert.Equal("failed", checks[1].GetProperty("status").GetString());
        Assert.Equal("envVar", checks[1].GetProperty("fix").GetProperty("id").GetString());
        Assert.True(body.GetProperty("supported").GetBoolean());
        Assert.False(body.TryGetProperty("problem", out _));
    }

    [Fact]
    public async Task Fix_applies_with_the_header_from_this_pc()
    {
        var response = await Post("/setup/fixes/envVar");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("true", _env.Vars[SetupChecker.EnvVar]);
        Assert.False(response.Headers.Contains("Access-Control-Allow-Origin"));
        var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)).RootElement;
        Assert.True(body.GetProperty("ok").GetBoolean());
        Assert.Equal("ok", body.GetProperty("report").GetProperty("checks")[1].GetProperty("status").GetString());
    }

    [Fact]
    public async Task Same_origin_requests_are_allowed()
    {
        var response = await Post("/setup/fixes/envVar", r => r.Headers.Add("Origin", "http://localhost"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Fix_without_the_header_is_forbidden()
    {
        var response = await _http.PostAsync("/setup/fixes/envVar", null, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(_env.Vars);
    }

    [Fact]
    public async Task Cross_origin_fix_is_forbidden()
    {
        var response = await Post("/setup/fixes/envVar", r => r.Headers.Add("Origin", "https://evil.example"));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(_env.Vars);
    }

    [Fact]
    public async Task Non_loopback_host_is_forbidden()
    {
        var response = await Post("/setup/fixes/envVar", r => r.Headers.Host = "rebind.evil.example");
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(_env.Vars);
    }

    [Fact]
    public async Task Fix_from_another_device_is_forbidden()
    {
        _remote = IPAddress.Parse("192.168.1.20");
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post("/setup/fixes/envVar")).StatusCode);

        // Paired devices may read the checks, but not apply fixes.
        var token = _devices.Claim(_devices.StartPairing().Code, "Phone").Token!;
        var response = await Post("/setup/fixes/envVar", r => r.Headers.Authorization = new("Bearer", token));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Empty(_env.Vars);
    }

    [Fact]
    public async Task Unknown_fix_is_404_and_other_posts_stay_405()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await Post("/setup/fixes/nope")).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await Post("/setup/checks")).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await Post("/status")).StatusCode);
    }
}
