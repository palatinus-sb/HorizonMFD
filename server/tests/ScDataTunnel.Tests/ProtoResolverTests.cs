using Google.Protobuf.Reflection;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Protos;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Tests;

public class ProtoResolverTests
{
    private sealed class Harness
    {
        public readonly FakeLocator Locator = new() { Installs = [FakeLocator.Install("LIVE", "b1")] };
        public readonly ProtoCache Cache = new(Path.Combine(Path.GetTempPath(), "sc-data-tunnel-tests", Guid.NewGuid().ToString("N")));
        public readonly ActiveProtoSource Active = new(Frames.Protos);
        public readonly GameMonitor Monitor;
        public readonly TelemetryStore Store = new(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 100);
        public int Extractions;
        public int ReflectionCalls;
        public Func<FileDescriptorSet> Extract = BundledProtoSource.DescriptorSet;
        public Func<FileDescriptorSet> Reflect = () => throw new Grpc.Core.RpcException(new Grpc.Core.Status(Grpc.Core.StatusCode.Unimplemented, "no reflection"));
        public readonly ProtoResolver Resolver;

        public Harness()
        {
            Monitor = new GameMonitor(Locator, "auto");
            Monitor.Refresh(rescanInstalls: true);
            Active.Changed += (s, b) => Store.ResetSections(s.SectionNames, s.Name, b);
            Resolver = new ProtoResolver(Active, Frames.Protos, Cache, Monitor, Store, new TelemetryTarget("auto", Monitor),
                extract: (_, _) => { Extractions++; return Extract(); },
                reflect: (_, _) => { ReflectionCalls++; return Task.FromResult(Reflect()); });
        }
    }

    [Fact]
    public async Task Extracts_on_a_cache_miss_then_uses_the_cache()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        await h.Resolver.ResolveAsync(ct);

        Assert.Equal("extracted", h.Active.Current.Name);
        Assert.Equal(new ProtoBuild("LIVE", "b1", "sc-alpha-4.10.0", "13220821"), h.Active.Build);
        Assert.Equal("extracted", h.Store.Status.ProtoSource);
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out _));

        // A new run (fresh resolver state) finds the cache and doesn't scan again.
        var next = new Harness();
        next.Cache.Save(h.Cache.TryLoad("LIVE", "b1", out _)!, new ProtoCacheMeta { Channel = "LIVE", BuildKey = "b1", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow });
        await next.Resolver.ResolveAsync(ct);
        Assert.Equal("cache", next.Active.Current.Name);
        Assert.Equal(0, next.Extractions);
    }

    [Fact]
    public async Task Falls_back_to_bundled_when_extraction_fails()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness { Extract = () => throw new InvalidDataException("no embedded descriptor") };
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal("bundled", h.Active.Current.Name);
        Assert.Equal(1, h.Extractions);

        await h.Resolver.ResolveAsync(ct); // same build: not retried
        Assert.Equal(1, h.Extractions);
    }

    [Fact]
    public async Task A_new_build_is_resolved_again()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        await h.Resolver.ResolveAsync(ct);
        h.Locator.Installs = [FakeLocator.Install("LIVE", "b2")];
        h.Monitor.Refresh(rescanInstalls: true);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(2, h.Extractions);
        Assert.Equal("b2", h.Active.Build?.BuildKey);
    }

    [Fact]
    public async Task No_install_means_bundled()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        h.Locator.Installs = [];
        h.Monitor.Refresh(rescanInstalls: true);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal("bundled", h.Active.Current.Name);
        Assert.Equal(0, h.Extractions);
    }

    [Fact]
    public async Task Reflection_is_tried_once_per_run()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        await h.Resolver.ResolveAsync(ct);
        await h.Resolver.TryReflectionAsync(ct);
        await h.Resolver.TryReflectionAsync(ct);
        Assert.Equal(1, h.ReflectionCalls);
        Assert.True(h.Resolver.ReflectionAttempted);
        Assert.Equal("extracted", h.Active.Current.Name);
    }

    [Fact]
    public async Task Successful_reflection_wins_and_writes_the_cache()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness { Reflect = BundledProtoSource.DescriptorSet };
        await h.Resolver.TryReflectionAsync(ct);

        Assert.Equal("reflection", h.Active.Current.Name);
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out var meta));
        Assert.Equal("reflection", meta!.Origin);

        await h.Resolver.ResolveAsync(ct); // same build: reflection is kept
        Assert.Equal("reflection", h.Active.Current.Name);
        Assert.Equal(0, h.Extractions);
    }
}
