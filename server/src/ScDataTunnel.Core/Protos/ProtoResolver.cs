using System.Threading.Channels;
using Google.Protobuf.Reflection;
using Grpc.Net.Client;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Grpc;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Protos;

/// <summary>Extraction from the exe: running now, and the last asked-for one's error or time.</summary>
public sealed record ProtoExtractionStatus(bool Extracting, string? LastError, DateTimeOffset? LastExtractedAt);

/// <summary>
/// Picks the proto source: reflection (tried once per app run, on the first
/// connection), then the cache for the active build, then extraction from the exe (in the
/// background, writing the cache), then the bundled protos. A channel's
/// <see cref="ProtoSourceMode"/> (Settings → Telemetry source) can limit it to one of them, with
/// the bundled protos as the fallback.
/// </summary>
/// <remarks>
/// Results are tied to the exe's size and write time as well as the build key: the launcher
/// writes <c>build_manifest.id</c> while patching, so the exe may still be the old build (or half
/// written) when the manifest already names the new one. An exe written less than
/// <see cref="SettleTime"/> ago is not scanned unless the game is running from it, and a cached
/// set taken from different exe bytes is extracted again.
/// </remarks>
public sealed class ProtoResolver : BackgroundService
{
    /// <summary>Extracts descriptors from an exe; replaceable in tests.</summary>
    public delegate FileDescriptorSet Extractor(string exePath, CancellationToken ct);

    /// <summary>Fetches descriptors by reflection from a gRPC address; replaceable in tests.</summary>
    public delegate Task<FileDescriptorSet> ReflectionFetcher(string address, CancellationToken ct);

    /// <summary>How long an exe must go unmodified before it is scanned (unless the game runs from it).</summary>
    public static readonly TimeSpan SettleTime = TimeSpan.FromSeconds(30);

    private enum Trigger { Resolve, Reflect, Extract }

    /// <summary>Size and write time of the exe: which bytes a descriptor set was taken from.</summary>
    private readonly record struct ExeStamp(long Size, DateTime ModifiedUtc)
    {
        public static ExeStamp? Of(string path)
        {
            var info = new FileInfo(path);
            return info.Exists ? new ExeStamp(info.Length, info.LastWriteTimeUtc) : null;
        }

        /// <summary>False only when the meta records a different exe; unknown counts as a match.</summary>
        public static bool Matches(ProtoCacheMeta? meta, ExeStamp? exe) =>
            meta?.ExeSize is not { } size || meta.ExeModified is not { } modified || exe is not { } current
            || (size == current.Size && modified.UtcTicks == current.ModifiedUtc.Ticks);
    }

    private readonly record struct BuildRef(string Channel, string BuildKey, ExeStamp? Exe);

    private readonly ActiveProtoSource _active;
    private readonly BundledProtoSource _bundled;
    private readonly ProtoCache _cache;
    private readonly GameMonitor _game;
    private readonly TelemetryStore _store;
    private readonly TelemetryTarget _target;
    private readonly Extractor _extract;
    private readonly ReflectionFetcher _reflect;
    private readonly ILogger<ProtoResolver>? _logger;
    private readonly TimeProvider _time;
    private readonly TimeSpan _settleTime;
    private readonly Func<string, ProtoSourceMode> _modeFor;
    private readonly Channel<Trigger> _triggers = Channel.CreateUnbounded<Trigger>(new UnboundedChannelOptions { SingleReader = true });

    private int _reflectionAttempted;
    private int _retryScheduled;

    /// <summary>The build and exe the active source was resolved for.</summary>
    private BuildRef? _resolvedFor;

    /// <summary>The build and exe extraction last failed for: not retried until one of them changes.</summary>
    private BuildRef? _failedFor;

    /// <summary>The patched session last warned about (no cached protos for it).</summary>
    private BuildRef? _warnedPatchedFor;

    private ProtoExtractionStatus _status = new(false, null, null);

