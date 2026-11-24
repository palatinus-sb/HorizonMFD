using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Grpc;

/// <summary>
/// The gRPC address to connect to. Fixed when configured; with <c>auto</c> it follows the active
/// channel: 127.0.0.1 and the port from its <c>user.cfg</c>, else the channel's default port.
/// </summary>
public sealed class TelemetryTarget
{
    private readonly string? _fixed;
    private string _address;

    public TelemetryTarget(string configured, GameMonitor? monitor = null)
    {
        _fixed = string.Equals(configured, AppSettings.Auto, StringComparison.OrdinalIgnoreCase) ? null : configured;
        _address = _fixed ?? AddressFor(monitor?.Current.Active);
        if (_fixed is null && monitor is not null) monitor.Changed += state => Set(AddressFor(state.Active));
    }

    public string Address => Volatile.Read(ref _address);

    public bool IsAuto => _fixed is null;

    /// <summary>Raised with the new address when it changes.</summary>
    public event Action<string>? Changed;

    public static string AddressFor(GameInstall? install) =>
        $"127.0.0.1:{install?.GrpcPort ?? GamePaths.DefaultGrpcPort(install?.Channel)}";

    /// <summary>Changes the address (ignored for a fixed address).</summary>
    public void Set(string address)
    {
        if (_fixed is not null) return;
        if (Interlocked.Exchange(ref _address, address) == address) return;
        Changed?.Invoke(address);
    }
}
