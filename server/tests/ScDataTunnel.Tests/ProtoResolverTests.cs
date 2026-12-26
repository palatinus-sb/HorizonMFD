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
        public readonly ProtoCache Cache = new(Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N")));
        public readonly ActiveProtoSource Active = new(Frames.Protos);
        public readonly GameMonitor Monitor;
        public readonly TelemetryStore Store = new(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 100);
        public int Extractions;
        public int ReflectionCalls;
        public Func<FileDescriptorSet> Extract = BundledProtoSource.DescriptorSet;
        public Func<FileDescriptorSet> Reflect = () => throw new Grpc.Core.RpcException(new Grpc.Core.Status(Grpc.Core.StatusCode.Unimplemented, "no reflection"));
        public readonly ProtoResolver Resolver;

        /// <param name="exePath">A real file to use as the exe (the default path doesn't exist, so no exe checks apply).</param>
        /// <param name="mode">Settings → Telemetry source for every channel.</param>
        public Harness(string? exePath = null, TimeSpan? settleTime = null, ProtoSourceMode mode = ProtoSourceMode.Auto)
        {
            if (exePath is not null) Locator.Installs = [FakeLocator.Install("LIVE", "b1", exePath: exePath)];
            Monitor = new GameMonitor(Locator, "auto");
            Monitor.Refresh(rescanInstalls: true);
            Active.Changed += (s, b) => Store.ResetSections(s.SectionNames, s.Name, b);
            Resolver = new ProtoResolver(Active, Frames.Protos, Cache, Monitor, Store, new TelemetryTarget("auto", Monitor),
                extract: (_, _) => { Extractions++; return Extract(); },
                reflect: (_, _) => { ReflectionCalls++; return Task.FromResult(Reflect()); },
                settleTime: settleTime,
                modeFor: _ => mode);
        }
    }

    /// <summary>A stand-in exe last written <paramref name="age"/> ago.</summary>
    private static string TempExe(TimeSpan age)
    {
        var dir = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, "StarCitizen.exe");
        File.WriteAllBytes(path, [1, 2, 3]);
        File.SetLastWriteTimeUtc(path, DateTime.UtcNow - age);
        return path;
    }

    [Fact]
    public async Task A_failed_extraction_is_retried_once_the_exe_changes()
    {
        var ct = TestContext.Current.CancellationToken;
        var exe = TempExe(TimeSpan.FromHours(1));
        var fail = true;
        var h = new Harness(exe);
        h.Extract = () => fail ? throw new IOException("file in use") : BundledProtoSource.DescriptorSet();

        await h.Resolver.ResolveAsync(ct);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);
        Assert.Equal("bundled", h.Active.Current.Name);

        fail = false;
        File.SetLastWriteTimeUtc(exe, DateTime.UtcNow.AddMinutes(-30)); // patched
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(2, h.Extractions);
        Assert.Equal("extracted", h.Active.Current.Name);
    }

    [Fact]
    public async Task Reextract_scans_the_exe_again_even_when_cached_or_failed()
    {
        var ct = TestContext.Current.CancellationToken;
        var exe = TempExe(TimeSpan.FromHours(1));
        var h = new Harness(exe);
        h.Extract = () => throw new IOException("file in use");
        await h.Resolver.ResolveAsync(ct);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);

        h.Extract = BundledProtoSource.DescriptorSet;
        await h.Resolver.ReextractAsync(ct);
        Assert.Equal(2, h.Extractions);
        Assert.Equal("extracted", h.Active.Current.Name);
        Assert.False(h.Resolver.Status.Extracting);
        Assert.Null(h.Resolver.Status.LastError);
        Assert.NotNull(h.Resolver.Status.LastExtractedAt);
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out _));

        // Cached now, but asked for: scanned again.
        await h.Resolver.ReextractAsync(ct);
        Assert.Equal(3, h.Extractions);
    }

    [Fact]
    public async Task Reextract_reports_why_it_could_not_run()
    {
        var ct = TestContext.Current.CancellationToken;
        var exe = TempExe(TimeSpan.FromHours(1));
        var h = new Harness(exe);
        h.Extract = () => throw new InvalidDataException("no descriptors");
        h.Resolver.RequestReextract();
        Assert.True(h.Resolver.Status.Extracting);
        await h.Resolver.ReextractAsync(ct);
        Assert.False(h.Resolver.Status.Extracting);
        Assert.Contains("no descriptors", h.Resolver.Status.LastError);
        Assert.Equal("bundled", h.Active.Current.Name);

        h.Locator.Installs = [];
        h.Monitor.Refresh(rescanInstalls: true);
        await h.Resolver.ReextractAsync(ct);
        Assert.Contains("No Star Citizen install", h.Resolver.Status.LastError);
    }

    [Fact]
    public async Task A_recently_written_exe_is_not_scanned_until_the_game_runs_from_it()
    {
        var ct = TestContext.Current.CancellationToken;
        var exe = TempExe(TimeSpan.Zero);
        var h = new Harness(exe, settleTime: TimeSpan.FromMinutes(5));

        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(0, h.Extractions);
        Assert.Equal("bundled", h.Active.Current.Name);

        h.Locator.Running = [new RunningGame(1234, exe, "LIVE")];
        h.Monitor.Refresh(rescanInstalls: false);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);
        Assert.Equal("extracted", h.Active.Current.Name);
    }

    [Fact]
    public async Task A_cache_entry_taken_from_a_different_exe_is_extracted_again()
    {
        var ct = TestContext.Current.CancellationToken;
        var exe = TempExe(TimeSpan.FromHours(1));
        var h = new Harness(exe);
        h.Cache.Save(BundledProtoSource.DescriptorSet(), new ProtoCacheMeta
        {
            Channel = "LIVE", BuildKey = "b1", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow,
            ExeSize = 999, ExeModified = DateTimeOffset.UtcNow.AddDays(-3),
        });

        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);
        Assert.Equal("extracted", h.Active.Current.Name);

        // The rewritten entry matches this exe, so a new run uses it.
        var next = new Harness(exe);
        next.Cache.Save(h.Cache.TryLoad("LIVE", "b1", out var meta)!, meta!);
        await next.Resolver.ResolveAsync(ct);
        Assert.Equal("cache", next.Active.Current.Name);
        Assert.Equal(0, next.Extractions);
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

        await h.Resolver.ResolveAsync(ct); // same build and exe: not retried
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
        Assert.Null(h.Cache.TryLoad("LIVE", "b1", out _)); // the build it was updated from is dropped
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b2", out _));
    }

    [Fact]
    public async Task A_removed_channel_is_dropped_from_the_cache()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        h.Cache.Save(BundledProtoSource.DescriptorSet(), new ProtoCacheMeta { Channel = "PTU", BuildKey = "p1", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow });
        await h.Resolver.ResolveAsync(ct);
        Assert.Null(h.Cache.TryLoad("PTU", "p1", out _));
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out _));
    }

    [Fact]
    public async Task The_cache_is_kept_when_no_install_is_found()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        h.Cache.Save(BundledProtoSource.DescriptorSet(), new ProtoCacheMeta { Channel = "LIVE", BuildKey = "b1", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow });
        h.Locator.Installs = [];
        h.Monitor.Refresh(rescanInstalls: true);
        await h.Resolver.ResolveAsync(ct);
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out _));
    }

    [Fact]
    public async Task A_patch_while_running_keeps_the_protos_of_the_running_session()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        var start = DateTimeOffset.UtcNow.AddMinutes(-10);
        h.Locator.Running = [new RunningGame(9, null, "LIVE", start)];
        h.Locator.Logs["LIVE"] = FakeLocator.Log("13220821", start);
        h.Monitor.Refresh(rescanInstalls: false);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions); // b1 extracted and cached with changelist 13220821

        // The launcher patches LIVE to b2 while b1 is still running.
        h.Locator.Installs = [FakeLocator.Install("LIVE", "b2", changelist: "13230000")];
        h.Monitor.Refresh(rescanInstalls: true);
        Assert.True(h.Monitor.Current.PatchedSinceLaunch);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);
        Assert.Equal("cache", h.Active.Current.Name);
        Assert.Equal(new ProtoBuild("LIVE", "b1", "sc-alpha-4.10.0", "13220821"), h.Active.Build);
        Assert.NotNull(h.Cache.TryLoad("LIVE", "b1", out _));

        // Once the game exits, the installed build is used and the session's is dropped.
        h.Locator.Running = [];
        h.Monitor.Refresh(rescanInstalls: false);
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(2, h.Extractions);
        Assert.Equal("b2", h.Active.Build?.BuildKey);
        Assert.Null(h.Cache.TryLoad("LIVE", "b1", out _));
    }

    [Fact]
    public async Task A_patch_while_running_without_cached_session_protos_uses_the_installed_build()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness();
        var start = DateTimeOffset.UtcNow.AddMinutes(-10);
        h.Locator.Installs = [FakeLocator.Install("LIVE", "b2", changelist: "13230000")];
        h.Locator.Running = [new RunningGame(9, null, "LIVE", start)];
        h.Locator.Logs["LIVE"] = FakeLocator.Log("13220821", start);
        h.Monitor.Refresh(rescanInstalls: true);

        await h.Resolver.ResolveAsync(ct);
        Assert.Equal(1, h.Extractions);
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

    [Fact]
    public async Task Bundled_mode_never_reflects_or_extracts()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness(mode: ProtoSourceMode.Bundled) { Reflect = BundledProtoSource.DescriptorSet };
        await h.Resolver.ResolveAsync(ct);
        await h.Resolver.TryReflectionAsync(ct);

        Assert.Equal("bundled", h.Active.Current.Name);
        Assert.Equal(0, h.Extractions);
        Assert.Equal(0, h.ReflectionCalls);
        Assert.False(h.Resolver.ReflectionAttempted); // still available for a channel that allows it

        await h.Resolver.ReextractAsync(ct);
        Assert.Equal(0, h.Extractions);
        Assert.Contains("bundled protos", h.Resolver.Status.LastError);
    }

    [Fact]
    public async Task Exe_mode_ignores_reflection()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness(mode: ProtoSourceMode.Exe) { Reflect = BundledProtoSource.DescriptorSet };
        await h.Resolver.TryReflectionAsync(ct);
        Assert.Equal(0, h.ReflectionCalls);

        await h.Resolver.ResolveAsync(ct);
        Assert.Equal("extracted", h.Active.Current.Name);
        Assert.Equal(1, h.Extractions);
    }

    [Fact]
    public async Task Reflection_mode_does_not_extract_and_stays_bundled_without_reflection()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness(mode: ProtoSourceMode.Reflection);
        h.Cache.Save(BundledProtoSource.DescriptorSet(), new ProtoCacheMeta { Channel = "LIVE", BuildKey = "b1", Origin = "extracted", SavedAt = DateTimeOffset.UtcNow });

        await h.Resolver.ResolveAsync(ct);
        await h.Resolver.TryReflectionAsync(ct); // fails
        Assert.Equal("bundled", h.Active.Current.Name);
        Assert.Equal(0, h.Extractions);
        Assert.Equal(1, h.ReflectionCalls);

        await h.Resolver.ReextractAsync(ct);
        Assert.Equal(0, h.Extractions);
        Assert.Contains("running game", h.Resolver.Status.LastError);
    }

    [Fact]
    public async Task Reflection_mode_uses_the_running_game_when_it_answers()
    {
        var ct = TestContext.Current.CancellationToken;
        var h = new Harness(mode: ProtoSourceMode.Reflection) { Reflect = BundledProtoSource.DescriptorSet };
        await h.Resolver.ResolveAsync(ct);
        Assert.Equal("bundled", h.Active.Current.Name);

        await h.Resolver.TryReflectionAsync(ct);
        Assert.Equal("reflection", h.Active.Current.Name);

        await h.Resolver.ResolveAsync(ct);
        Assert.Equal("reflection", h.Active.Current.Name);
        Assert.Equal(0, h.Extractions);
    }

    [Fact]
    public async Task Reextract_that_is_cut_short_does_not_stay_running()
    {
        var h = new Harness(TempExe(TimeSpan.FromHours(1)));
        h.Extract = () => throw new OperationCanceledException();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => h.Resolver.ReextractAsync(TestContext.Current.CancellationToken));
        Assert.False(h.Resolver.Status.Extracting);
        Assert.NotNull(h.Resolver.Status.LastError);
    }
}