    public ProtoResolver(
        ActiveProtoSource active,
        BundledProtoSource bundled,
        ProtoCache cache,
        GameMonitor game,
        TelemetryStore store,
        TelemetryTarget target,
        ILogger<ProtoResolver>? logger = null,
        Extractor? extract = null,
        ReflectionFetcher? reflect = null,
        TimeProvider? time = null,
        TimeSpan? settleTime = null,
        Func<string, ProtoSourceMode>? modeFor = null)
    {
        _modeFor = modeFor ?? (_ => ProtoSourceMode.Auto);
        _active = active;
        _bundled = bundled;
        _cache = cache;
        _game = game;
        _store = store;
        _target = target;
        _logger = logger;
        _extract = extract ?? ((path, ct) => ExeDescriptorExtractor.Extract(path, ct: ct));
        _reflect = reflect ?? ((address, ct) => FetchByReflection(address, target.AuthHeaders(), ct));
        _time = time ?? TimeProvider.System;
        _settleTime = settleTime ?? SettleTime;
    }

    /// <summary>The source setting of the active install's channel; Auto when there is none.</summary>
    public ProtoSourceMode ActiveMode => _game.Current.Active is { } install ? _modeFor(install.Channel) : ProtoSourceMode.Auto;

    /// <summary>False when the active channel is set to use only the exe or the bundled protos.</summary>
    private bool AllowsReflection => ActiveMode is ProtoSourceMode.Auto or ProtoSourceMode.Reflection;

    /// <summary>True once the one reflection attempt of this run has been made.</summary>
    public bool ReflectionAttempted => Volatile.Read(ref _reflectionAttempted) == 1;

    /// <summary>Whether an extraction runs now, and how the last one asked for went (settings page).</summary>
    public ProtoExtractionStatus Status => Volatile.Read(ref _status);

    /// <summary>
    /// Queues <i>Re-extract now</i> (settings page): scans the active install's exe again, even when
    /// the cache or a failed attempt says it needn't, and replaces the cached set.
    /// </summary>
    public void RequestReextract()
    {
        Volatile.Write(ref _status, Status with { Extracting = true, LastError = null });
        _triggers.Writer.TryWrite(Trigger.Extract);
    }

    public override Task StartAsync(CancellationToken cancellationToken)
    {
        _active.Changed += OnActiveChanged;
        _game.Changed += _ =>
        {
            _triggers.Writer.TryWrite(Trigger.Resolve);
            // Connected while a channel that skips reflection was active: try once one that allows it is.
            if (_store.Status.Connected && !ReflectionAttempted && AllowsReflection) _triggers.Writer.TryWrite(Trigger.Reflect);
        };
        _store.ConnectionChanged += status =>
        {
            if (status.Connected && !ReflectionAttempted && AllowsReflection) _triggers.Writer.TryWrite(Trigger.Reflect);
        };
        _triggers.Writer.TryWrite(Trigger.Resolve);
        return base.StartAsync(cancellationToken);
    }

