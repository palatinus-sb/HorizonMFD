using System.Net;
using Grpc.Core;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Sc.Game.Telemetry.V1;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Tests;

/// <summary>A fake game server hosted in-process on a random port.</summary>
internal sealed class FakeGameServer : IAsyncDisposable
{
    /// <summary>Sends two frames per call, then ends the stream so the client has to reconnect (unless <see cref="Hold"/>).</summary>
    public sealed class Service(FakeGameServer owner) : GameTelemetryService.GameTelemetryServiceBase
    {
        public override async Task TelemetryStream(
            TelemetryStreamRequest request, IServerStreamWriter<TelemetryStreamResponse> responseStream, ServerCallContext context)
        {
            if (owner.Passphrase is { } passphrase && context.RequestHeaders.GetValue("authorization") != $"Bearer {passphrase}")
            {
                throw new RpcException(new Status(StatusCode.Unauthenticated, "Missing or wrong telemetry passphrase."));
            }
            var call = Interlocked.Increment(ref owner.Calls);
            await responseStream.WriteAsync(Frames.Actor(seat: $"{owner.Name} call {call}"));
            await responseStream.WriteAsync(Frames.Turret(true));
            if (owner.Hold)
            {
                try { await Task.Delay(Timeout.Infinite, context.CancellationToken); } catch (OperationCanceledException) { }
            }
        }

        public override async Task<TriggerGameActionResponse> TriggerGameAction(TriggerGameActionRequest request, ServerCallContext context)
        {
            CheckActions(context);
            lock (owner.Triggered) owner.Triggered.Add(request);
            if (owner.TriggerDelay > TimeSpan.Zero) await Task.Delay(owner.TriggerDelay, context.CancellationToken);
            return new TriggerGameActionResponse { Status = owner.TriggerStatus, Message = "from the game" };
        }

        public override Task<ListTriggerableActionsResponse> ListTriggerableActions(ListTriggerableActionsRequest request, ServerCallContext context)
        {
            CheckActions(context);
            return Task.FromResult(new ListTriggerableActionsResponse
            {
                Actions = { new TriggerableAction { ActionName = "v_invoke_ping", Category = "spaceship_radar", Holdable = true } },
            });
        }

        private void CheckActions(ServerCallContext context)
        {
            if (!owner.HasActions) throw new RpcException(new Status(StatusCode.Unimplemented, ""));
            if (owner.Passphrase is { } passphrase && context.RequestHeaders.GetValue("authorization") != $"Bearer {passphrase}")
            {
                throw new RpcException(new Status(StatusCode.Unauthenticated, "Missing or wrong telemetry passphrase."));
            }
        }
    }

    public int Calls;

    public List<TriggerGameActionRequest> Triggered { get; } = [];
    public TriggerGameActionStatus TriggerStatus { get; set; } = TriggerGameActionStatus.Ok;
    public TimeSpan TriggerDelay { get; set; }
    /// <summary>False for a build from before the game could trigger actions.</summary>
    public bool HasActions { get; set; } = true;

    private WebApplication _app = null!;

    public required string Name { get; init; }
    public bool Hold { get; init; }
    public bool Reflection { get; init; }
    /// <summary>When set, calls must send it as <c>authorization: Bearer …</c>, as the game does.</summary>
    public string? Passphrase { get; init; }
    public string Address { get; private set; } = "";

    public static async Task<FakeGameServer> StartAsync(string name = "fake", bool hold = false, bool reflection = false, string? passphrase = null)
    {
        var server = new FakeGameServer { Name = name, Hold = hold, Reflection = reflection, Passphrase = passphrase };
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0, l => l.Protocols = HttpProtocols.Http2));
        builder.Services.AddGrpc();
        if (reflection) builder.Services.AddGrpcReflection();
        builder.Services.AddSingleton(server);
        server._app = builder.Build();
        server._app.MapGrpcService<Service>();
        if (reflection) server._app.MapGrpcReflectionService();
        await server._app.StartAsync();
        server.Address = new Uri(server._app.Urls.Single()).Authority;
        return server;
    }

    public ValueTask DisposeAsync() => _app.DisposeAsync();
}

