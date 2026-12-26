using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Pairing;

/// <summary>An IPv4 address of this PC, and whether its adapter has a default gateway.</summary>
public sealed record NetworkAddress(IPAddress Address, bool HasGateway);

/// <summary>
/// The addresses other devices can reach this PC on, for the pairing page and its QR code.
/// Adapters with a default gateway (the Wi-Fi or Ethernet the phone is also on) come first, ahead of
/// virtual ones (Hyper-V, WSL, VPNs).
/// </summary>
public sealed class LanAddresses(AppSettings settings, Func<IEnumerable<NetworkAddress>>? scan = null)
{
    private readonly Func<IEnumerable<NetworkAddress>> _scan = scan ?? Scan;

    /// <summary>False when the server only listens on this PC (<see cref="AppSettings.HttpHost"/> is loopback).</summary>
    public bool Enabled => !IsLoopbackHost(settings.HttpHost);

    /// <summary>The URLs to open on another device, best first. Empty when LAN access is off.</summary>
    public IReadOnlyList<string> Urls()
    {
        if (!Enabled) return [];
        return [.. Hosts(settings.HttpHost, _scan()).Select(h => $"http://{h}:{settings.HttpPort}")];
    }

    /// <summary>The host names to use for <paramref name="httpHost"/>, given this PC's addresses.</summary>
    internal static IReadOnlyList<string> Hosts(string httpHost, IEnumerable<NetworkAddress> addresses)
    {
        if (IsLoopbackHost(httpHost)) return [];
        if (!IsAnyHost(httpHost)) return [httpHost];
        return [.. addresses
            .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address) && !IsLinkLocal(a.Address))
            .OrderByDescending(a => a.HasGateway)
            .Select(a => a.Address.ToString())
            .Distinct()];
    }

    internal static bool IsLoopbackHost(string host)
    {
        var text = host.Trim().Trim('[', ']');
        if (text.Equals("localhost", StringComparison.OrdinalIgnoreCase)) return true;
        return IPAddress.TryParse(text, out var ip) && IPAddress.IsLoopback(ip);
    }

    /// <summary>An address that means "every interface": the server listens on this PC and the LAN.</summary>
    public static bool IsAnyHost(string host) => host.Trim() is "0.0.0.0" or "*" or "+" or "::" or "[::]";

    private static bool IsLinkLocal(IPAddress address) => address.GetAddressBytes() is [169, 254, ..];

    private static IEnumerable<NetworkAddress> Scan()
    {
        NetworkInterface[] adapters;
        try
        {
            adapters = NetworkInterface.GetAllNetworkInterfaces();
        }
        catch (NetworkInformationException)
        {
            return [];
        }

        var result = new List<NetworkAddress>();
        foreach (var adapter in adapters)
        {
            if (adapter.OperationalStatus != OperationalStatus.Up
                || adapter.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
            {
                continue;
            }
            IPInterfaceProperties props;
            try
            {
                props = adapter.GetIPProperties();
            }
            catch (NetworkInformationException)
            {
                // Gone since the list was read (a VPN or dock disconnecting).
                continue;
            }
            var hasGateway = props.GatewayAddresses.Any(g =>
                g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any));
            result.AddRange(props.UnicastAddresses.Select(u => new NetworkAddress(u.Address, hasGateway)));
        }
        return result;
    }
}