    private void OnActiveChanged(IProtoSource source, ProtoBuild? build)
    {
        _store.ResetSections(source.SectionNames, source.Name, build, RevisionedFields.Find(source.Response));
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
                else if (trigger == Trigger.Extract) await ReextractAsync(stoppingToken);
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
        PruneCache();
        var install = _game.Current.Active;
        if (install is null)
        {
            _resolvedFor = null;
            if (_active.Current.Name != "reflection") _active.Set(_bundled, null);
            return;
        }

        var mode = _modeFor(install.Channel);
        if (mode == ProtoSourceMode.Bundled)
        {
            if (_active.Current.Name != "bundled") _active.Set(_bundled, null);
            _resolvedFor = null;
            return;
        }

        if (mode != ProtoSourceMode.Reflection && TryResolvePatchedSession(install, mode)) return;

        var exe = ExeStamp.Of(install.ExePath);
        var key = new BuildRef(install.Channel, install.BuildKey(), exe);
        if (_resolvedFor == key || _failedFor == key) return;
        var build = new ProtoBuild(install.Channel, key.BuildKey, install.Manifest?.Branch, install.Manifest?.Changelist);

        if (mode == ProtoSourceMode.Reflection)
        {
            // Bundled until the running game answers (TryReflectionAsync). Its descriptors describe
            // the session, so they stay for this channel even when the files are patched under it.
            var keep = _active.Current.Name == "reflection" && string.Equals(_active.Build?.Channel, install.Channel, StringComparison.OrdinalIgnoreCase);
            if (!keep && _active.Current.Name != "bundled") _active.Set(_bundled, null);
            _resolvedFor = key;
            return;
        }

        // Reflection descriptors describe the running game; keep them while that build is active.
        if (mode == ProtoSourceMode.Auto && _active.Current.Name == "reflection" && _active.Build == build)
        {
            _resolvedFor = key;
            return;
        }

        var cached = _cache.TryLoad(install.Channel, key.BuildKey, out var meta);
        if (cached is not null && !ExeStamp.Matches(meta, exe))
        {
            _logger?.LogInformation("[proto] cached protos for {Channel} {Build} came from a different exe; extracting again", install.Channel, key.BuildKey);
            cached = null;
        }
        if (cached is not null && Create("cache", cached, out var fromCache))
        {
            _active.Set(fromCache!, build);
            _resolvedFor = key;
            _failedFor = null;
            return;
        }

        // Cache miss: keep decoding with what we have (bundled) while the exe is scanned.
        if (_active.Current.Name != "bundled") _active.Set(_bundled, null);

        if (exe is { } stamp && !IsRunningFrom(install))
        {
            var age = _time.GetUtcNow().UtcDateTime - stamp.ModifiedUtc;
            if (age < _settleTime)
            {
                _logger?.LogInformation("[proto] {Exe} was modified {Seconds:0}s ago (patching?); extracting once it has settled", install.ExePath, Math.Max(0, age.TotalSeconds));
                ScheduleRetry(_settleTime - age + TimeSpan.FromSeconds(1), ct);
                return;
            }
        }

        _logger?.LogInformation("[proto] no cached protos for {Channel} {Build}; extracting from {Exe}…", install.Channel, key.BuildKey, install.ExePath);
        if (await ExtractAsync(install, key, build, ct) is not null)
        {
            _logger?.LogWarning("[proto] using the bundled protos until the exe changes");
        }
    }

    /// <summary>
    /// <i>Re-extract now</i>: scans the active install's exe whatever the cache says, and replaces the
    /// cached set. On failure the current source stays. Public so tests can drive it.
    /// </summary>
    public async Task ReextractAsync(CancellationToken ct)
    {
        Volatile.Write(ref _status, Status with { Extracting = true, LastError = null });
        // What it says when something below throws.
        var error = "Extraction didn't finish (see the log).";
        try
        {
            error = await TryReextractAsync(ct);
        }
        finally
        {
            Volatile.Write(ref _status, new ProtoExtractionStatus(false, error, error is null ? _time.GetUtcNow() : Status.LastExtractedAt));
        }
    }

    /// <summary>Returns null when done, else why not.</summary>
    private async Task<string?> TryReextractAsync(CancellationToken ct)
    {
        var install = _game.Current.Active;
        if (install is null) return "No Star Citizen install found. Set the game folder above, or start the game once.";
        if (_game.Current.PatchedSinceLaunch)
        {
            return "The game was patched while running, so the exe on disk isn't the one running. Restart the game first.";
        }
        if (_modeFor(install.Channel) is var mode and (ProtoSourceMode.Reflection or ProtoSourceMode.Bundled))
        {
            var what = mode == ProtoSourceMode.Reflection ? "the running game's protos" : "the bundled protos";
            return $"{install.Channel} is set to use {what} (Settings → Telemetry source), so the exe isn't scanned.";
        }
        if (!File.Exists(install.ExePath)) return $"The game exe is missing ({install.ExePath}).";

        var key = new BuildRef(install.Channel, install.BuildKey(), ExeStamp.Of(install.ExePath));
        var build = new ProtoBuild(install.Channel, key.BuildKey, install.Manifest?.Branch, install.Manifest?.Changelist);
        _logger?.LogInformation("[proto] re-extracting from {Exe} (asked for)", install.ExePath);
        return await ExtractAsync(install, key, build, ct);
    }

