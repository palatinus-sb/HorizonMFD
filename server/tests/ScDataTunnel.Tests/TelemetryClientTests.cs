using System.Net;
using Grpc.Core;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Sc.Game.Telemetry.V1;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Tests;

/// <summary>Runs the real client against a fake game server hosted in-process.</summary>
public sealed class TelemetryClientTests
{
    /// <summary>Sends two frames per call, then ends the stream so the client has to reconnect.</summary>
    private sealed class FakeGame : GameTelemetryService.GameTelemetryServiceBase
    {
        public int Calls;

        public override async Task TelemetryStream(
            TelemetryStreamRequest request, IServerStreamWriter<TelemetryStreamResponse> responseStream, ServerCallContext context)
        {
            var call = Interlocked.Increment(ref Calls);
            await responseStream.WriteAsync(Frames.Actor(seat: $"call {call}"));
            await responseStream.WriteAsync(Frames.Turret(true));
        }
    }

    [Fact]
    public async Task Streams_frames_into_the_store_and_reconnects()
    {
        var ct = TestContext.Current.CancellationToken;
        var fake = new FakeGame();
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0, l => l.Protocols = HttpProtocols.Http2));
        builder.Services.AddGrpc();
        builder.Services.AddSingleton(fake);
        await using var server = builder.Build();
        server.MapGrpcService<FakeGame>();
        await server.StartAsync(ct);
        var address = new Uri(server.Urls.Single()).Authority;

        var store = new TelemetryStore(Frames.Protos.SectionNames, address, "bundled", 100);
        var disconnects = new List<string?>();
        store.ConnectionChanged += s => { if (!s.Connected) lock (disconnects) disconnects.Add(s.LastError); };

        using var client = new TelemetryClient(
            address, Frames.Protos, store, NullLogger<TelemetryClient>.Instance,
            initialBackoff: TimeSpan.FromMilliseconds(20), maxBackoff: TimeSpan.FromMilliseconds(50));
        await client.StartAsync(ct);

        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (Volatile.Read(ref fake.Calls) < 3 && DateTime.UtcNow < deadline) await Task.Delay(20, ct);
        await client.StopAsync(ct);

        Assert.True(fake.Calls >= 3, $"expected reconnects, got {fake.Calls} calls");
        Assert.True(store.Status.FramesReceived >= 4);
        Assert.NotNull(store.GetSection("actor")!.Data);
        Assert.NotNull(store.GetSection("turret")!.Data);
        lock (disconnects) Assert.Contains("server ended stream", disconnects);
        Assert.False(store.Status.Connected);
    }

    [Fact]
    public async Task Reports_an_unreachable_game()
    {
        var ct = TestContext.Current.CancellationToken;
        // A port nothing listens on: bind, read the port, release it.
        using var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        var port = ((IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();

        var store = new TelemetryStore(Frames.Protos.SectionNames, $"127.0.0.1:{port}", "bundled", 100);
        var failed = new TaskCompletionSource<string?>();
        store.ConnectionChanged += s => failed.TrySetResult(s.LastError);

        using var client = new TelemetryClient($"127.0.0.1:{port}", Frames.Protos, store, NullLogger<TelemetryClient>.Instance);
        await client.StartAsync(ct);
        var error = await failed.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        await client.StopAsync(ct);

        Assert.StartsWith("Unavailable", error);
    }

    [Theory]
    [InlineData("127.0.0.1:2942", "http://127.0.0.1:2942/")]
    [InlineData("http://localhost:50051", "http://localhost:50051/")]
    public void Addresses_accept_host_port_or_url(string address, string expected) =>
        Assert.Equal(expected, TelemetryClient.ToUri(address).ToString());
}
