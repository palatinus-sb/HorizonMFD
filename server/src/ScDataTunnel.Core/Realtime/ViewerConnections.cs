using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using ScDataTunnel.Core.Http;
using ScDataTunnel.Core.Pairing;

namespace ScDataTunnel.Core.Realtime;

/// <summary>Who is behind a hub connection, decided when it connected.</summary>
public sealed record ViewerClient(ClientKind Kind, string? DeviceId);

/// <summary>
/// The open viewer hub connections. A revoked device loses its connections straight away: access
/// is checked when a connection opens, and a WebSocket can stay open for days.
/// </summary>
public sealed class ViewerConnections
{
    private readonly ConcurrentDictionary<string, (ViewerClient Client, HubCallerContext Context)> _byId = new(StringComparer.Ordinal);

    public ViewerConnections(DeviceStore devices)
    {
        devices.Revoked += AbortDevice;
    }

    public int Count => _byId.Count;

    public void Add(HubCallerContext context, ViewerClient client) => _byId[context.ConnectionId] = (client, context);

    public void Remove(string connectionId) => _byId.TryRemove(connectionId, out _);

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