    /// <summary>Scans the exe, caches the set and uses it. Returns null when done, else why not.</summary>
    private async Task<string?> ExtractAsync(GameInstall install, BuildRef key, ProtoBuild build, CancellationToken ct)
    {
        var started = DateTimeOffset.UtcNow;
        var wasExtracting = Status.Extracting;
        Volatile.Write(ref _status, Status with { Extracting = true });
        try
        {
            var set = await Task.Run(() => _extract(install.ExePath, ct), ct);
            if (!Create("extracted", set, out var extracted))
            {
                _failedFor = key;
                return "The descriptors found in the exe weren't usable (see the log).";
            }
            _logger?.LogInformation("[proto] extracted {Files} descriptor files in {Ms} ms", set.File.Count, (int)(DateTimeOffset.UtcNow - started).TotalMilliseconds);
            Save(set, install, key.BuildKey, "extracted");
            _failedFor = null;
            // The game may have changed while scanning; only apply if this is still the active build.
            // Otherwise the trigger queued by that change resolves the new one (from the cache, if it comes back here).
            if (_game.Current.Active is { } current && current.Channel == install.Channel && current.BuildKey() == key.BuildKey)
            {
                _active.Set(extracted!, build);
                _resolvedFor = key;
            }
            return null;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger?.LogWarning("[proto] extraction from {Exe} failed: {Reason}", install.ExePath, ex.Message);
            _failedFor = key;
            return $"Extraction failed: {ex.Message}";
        }
        finally
        {
            // A re-extract asked for reports its own end (ReextractAsync).
            if (!wasExtracting) Volatile.Write(ref _status, Status with { Extracting = false });
        }
    }

    /// <summary>
    /// The launcher patched the files while the game runs: the manifest and exe
    /// on disk are the new build, but the session still speaks the old protos. Keep reflection
    /// descriptors (they come from the session), else use a cached build with the session's
    /// changelist. Returns false to fall back to the normal chain for the installed build.
    /// </summary>
    private bool TryResolvePatchedSession(GameInstall install, ProtoSourceMode mode)
    {
        var state = _game.Current;
        if (!state.PatchedSinceLaunch || state.Session?.Changelist is not { } changelist) return false;
        var key = SessionKey(install.Channel, changelist);
        if (_resolvedFor == key) return true;

        if (mode == ProtoSourceMode.Auto && _active.Current.Name == "reflection")
        {
            _resolvedFor = key;
            return true;
        }

        var cached = _cache.FindByChangelist(install.Channel, changelist, out var meta);
        if (cached is not null && meta is not null && Create("cache", cached, out var fromCache))
        {
            _logger?.LogInformation("[proto] {Channel} was patched while running; using the cached protos of the running session ({Changelist})", install.Channel, changelist);
            _active.Set(fromCache!, new ProtoBuild(install.Channel, meta.BuildKey, meta.Branch, meta.Changelist));
            _resolvedFor = key;
            _failedFor = null;
            return true;
        }

        if (_warnedPatchedFor != key)
        {
            _logger?.LogWarning("[proto] {Channel} was patched while running and no protos for the running session ({Changelist}) are cached; the installed build's protos may not match until the game restarts", install.Channel, changelist);
            _warnedPatchedFor = key;
        }
        return false;
    }