public sealed class TelemetryClientTests
{
    private static async Task WaitUntil(Func<bool> condition, CancellationToken ct)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (!condition() && DateTime.UtcNow < deadline) await Task.Delay(20, ct);
        Assert.True(condition(), "timed out");
    }

    private static TelemetryClient NewClient(TelemetryTarget target, TelemetryStore store) => new(
        target, new ActiveProtoSource(Frames.Protos), store, NullLogger<TelemetryClient>.Instance,
        initialBackoff: TimeSpan.FromMilliseconds(20), maxBackoff: TimeSpan.FromMilliseconds(50));

    [Fact]
    public async Task Streams_frames_into_the_store_and_reconnects()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var server = await FakeGameServer.StartAsync();

        var store = new TelemetryStore(Frames.Protos.SectionNames, server.Address, "bundled", 100);
        var disconnects = new List<string?>();
        store.ConnectionChanged += s => { if (!s.Connected) lock (disconnects) disconnects.Add(s.LastError); };

        using var client = NewClient(new TelemetryTarget(server.Address), store);
        await client.StartAsync(ct);
        await WaitUntil(() => Volatile.Read(ref server.Calls) >= 3, ct);
        await client.StopAsync(ct);

        Assert.True(store.Status.FramesReceived >= 4);
        Assert.NotNull(store.GetSection("actor")!.Data);
        Assert.NotNull(store.GetSection("turret")!.Data);
        lock (disconnects) Assert.Contains("server ended stream", disconnects);
        Assert.False(store.Status.Connected);
    }

    [Fact]
    public async Task Reconnects_when_the_target_changes()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var first = await FakeGameServer.StartAsync("first", hold: true);
        await using var second = await FakeGameServer.StartAsync("second", hold: true);

        var target = new TelemetryTarget("auto");
        target.Set(first.Address);
        var store = new TelemetryStore(Frames.Protos.SectionNames, first.Address, "bundled", 100);
        using var client = NewClient(target, store);
        await client.StartAsync(ct);

        string? Seat() => store.GetSection("actor")?.Data?.GetProperty("state").GetProperty("seat_name").GetString();
        await WaitUntil(() => Seat() == "first call 1", ct);

        target.Set(second.Address);
        await WaitUntil(() => Seat() == "second call 1", ct);
        await client.StopAsync(ct);

        Assert.Equal(1, first.Calls);
        Assert.Equal(second.Address, store.Status.GrpcAddress);
    }

    [Theory]
    [InlineData("127.0.0.1:2942", true)]
    [InlineData("localhost:2942", true)]
    [InlineData("http://127.0.0.1:2942", true)]
    [InlineData("192.168.1.20:2942", false)]
    [InlineData("127.0.0.1.evil.example:2942", false)]
    [InlineData("game-pc:2942", false)]
    public void The_passphrase_is_only_sent_to_this_pc(string address, bool sent)
    {
        var headers = new TelemetryTarget(address, passphrase: () => "secret").AuthHeaders();
        Assert.Equal(sent ? "Bearer secret" : null, headers?.GetValue("authorization"));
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

        using var client = NewClient(new TelemetryTarget($"127.0.0.1:{port}"), store);
        await client.StartAsync(ct);
        var error = await failed.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        await client.StopAsync(ct);

        Assert.StartsWith("Unavailable", error);
    }

    [Fact]
    public async Task Sends_the_passphrase_and_picks_up_a_new_one()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var server = await FakeGameServer.StartAsync(passphrase: "alpha-bravo-charlie");

        var store = new TelemetryStore(Frames.Protos.SectionNames, server.Address, "bundled", 100);
        var errors = new List<string?>();
        store.ConnectionChanged += s => { if (!s.Connected) lock (errors) errors.Add(s.LastError); };

        string? passphrase = null;
        using var client = NewClient(new TelemetryTarget(server.Address, passphrase: () => Volatile.Read(ref passphrase)), store);
        await client.StartAsync(ct);
        await WaitUntil(() => { lock (errors) return errors.Count > 0; }, ct);
        lock (errors) Assert.StartsWith("Unauthenticated", errors[0]);
        Assert.Equal(0, server.Calls);

        // The game made its passphrase: the next attempt reads it and gets in.
        Volatile.Write(ref passphrase, "alpha-bravo-charlie");
        await WaitUntil(() => store.Status.FramesReceived > 0, ct);
        await client.StopAsync(ct);
    }

    [Fact]
    public void A_fixed_target_ignores_updates()
    {
        var target = new TelemetryTarget("10.0.0.5:1234");
        target.Set("127.0.0.1:2942");
        Assert.Equal("10.0.0.5:1234", target.Address);
        Assert.False(target.IsAuto);
    }

    [Theory]
    [InlineData("127.0.0.1:2942", "http://127.0.0.1:2942/")]
    [InlineData("http://localhost:50051", "http://localhost:50051/")]
    public void Addresses_accept_host_port_or_url(string address, string expected) =>
        Assert.Equal(expected, TelemetryClient.ToUri(address).ToString());

    [Fact]
    public async Task An_address_it_cannot_use_is_reported_and_the_next_one_works()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var server = await FakeGameServer.StartAsync(hold: true);
        var target = new TelemetryTarget("auto");
        target.Set("::1:2942");
        var store = new TelemetryStore(Frames.Protos.SectionNames, "", "bundled", 100);
        var failed = new TaskCompletionSource<string?>();
        store.ConnectionChanged += s => { if (!s.Connected) failed.TrySetResult(s.LastError); };

        using var client = NewClient(target, store);
        await client.StartAsync(ct);
        Assert.NotEmpty((await failed.Task.WaitAsync(TimeSpan.FromSeconds(10), ct))!);
        target.Set(server.Address);
        await WaitUntil(() => store.Status.FramesReceived > 0, ct);
        await client.StopAsync(ct);
    }
}
