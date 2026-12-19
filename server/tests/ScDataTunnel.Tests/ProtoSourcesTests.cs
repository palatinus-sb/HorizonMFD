using System.Text;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using Grpc.Net.Client;
using Sc.Game.Telemetry.V1;
using ScDataTunnel.Core.Protos;

namespace ScDataTunnel.Tests;

public class ExtractorTests
{
    private static readonly byte[] Api = ApiReflection.Descriptor.SerializedData.ToByteArray();
    private static readonly byte[] Types = TypesReflection.Descriptor.SerializedData.ToByteArray();

    /// <summary>A fake exe: noise, decoy strings, both descriptors back to back, more noise.</summary>
    private static byte[] FakeExe(bool includeTypes = true)
    {
        var random = new Random(42);
        byte[] Noise(int n) { var b = new byte[n]; random.NextBytes(b); return b; }
        var decoy = Encoding.ASCII.GetBytes("\0\0\0sc/game/telemetry/v1/api.proto\0sc/game/telemetry/v1/types.proto\0");
        // A truncated copy: header and a few bytes, then garbage.
        var truncated = Api.Take(40).Concat(new byte[] { 0x00, 0xFF }).ToArray();
        var parts = new List<byte[]> { Noise(100_000), decoy, truncated, Noise(5_000) };
        if (includeTypes) parts.Add(Types);
        parts.Add(Api);
        parts.Add(Noise(50_000));
        return parts.SelectMany(p => p).ToArray();
    }

    [Fact]
    public void Finds_both_descriptors_among_decoys()
    {
        var set = ExeDescriptorExtractor.Extract(FakeExe(), ct: TestContext.Current.CancellationToken);
        Assert.Equal(["sc/game/telemetry/v1/types.proto", "sc/game/telemetry/v1/api.proto"], set.File.Select(f => f.Name).Order().Reverse());
        Assert.Equal(Api, set.File.Single(f => f.Name.EndsWith("api.proto", StringComparison.Ordinal)).ToByteArray());
        Assert.Equal(Types, set.File.Single(f => f.Name.EndsWith("types.proto", StringComparison.Ordinal)).ToByteArray());
        Assert.True(DescriptorProtoSource.TryCreate("extracted", set, out _, out var error), error);
    }

    [Fact]
    public void Works_on_a_file_through_the_memory_map()
    {
        var path = Path.Combine(Path.GetTempPath(), $"sc-dt-{Guid.NewGuid():N}.exe");
        File.WriteAllBytes(path, FakeExe());
        try
        {
            var set = ExeDescriptorExtractor.Extract(path, ct: TestContext.Current.CancellationToken);
            Assert.Equal(2, set.File.Count);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void Fails_with_the_missing_file()
    {
        var ex = Assert.Throws<InvalidDataException>(() => ExeDescriptorExtractor.Extract(FakeExe(includeTypes: false), ct: TestContext.Current.CancellationToken));
        Assert.Contains("types.proto", ex.Message);
        Assert.Throws<InvalidDataException>(() => ExeDescriptorExtractor.Extract(new byte[1000], ct: TestContext.Current.CancellationToken));
    }

    /// <summary>Set SC_EXE to a StarCitizen.exe to run extraction on the real game.</summary>
    [Fact]
    public void Real_exe_when_available()
    {
        var exe = Environment.GetEnvironmentVariable("SC_EXE");
        if (string.IsNullOrEmpty(exe) || !File.Exists(exe)) Assert.Skip("SC_EXE not set");

        var set = ExeDescriptorExtractor.Extract(exe, ct: TestContext.Current.CancellationToken);
        Assert.True(DescriptorProtoSource.TryCreate("extracted", set, out var source, out var error), error);
        Assert.Contains("vehicle", source!.SectionNames);
        TestContext.Current.SendDiagnosticMessage($"sections: {string.Join(", ", source.SectionNames)}");
    }
}

public class ProtoCacheTests
{
    private static string TempDir() => Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));

    private static ProtoCacheMeta Meta(string build, string channel = "LIVE", string? changelist = null) => new()
    {
        Channel = channel, BuildKey = build, Branch = "sc-alpha-4.10.0", Changelist = changelist, Origin = "extracted", SavedAt = DateTimeOffset.UtcNow,
    };

