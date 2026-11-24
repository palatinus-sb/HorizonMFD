using Grpc.Core;
using Grpc.Net.Client;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Protos;
using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Grpc;

/// <summary>Keeps a <c>TelemetryStream</c> call open, reconnecting with exponential backoff.</summary>
/// <remarks>
/// The call is made with a raw-bytes marshaller, so the response is decoded by the active
/// <see cref="IProtoSource"/> rather than by generated classes. That keeps the client the same when
/// descriptors come from reflection or the game exe later on.
/// </remarks>
public sealed class TelemetryClient : BackgroundService
{
    public static readonly TimeSpan InitialBackoff = TimeSpan.FromSeconds(1);
    public static readonly TimeSpan MaxBackoff = TimeSpan.FromSeconds(15);

    private static readonly Marshaller<byte[]> Bytes = Marshallers.Create(b => b, b => b);

    private static readonly Method<byte[], byte[]> TelemetryStreamMethod = new(
        MethodType.ServerStreaming,
        "sc.game.telemetry.v1.GameTelemetryService",
        "TelemetryStream",
        Bytes,
        Bytes);

    private readonly string _address;
    private readonly IProtoSource _protos;
    private readonly TelemetryStore _store;
    private readonly ILogger<TelemetryClient> _logger;
    private readonly TimeProvider _time;
    private readonly TimeSpan _initialBackoff;
    private readonly TimeSpan _maxBackoff;

    public TelemetryClient(
        string address,
        IProtoSource protos,
        TelemetryStore store,
        ILogger<TelemetryClient> logger,
        TimeProvider? time = null,
        TimeSpan? initialBackoff = null,
        TimeSpan? maxBackoff = null)
    {
        _address = address;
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
        _logger.LogInformation("[grpc] connecting to {Address}…", _address);
        using var channel = GrpcChannel.ForAddress(ToUri(_address));
        var invoker = channel.CreateCallInvoker();
        var backoff = _initialBackoff;
        string? lastLoggedError = null;

        while (!stoppingToken.IsCancellationRequested)
        {
            var receivedAny = false;
            string reason;
            try
            {
                using var call = invoker.AsyncServerStreamingCall(
                    TelemetryStreamMethod, null, new CallOptions(cancellationToken: stoppingToken), []);
                await foreach (var frame in call.ResponseStream.ReadAllAsync(stoppingToken))
                {
                    if (!receivedAny)
                    {
                        receivedAny = true;
                        backoff = _initialBackoff;
                        lastLoggedError = null;
                        _logger.LogInformation("[grpc] streaming telemetry from {Address}", _address);
                    }
                    Ingest(frame);
                }
                reason = "server ended stream";
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (RpcException ex) when (ex.StatusCode == StatusCode.Cancelled && stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (RpcException ex)
            {
                reason = $"{ex.StatusCode}: {ex.Status.Detail}";
                // e.g. "Error connecting to subchannel." hides the useful part (connection refused).
                if (ex.Status.DebugException is { } inner) reason += $" ({inner.GetBaseException().Message})";
            }
            catch (Exception ex)
            {
                reason = ex.Message;
            }

            _store.MarkDisconnected(reason);
            if (receivedAny || reason != lastLoggedError)
            {
                _logger.LogInformation("[grpc] stream closed ({Reason}); retrying in {Seconds}s", reason, backoff.TotalSeconds);
                lastLoggedError = reason;
            }

            try
            {
                await Task.Delay(backoff, _time, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            backoff = TimeSpan.FromTicks(Math.Min(backoff.Ticks * 2, _maxBackoff.Ticks));
        }

        _store.MarkDisconnected();
    }

    private void Ingest(byte[] frame)
    {
        try
        {
            _store.Ingest(_protos.Decode(frame));
        }
        catch (Exception ex) when (ex is Google.Protobuf.InvalidProtocolBufferException or InvalidOperationException)
        {
            _logger.LogWarning(ex, "[grpc] could not decode frame ({Length} bytes)", frame.Length);
        }
    }
}