    /// <summary>
    /// Drops cached builds that are no longer installed: removed channels, and builds a channel was
    /// updated from (except the running session's while it was patched under it). Skipped when no
    /// install is found, so a game folder that can't be reached doesn't wipe the cache.
    /// </summary>
    private void PruneCache()
    {
        var state = _game.Current;
        if (state.Installs.Count == 0) return;
        var installed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var i in state.Installs) installed.TryAdd(i.Channel, i.BuildKey());
        (string, string)? session = state.PatchedSinceLaunch && state.Active is { } active && state.Session?.Changelist is { } changelist
            ? (active.Channel, changelist)
            : null;
        try
        {
            var removed = _cache.Retain(installed, session);
            if (removed.Count > 0) _logger?.LogInformation("[proto] removed cached protos no longer installed: {Builds}", string.Join(", ", removed));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger?.LogWarning(ex, "[proto] could not clean up the cache");
        }
    }

    private static BuildRef SessionKey(string channel, string changelist) => new(channel, $"session-{changelist}", null);

    /// <summary>False after a patch while running: the exe on disk is no longer the one the game runs.</summary>
    private bool IsRunningFrom(GameInstall install) =>
        !_game.Current.PatchedSinceLaunch
        && _game.Current.Running?.ExePath is { } running && string.Equals(running, install.ExePath, StringComparison.OrdinalIgnoreCase);

    /// <summary>Queues one more resolve after <paramref name="delay"/> (at most one pending at a time).</summary>
    private void ScheduleRetry(TimeSpan delay, CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _retryScheduled, 1) == 1) return;
        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(delay, _time, ct);
                Volatile.Write(ref _retryScheduled, 0);
                _triggers.Writer.TryWrite(Trigger.Resolve);
            }
            catch (OperationCanceledException)
            {
            }
        }, CancellationToken.None);
    }

    /// <summary>The single reflection attempt of this app run. Public so tests can drive it.</summary>
    public async Task TryReflectionAsync(CancellationToken ct)
    {
        // Not used up while the active channel is set not to use it.
        if (!AllowsReflection || Interlocked.Exchange(ref _reflectionAttempted, 1) == 1) return;
        var address = _target.Address;
        FileDescriptorSet set;
        try
        {
            set = await _reflect(address, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger?.LogInformation("[proto] reflection not available at {Address} ({Reason}); not retrying until restart{Fallback}", address, Reason(ex),
                ActiveMode == ProtoSourceMode.Reflection ? " (the channel is set to the running game only, so the bundled protos stay in use)" : "");
            return;
        }

        if (!Create("reflection", set, out var source)) return;
        var state = _game.Current;
        var install = state.Active;
        // The channel changed while asking to one that doesn't use reflection.
        if (!AllowsReflection) return;
        ProtoBuild? build = null;
        if (install is not null && state.PatchedSinceLaunch && state.Session?.Changelist is { } changelist)
        {
            // The descriptors describe the running session, not the newer build on disk: don't
            // file them under the installed build's key.
            build = new ProtoBuild(install.Channel, SessionKey(install.Channel, changelist).BuildKey, null, changelist);
            _resolvedFor = SessionKey(install.Channel, changelist);
        }
        else if (install is not null)
        {
            var key = install.BuildKey();
            build = new ProtoBuild(install.Channel, key, install.Manifest?.Branch, install.Manifest?.Changelist);
            if (Save(set, install, key, "reflection"))
            {
                _logger?.LogWarning("[proto] reflected descriptors differ from the cache for {Channel} {Build}; cache overwritten", install.Channel, key);
            }
            _resolvedFor = new BuildRef(install.Channel, key, ExeStamp.Of(install.ExePath));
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

    private static async Task<FileDescriptorSet> FetchByReflection(string address, global::Grpc.Core.Metadata? headers, CancellationToken ct)
    {
        using var channel = GrpcChannel.ForAddress(TelemetryClient.ToUri(address));
        return await ReflectionDescriptorFetcher.FetchAsync(channel, ct: ct, headers: headers);
    }

    private static string Reason(Exception ex) => ex switch
    {
        global::Grpc.Core.RpcException rpc => $"{rpc.StatusCode}: {rpc.Status.Detail}",
        OperationCanceledException => "timed out",
        _ => ex.Message,
    };
}
