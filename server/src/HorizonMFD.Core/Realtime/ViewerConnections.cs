using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Pairing;

namespace HorizonMFD.Core.Realtime;

/// <summary>Who is behind a hub connection, decided when it connected.</summary>
public sealed record ViewerClient(ClientKind Kind, string? DeviceId);

/// <summary>
/// The open viewer hub connections. A revoked device loses its connections straight away: access
/// is checked when a connection opens, and a WebSocket can stay open for days.
/// </summary>
public sealed class ViewerConnections
{
    private readonly ConcurrentDictionary<string, (ViewerClient Client, HubCallerContext Context)> _byId = new(StringComparer.Ordinal);

    /// <summary>The connections that get telemetry.</summary>
    private readonly ConcurrentDictionary<string, bool> _telemetry = new(StringComparer.Ordinal);

    private readonly DeviceStore _devices;

    public ViewerConnections(DeviceStore devices)
    {
        _devices = devices;
        devices.Revoked += AbortDevice;
    }

    /// <summary>The open connections, for tests and diagnostics.</summary>
    public int Count => _byId.Count;

    /// <summary>Whether any connection wants telemetry.</summary>
    public bool AnyTelemetry => !_telemetry.IsEmpty;

    public void SetTelemetry(string connectionId, bool on)
    {
        if (on) _telemetry[connectionId] = true;
        else _telemetry.TryRemove(connectionId, out _);
    }

    /// <summary>
    /// Adds a connection. False when its device was revoked since the request was let in: that revoke
    /// didn't find the connection yet, so the caller has to close it.
    /// </summary>
    public bool Add(HubCallerContext context, ViewerClient client)
    {
        _byId[context.ConnectionId] = (client, context);
        // Checked after adding: a revoke from here on finds the connection itself.
        if (client.DeviceId is not { } id || _devices.List().Any(d => d.Id == id)) return true;
        _byId.TryRemove(context.ConnectionId, out _);
        return false;
    }

    public void Remove(string connectionId)
    {
        _byId.TryRemove(connectionId, out _);
        _telemetry.TryRemove(connectionId, out _);
    }

    public ViewerClient? ClientOf(string connectionId) => _byId.TryGetValue(connectionId, out var entry) ? entry.Client : null;

    private void AbortDevice(string deviceId)
    {
        foreach (var (id, entry) in _byId)
        {
            if (entry.Client.DeviceId != deviceId) continue;
            entry.Context.Abort();
            _byId.TryRemove(id, out _);
        }
    }
}
