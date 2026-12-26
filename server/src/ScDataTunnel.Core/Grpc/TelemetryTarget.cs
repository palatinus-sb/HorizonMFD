using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Grpc;

/// <summary>
/// The gRPC address to connect to. Fixed when configured; with <c>auto</c> it follows the active
/// channel: 127.0.0.1 and the port from its <c>user.cfg</c>, else the channel's default port.
/// </summary>
/// <remarks>
/// Recent game builds also want a passphrase from telemetry clients, sent as
/// <c>authorization: Bearer &lt;passphrase&gt;</c>; see <see cref="Passphrase"/>.
/// </remarks>
public sealed class TelemetryTarget
{
    private readonly string? _fixed;
    private readonly Func<string?> _passphrase;
    private string _address;

    /// <param name="passphrase">Replaces reading the passphrase from the active install (tests).</param>
    public TelemetryTarget(string configured, GameMonitor? monitor = null, Func<string?>? passphrase = null)
    {
        _fixed = string.Equals(configured, AppSettings.Auto, StringComparison.OrdinalIgnoreCase) ? null : configured;
        _address = _fixed ?? AddressFor(monitor?.Current.Active);
        _passphrase = passphrase ?? (() => GamePaths.ReadTelemetryPassphrase(monitor?.Current.Active?.Dir));
        if (_fixed is null && monitor is not null) monitor.Changed += state => Set(AddressFor(state.Active));
    }

    public string Address => Volatile.Read(ref _address);

    /// <summary>
    /// The passphrase the active install's game expects, read afresh on each call (the game can
    /// regenerate it): <c>server.game.telemetry.passphrase</c> in <c>user.cfg</c>, else the one it
    /// saved in the profile. Null when there is none; the call is then sent without one.
    /// </summary>
    public string? Passphrase => _passphrase();

    /// <summary>
    /// The address is this PC. The passphrase is only sent there: calls aren't encrypted, and a
    /// configured address can be any host.
    /// </summary>
    public bool IsThisPc =>
        Uri.TryCreate(Address.Contains("://", StringComparison.Ordinal) ? Address : "http://" + Address, UriKind.Absolute, out var uri) && uri.IsLoopback;

    /// <summary>The headers for a call to the game: the passphrase, when there is one and the game is on this PC.</summary>
    public global::Grpc.Core.Metadata? AuthHeaders() =>
        IsThisPc && Passphrase is { } passphrase ? new global::Grpc.Core.Metadata { { "authorization", $"Bearer {passphrase}" } } : null;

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