    private static string[] Cached(string root) =>
        Directory.GetDirectories(root).SelectMany(c => Directory.GetDirectories(c).Select(b => $"{Path.GetFileName(c)}/{Path.GetFileName(b)}")).Order().ToArray();

    [Fact]
    public void Round_trips_and_detects_replacement()
    {
        var cache = new ProtoCache(TempDir());
        var set = BundledProtoSource.DescriptorSet();
        Assert.False(cache.Save(set, Meta("b1")));

        var loaded = cache.TryLoad("LIVE", "b1", out var meta);
        Assert.Equal(set, loaded);
        Assert.Equal("sc-alpha-4.10.0", meta!.Branch);
        Assert.Null(cache.TryLoad("PTU", "b1", out _));

        Assert.False(cache.Save(set, Meta("b1")));
        var smaller = new FileDescriptorSet();
        smaller.File.Add(set.File[0]);
        Assert.True(cache.Save(smaller, Meta("b1")));
    }

    [Fact]
    public void Retain_keeps_only_installed_builds()
    {
        var root = TempDir();
        var cache = new ProtoCache(root);
        foreach (var build in new[] { "b1", "b2", "b3" }) cache.Save(BundledProtoSource.DescriptorSet(), Meta(build));
        cache.Save(BundledProtoSource.DescriptorSet(), Meta("p1", "PTU"));

        var removed = cache.Retain(new Dictionary<string, string> { ["LIVE"] = "b3" }, null);

        Assert.Equal(["LIVE/b3"], Cached(root));
        Assert.Equal(["LIVE/b1", "LIVE/b2", "PTU"], removed.Order());
    }

    [Fact]
    public void Retain_keeps_the_running_session_build_of_its_channel()
    {
        var root = TempDir();
        var cache = new ProtoCache(root);
        cache.Save(BundledProtoSource.DescriptorSet(), Meta("b1", changelist: "100"));
        cache.Save(BundledProtoSource.DescriptorSet(), Meta("b2", changelist: "200"));
        cache.Save(BundledProtoSource.DescriptorSet(), Meta("p1", "PTU", changelist: "100"));
        cache.Save(BundledProtoSource.DescriptorSet(), Meta("p2", "PTU", changelist: "300"));

        cache.Retain(new Dictionary<string, string> { ["LIVE"] = "b2", ["PTU"] = "p2" }, ("LIVE", "100"));

        Assert.Equal(["LIVE/b1", "LIVE/b2", "PTU/p2"], Cached(root));
    }

    [Fact]
    public void Ignores_a_corrupt_file()
    {
        var cache = new ProtoCache(TempDir());
        var dir = cache.DirFor("LIVE", "bad");
        Directory.CreateDirectory(dir);
        File.WriteAllBytes(Path.Combine(dir, ProtoCache.DescriptorsFile), [0xFF, 0xFF, 0xFF]);
        Assert.Null(cache.TryLoad("LIVE", "bad", out _));
    }
}

public class ReflectionTests
{
    [Fact]
    public async Task Fetches_the_descriptors_from_a_reflection_server()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var server = await FakeGameServer.StartAsync(reflection: true);
        using var channel = GrpcChannel.ForAddress($"http://{server.Address}");

        var set = await ReflectionDescriptorFetcher.FetchAsync(channel, TimeSpan.FromSeconds(5), ct);

        Assert.Contains(set.File, f => f.Name == "sc/game/telemetry/v1/types.proto");
        Assert.True(DescriptorProtoSource.TryCreate("reflection", set, out _, out var error), error);
    }

    [Fact]
    public async Task Fails_when_the_server_has_no_reflection()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var server = await FakeGameServer.StartAsync();
        using var channel = GrpcChannel.ForAddress($"http://{server.Address}");

        var ex = await Assert.ThrowsAsync<Grpc.Core.RpcException>(() => ReflectionDescriptorFetcher.FetchAsync(channel, TimeSpan.FromSeconds(5), ct));
        Assert.Equal(Grpc.Core.StatusCode.Unimplemented, ex.StatusCode);
    }
}
