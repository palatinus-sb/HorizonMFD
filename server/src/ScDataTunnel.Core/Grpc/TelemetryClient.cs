using Grpc.Core;
using Grpc.Net.Client;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Protos;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Grpc;

/// <summary>Keeps a <c>TelemetryStream</c> call open, reconnecting with exponential backoff.</summary>
/// <remarks>
/// The call uses a raw-bytes marshaller, and each frame is decoded by the proto source active at
/// that moment, so sources can be swapped at runtime. When the target address changes (e.g. the
/// game switched channel), the current call is dropped and the client reconnects right away.
/// </remarks>
public sealed class TelemetryClient : BackgroundService
{
    public static readonly TimeSpan InitialBackoff = TimeSpan.FromSeconds(1);
    public static readonly TimeSpan MaxBackoff = TimeSpan.FromSeconds(15);

    private static readonly Marshaller<byte[]> Bytes = Marshallers.Create(b => b, b => b);

    private static readonly Method<byte[], byte[]> TelemetryStreamMethod = new(
        MethodType.ServerStreaming,
        TelemetryProto.Service,
        TelemetryProto.StreamMethod,
        Bytes,
        Bytes);

    private readonly TelemetryTarget _target;
    private readonly ActiveProtoSource _protos;
    private readonly TelemetryStore _store;
    private readonly ILogger<TelemetryClient> _logger;
    private readonly TimeProvider _time;
    private readonly TimeSpan _initialBackoff;
    private readonly TimeSpan _maxBackoff;
    private CancellationTokenSource? _attempt;

    public TelemetryClient(
        TelemetryTarget target,
        ActiveProtoSource protos,
        TelemetryStore store,
        ILogger<TelemetryClient> logger,
        TimeProvider? time = null,
        TimeSpan? initialBackoff = null,
        TimeSpan? maxBackoff = null)
    {
        _target = target;
        _protos = protos;
        _store = store;
        _logger = logger;
        _time = time ?? TimeProvider.System;
        _initialBackoff = initialBackoff ?? InitialBackoff;
        _maxBackoff = maxBackoff ?? MaxBackoff;
    }

    /// <summary>Accepts <c>host:port</c> (as in the settings) or a full <c>http://</c> URL.</summary>
    public static Uri ToUri(string address) =>
        new(address.Contains("://", StringComparison.Ordinal) ? address : "http://" + address);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _target.Changed += OnTargetChanged;
        try
        {
            await RunAsync(stoppingToken);
        }
        finally
        {
            _target.Changed -= OnTargetChanged;
            _store.MarkDisconnected();
        }
    }

    private void OnTargetChanged(string address)
    {
        _logger.LogInformation("[grpc] target changed to {Address}", address);
        try { Volatile.Read(ref _attempt)?.Cancel(); } catch (ObjectDisposedException) { }
    }

    private async Task RunAsync(CancellationToken stoppingToken)
    {
        GrpcChannel? channel = null;
        string? channelAddress = null;
        var backoff = _initialBackoff;
        string? lastLoggedError = null;

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                var address = _target.Address;
                if (address != channelAddress)
                {
                    channel?.Dispose();
                    channel = null;
                    channelAddress = address;
                    _store.SetGrpcAddress(address);
                    backoff = _initialBackoff;
                    lastLoggedError = null;
                    _logger.LogInformation("[grpc] connecting to {Address}…", address);
                }

                using var attempt = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                Volatile.Write(ref _attempt, attempt);
                // A change raised before _attempt was set found nothing to cancel.
                if (_target.Address != address) attempt.Cancel();
                var receivedAny = false;
                string reason;
                try
                {
                    // In here, so an address that can't be used is reported like one that doesn't answer.
                    channel ??= GrpcChannel.ForAddress(ToUri(address));
                    using var call = channel.CreateCallInvoker().AsyncServerStreamingCall(
                        TelemetryStreamMethod, null, new CallOptions(_target.AuthHeaders(), cancellationToken: attempt.Token), []);
                    await foreach (var frame in call.ResponseStream.ReadAllAsync(attempt.Token))
                    {
                        if (!receivedAny)
                        {
                            receivedAny = true;
                            backoff = _initialBackoff;
                            lastLoggedError = null;
                            _logger.LogInformation("[grpc] streaming telemetry from {Address}", address);
                        }
                        Ingest(frame);
                    }
                    reason = "server ended stream";
                }
                catch (Exception ex) when (IsCancellation(ex) && stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex) when (IsCancellation(ex) && attempt.IsCancellationRequested)
                {
                    // Target changed: reconnect immediately to the new address.
                    _store.MarkDisconnected("target changed");
                    continue;
                }
                catch (RpcException ex)
                {
                    reason = $"{ex.StatusCode}: {ex.Status.Detail}";
                    if (ex.StatusCode == StatusCode.Unauthenticated && _target.Passphrase is null)
                    {
                        reason += " No passphrase found in user.cfg or the game profile yet; it appears once the game has made one.";
                    }
                    else if (ex.StatusCode == StatusCode.Unauthenticated && !_target.IsThisPc)
                    {
                        reason += " The passphrase is only sent to a game on this PC.";
                    }
                    // e.g. "Error connecting to subchannel." hides the useful part (connection refused).
                    if (ex.Status.DebugException is { } inner) reason += $" ({inner.GetBaseException().Message})";
                }
                catch (Exception ex)
                {
                    reason = ex.Message;
                }
                finally
                {
                    Volatile.Write(ref _attempt, null);
                }

                _store.MarkDisconnected(reason);
                if (receivedAny || reason != lastLoggedError)
                {
                    _logger.LogInformation("[grpc] stream closed ({Reason}); retrying in {Seconds}s", reason, backoff.TotalSeconds);
                    lastLoggedError = reason;
                }

                using var wait = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                Volatile.Write(ref _attempt, wait); // a target change also cuts the wait short
                if (_target.Address != channelAddress) wait.Cancel();
                try
                {
                    await Task.Delay(backoff, _time, wait.Token);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (OperationCanceledException)
                {
                    continue;
                }
                finally
                {
                    Volatile.Write(ref _attempt, null);
                }
                backoff = TimeSpan.FromTicks(Math.Min(backoff.Ticks * 2, _maxBackoff.Ticks));
            }
        }
        finally
        {
            channel?.Dispose();
        }
    }

    private static bool IsCancellation(Exception ex) =>
        ex is OperationCanceledException || ex is RpcException { StatusCode: StatusCode.Cancelled };

    private void Ingest(byte[] frame)
    {
        var source = _protos.Current;
        IReadOnlyList<KeyValuePair<string, System.Text.Json.JsonElement>> sections;
        try
        {
            sections = source.Decode(frame);
        }
        catch (Exception ex) when (ex is Google.Protobuf.InvalidProtocolBufferException or InvalidOperationException or System.Text.Json.JsonException)
        {
            _logger.LogWarning(ex, "[grpc] could not decode frame ({Length} bytes) with {Source} protos", frame.Length, source.Name);
            return;
        }
        _store.Ingest(sections);
    }
}
