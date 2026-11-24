using System.Threading.Channels;
using Google.Protobuf.Reflection;
using Grpc.Net.Client;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Picks the proto source (docs/PLAN.md 2.1.1): reflection (tried once per app run, on the first
/// connection), then the cache for the active build, then extraction from the exe (in the
/// background, writing the cache), then the bundled protos.
/// </summary>
public sealed class ProtoResolver : BackgroundService
{
    /// <summary>Extracts descriptors from an exe; replaceable in tests.</summary>
    public delegate FileDescriptorSet Extractor(string exePath, CancellationToken ct);

    /// <summary>Fetches descriptors by reflection from a gRPC address; replaceable in tests.</summary>
    public delegate Task<FileDescriptorSet> ReflectionFetcher(string address, CancellationToken ct);

    private enum Trigger { Resolve, Reflect }

    private readonly ActiveProtoSource _active;
    private readonly BundledProtoSource _bundled;
    private readonly ProtoCache _cache;
    private readonly GameMonitor _game;
    private readonly TelemetryStore _store;
    private readonly TelemetryTarget _target;
    private readonly Extractor _extract;
    private readonly ReflectionFetcher _reflect;
    private readonly ILogger<ProtoResolver>? _logger;
    private readonly Channel<Trigger> _triggers = Channel.CreateUnbounded<Trigger>(new UnboundedChannelOptions { SingleReader = true });

    private int _reflectionAttempted;
    private (string Channel, string BuildKey)? _resolvedFor;

    public ProtoResolver(
        ActiveProtoSource active,
        BundledProtoSource bundled,
        ProtoCache cache,
        GameMonitor game,
        TelemetryStore store,
        TelemetryTarget target,
        ILogger<ProtoResolver>? logger = null,
        Extractor? extract = null,
        ReflectionFetcher? reflect = null)
    {
        _active = active;
        _bundled = bundled;
        _cache = cache;
        _game = game;
        _store = store;
        _target = target;
        _logger = logger;
        _extract = extract ?? ((path, ct) => ExeDescriptorExtractor.Extract(path, ct: ct));
        _reflect = reflect ?? FetchByReflection;
    }

    /// <summary>True once the one reflection attempt of this run has been made.</summary>
    public bool ReflectionAttempted => Volatile.Read(ref _reflectionAttempted) == 1;

    public override Task StartAsync(CancellationToken cancellationToken)
    {
        _active.Changed += OnActiveChanged;
        _game.Changed += _ => _triggers.Writer.TryWrite(Trigger.Resolve);
        _store.ConnectionChanged += status =>
        {
            if (status.Connected && !ReflectionAttempted) _triggers.Writer.TryWrite(Trigger.Reflect);
        };
        _triggers.Writer.TryWrite(Trigger.Resolve);
        return base.StartAsync(cancellationToken);
    }

    private void OnActiveChanged(IProtoSource source, ProtoBuild? build)
    {
        _store.ResetSections(source.SectionNames, source.Name, build);
        _logger?.LogInformation("[proto] using {Source} protos{Build}; sections: {Sections}",
            source.Name, build is null ? "" : $" for {build.Channel} {build.Branch ?? build.BuildKey}", string.Join(", ", source.SectionNames));
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var trigger in _triggers.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                if (trigger == Trigger.Reflect) await TryReflectionAsync(stoppingToken);
                else await ResolveAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger?.LogError(ex, "[proto] resolving failed");
            }
        }
    }

    /// <summary>Runs the chain for the active install. Public so tests can drive it.</summary>
    public async Task ResolveAsync(CancellationToken ct)
    {
        var install = _game.Current.Active;
        if (install is null)
        {
            _resolvedFor = null;
            if (_active.Current.Name != "reflection") _active.Set(_bundled, null);
            return;
        }

        var key = (install.Channel, install.BuildKey());
        if (_resolvedFor == key) return;
        var build = new ProtoBuild(install.Channel, key.Item2, install.Manifest?.Branch, install.Manifest?.Changelist);

        // Reflection descriptors describe the running game; keep them while that build is active.
        if (_active.Current.Name == "reflection" && _active.Build == build)
        {
            _resolvedFor = key;
            return;
        }

        var cached = _cache.TryLoad(install.Channel, key.Item2, out _);
        if (cached is not null && Create("cache", cached, out var fromCache))
        {
            _active.Set(fromCache!, build);
            _resolvedFor = key;
            return;
        }

        // Cache miss: keep decoding with what we have (bundled) while the exe is scanned.
        if (_active.Current.Name != "bundled") _active.Set(_bundled, null);
        _logger?.LogInformation("[proto] no cached protos for {Channel} {Build}; extracting from {Exe}…", install.Channel, key.Item2, install.ExePath);
        var started = DateTimeOffset.UtcNow;
        try
        {
            var set = await Task.Run(() => _extract(install.ExePath, ct), ct);
            if (Create("extracted", set, out var extracted))
            {
                _logger?.LogInformation("[proto] extracted {Files} descriptor files in {Ms} ms", set.File.Count, (int)(DateTimeOffset.UtcNow - started).TotalMilliseconds);
                Save(set, install, key.Item2, "extracted");
                // The game may have changed while scanning; only apply if this is still the active build.
                if (_game.Current.Active?.Channel == install.Channel && _game.Current.Active.BuildKey() == key.Item2)
                {
                    _active.Set(extracted!, build);
                }
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger?.LogWarning("[proto] extraction from {Exe} failed: {Reason}. Using the bundled protos.", install.ExePath, ex.Message);
        }
        _resolvedFor = key;
    }

    /// <summary>The single reflection attempt of this app run. Public so tests can drive it.</summary>
    public async Task TryReflectionAsync(CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _reflectionAttempted, 1) == 1) return;
        var address = _target.Address;
        FileDescriptorSet set;
        try
        {
            set = await _reflect(address, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger?.LogInformation("[proto] reflection not available at {Address} ({Reason}); not retrying until restart", address, Reason(ex));
            return;
        }

        if (!Create("reflection", set, out var source)) return;
        var install = _game.Current.Active;
        ProtoBuild? build = null;
        if (install is not null)
        {
            var key = install.BuildKey();
            build = new ProtoBuild(install.Channel, key, install.Manifest?.Branch, install.Manifest?.Changelist);
            if (Save(set, install, key, "reflection"))
            {
                _logger?.LogWarning("[proto] reflected descriptors differ from the cache for {Channel} {Build}; cache overwritten", install.Channel, key);
            }
            _resolvedFor = (install.Channel, key);
        }
        _active.Set(source!, build);
    }

    private bool Create(string name, FileDescriptorSet set, out DescriptorProtoSource? source)
    {
        if (DescriptorProtoSource.TryCreate(name, set, out source, out var error)) return true;
        _logger?.LogWarning("[proto] {Source} descriptors rejected: {Reason}", name, error);
        return false;
    }

    private bool Save(FileDescriptorSet set, GameInstall install, string buildKey, string origin)
    {
        try
        {
            var exe = new FileInfo(install.ExePath);
            return _cache.Save(set, new ProtoCacheMeta
            {
                Channel = install.Channel,
                BuildKey = buildKey,
                Branch = install.Manifest?.Branch,
                Version = install.Manifest?.Version,
                Changelist = install.Manifest?.Changelist,
                ExeSize = exe.Exists ? exe.Length : null,
                ExeModified = exe.Exists ? exe.LastWriteTimeUtc : null,
                Origin = origin,
                SavedAt = DateTimeOffset.UtcNow,
                AppVersion = typeof(ProtoResolver).Assembly.GetName().Version?.ToString(),
            });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger?.LogWarning(ex, "[proto] could not write the cache");
            return false;
        }
    }

    private static async Task<FileDescriptorSet> FetchByReflection(string address, CancellationToken ct)
    {
        using var channel = GrpcChannel.ForAddress(TelemetryClient.ToUri(address));
        return await ReflectionDescriptorFetcher.FetchAsync(channel, ct: ct);
    }

    private static string Reason(Exception ex) => ex switch
    {
        global::Grpc.Core.RpcException rpc => $"{rpc.StatusCode}: {rpc.Status.Detail}",
        OperationCanceledException => "timed out",
        _ => ex.Message,
    };
}
