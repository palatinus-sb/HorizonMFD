using System.Net;

namespace ScDataTunnel.Core.Pairing;

/// <summary>A request that came from another device on the network.</summary>
public sealed record LanClient(IPAddress Address, DateTimeOffset At);

/// <summary>
/// Remembers the last request from another device. It is the surest sign that the firewall lets
/// devices in: firewall rules can be read, but security software and policies outside them can
/// still allow or block traffic.
/// </summary>
public sealed class LanActivity(TimeProvider? time = null)
{
    private readonly TimeProvider _time = time ?? TimeProvider.System;
    private LanClient? _last;

    /// <summary>The last device that reached the server since it started, or null.</summary>
    public LanClient? Last => Volatile.Read(ref _last);

    public void Record(IPAddress address)
    {
        var mapped = address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
        Volatile.Write(ref _last, new LanClient(mapped, _time.GetUtcNow()));
    }
}
