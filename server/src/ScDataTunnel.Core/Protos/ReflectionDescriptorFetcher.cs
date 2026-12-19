using Google.Protobuf;
using Google.Protobuf.Reflection;
using Grpc.Core;
using Grpc.Net.Client;
using V1 = Grpc.Reflection.V1;
using V1Alpha = Grpc.Reflection.V1Alpha;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Asks the game's gRPC server for its descriptors through the reflection service
/// (<c>grpc.reflection.v1</c>, then <c>v1alpha</c>). Star Citizen 4.10 doesn't offer it;
/// it is still tried once per app run in case a patch adds it.
/// </summary>
public static class ReflectionDescriptorFetcher
{
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(2);

    /// <summary>Returns the complete set for the telemetry service, or throws with the reason it's unavailable.</summary>
    public static async Task<FileDescriptorSet> FetchAsync(GrpcChannel channel, TimeSpan? timeout = null, CancellationToken ct = default, Metadata? headers = null)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout ?? DefaultTimeout);
        try
        {
            return await Fetch(
                new V1.ServerReflection.ServerReflectionClient(channel).ServerReflectionInfo(headers, cancellationToken: cts.Token),
                s => new V1.ServerReflectionRequest { FileContainingSymbol = s },
                f => new V1.ServerReflectionRequest { FileByFilename = f },
                r => (r.FileDescriptorResponse?.FileDescriptorProto, r.ErrorResponse is { } e ? $"{e.ErrorCode}: {e.ErrorMessage}" : null),
                cts.Token);
        }
        catch (RpcException ex) when (ex.StatusCode == StatusCode.Unimplemented)
        {
            return await Fetch(
                new V1Alpha.ServerReflection.ServerReflectionClient(channel).ServerReflectionInfo(headers, cancellationToken: cts.Token),
                s => new V1Alpha.ServerReflectionRequest { FileContainingSymbol = s },
                f => new V1Alpha.ServerReflectionRequest { FileByFilename = f },
                r => (r.FileDescriptorResponse?.FileDescriptorProto, r.ErrorResponse is { } e ? $"{e.ErrorCode}: {e.ErrorMessage}" : null),
                cts.Token);
        }
    }

    private static async Task<FileDescriptorSet> Fetch<TRequest, TResponse>(
        AsyncDuplexStreamingCall<TRequest, TResponse> call,
        Func<string, TRequest> bySymbol,
        Func<string, TRequest> byFile,
        Func<TResponse, (IEnumerable<ByteString>? Files, string? Error)> read,
        CancellationToken ct)
    {
        using (call)
        {
            try
            {
                return await FetchFiles(call, bySymbol, byFile, read, ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && ex is RpcException { StatusCode: StatusCode.Cancelled } or IOException)
            {
                // A server without the service answers Unimplemented and closes the call at once. If
                // that races with our first write, the write fails with a generic Cancelled/IOException
                // instead. Report the status the server actually sent, so the v1alpha fallback still runs.
                if (await ServerStatus(call) is { } status) throw status;
                throw;
            }
        }
    }

    /// <summary>The call's final status when the server ended it with an error; null when unknown.</summary>
    private static async Task<RpcException?> ServerStatus<TRequest, TResponse>(AsyncDuplexStreamingCall<TRequest, TResponse> call)
    {
        try
        {
            await call.ResponseHeadersAsync;
        }
        catch (RpcException ex)
        {
            return ex.StatusCode == StatusCode.Cancelled ? null : ex;
        }
        try
        {
            var status = call.GetStatus();
            return status.StatusCode is StatusCode.OK or StatusCode.Cancelled ? null : new RpcException(status);
        }
        catch (InvalidOperationException)
        {
            return null; // the call hasn't finished, so the failure wasn't the server's answer
        }
    }

    private static async Task<FileDescriptorSet> FetchFiles<TRequest, TResponse>(
        AsyncDuplexStreamingCall<TRequest, TResponse> call,
        Func<string, TRequest> bySymbol,
        Func<string, TRequest> byFile,
        Func<TResponse, (IEnumerable<ByteString>? Files, string? Error)> read,
        CancellationToken ct)
    {
        var files = new Dictionary<string, FileDescriptorProto>();
        var requested = new HashSet<string>();

        await call.RequestStream.WriteAsync(bySymbol(TelemetryProto.Service), ct);
        var outstanding = 1;

        while (outstanding > 0)
        {
            if (!await call.ResponseStream.MoveNext(ct)) throw new InvalidOperationException("reflection stream ended early");
            outstanding--;
            var (received, error) = read(call.ResponseStream.Current);
            if (error is not null) throw new InvalidOperationException($"reflection error {error}");

            foreach (var bytes in received ?? [])
            {
                var file = FileDescriptorProto.Parser.ParseFrom(bytes);
                files.TryAdd(file.Name, file);
            }

            // Ask for every dependency not received yet (well-known types come from Google.Protobuf).
            foreach (var dep in files.Values.SelectMany(f => f.Dependency).Distinct().ToArray())
            {
                if (files.ContainsKey(dep) || dep.StartsWith("google/protobuf/", StringComparison.Ordinal) || !requested.Add(dep)) continue;
                await call.RequestStream.WriteAsync(byFile(dep), ct);
                outstanding++;
            }
        }
        await call.RequestStream.CompleteAsync();

        var set = new FileDescriptorSet();
        set.File.AddRange(files.Values);
        return set;
    }
}
