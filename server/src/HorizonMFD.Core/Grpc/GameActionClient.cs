using Grpc.Core;
using Grpc.Net.Client;
using Sc.Game.Telemetry.V1;

namespace HorizonMFD.Core.Grpc;

/// <summary>An action the game lets other programs trigger.</summary>
/// <param name="Holdable">It takes a hold time.</param>
public sealed record GameAction(string Name, string Category, bool Holdable);

/// <summary>What the game answered to a trigger.</summary>
/// <param name="Status">Its answer; null when the call itself failed with <paramref name="Error"/>.</param>
/// <param name="Message">The game's own words, if any.</param>
public sealed record TriggerAnswer(TriggerGameActionStatus? Status, StatusCode? Error = null, string? Message = null);

/// <summary>The game's actions, as its telemetry service offers them.</summary>
public interface IGameActions
{
    /// <summary>Triggers an action once. Never throws for what the game or the connection does.</summary>
    Task<TriggerAnswer> TriggerAsync(string name, int? holdMs, CancellationToken ct);

    /// <summary>The actions the running game offers; null when it can't be asked.</summary>
    Task<IReadOnlyList<GameAction>?> ListAsync(CancellationToken ct);
}

/// <summary>
/// Calls <c>TriggerGameAction</c> and <c>ListTriggerableActions</c> at the <see cref="TelemetryTarget"/>.
/// A trigger is never tried again: the game may have run it even when no answer came.
/// </summary>
public sealed class GameActionClient(TelemetryTarget target) : IGameActions, IDisposable
{
    /// <summary>
    /// The game answers within milliseconds. Longer than the 2 s Windows takes to report a port on this
    /// PC that nothing listens on, so that is told apart from a game that doesn't answer.
    /// </summary>
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(3);

    private readonly Lock _gate = new();
    private (string Address, GrpcChannel Channel)? _open;

    public async Task<TriggerAnswer> TriggerAsync(string name, int? holdMs, CancellationToken ct)
    {
        try
        {
            var request = new TriggerGameActionRequest { ActionName = name };
            if (holdMs is { } ms) request.HoldMs = (uint)ms;
            var response = await Client().TriggerGameActionAsync(request, Options(ct));
            return new TriggerAnswer(response.Status, Message: NullIfEmpty(response.Message));
        }
        catch (RpcException ex)
        {
            return new TriggerAnswer(null, ex.StatusCode, NullIfEmpty(ex.Status.Detail));
        }
        catch (Exception ex) when (IsUnusable(ex))
        {
            return new TriggerAnswer(null, StatusCode.Unavailable, ex.Message);
        }
    }

    public async Task<IReadOnlyList<GameAction>?> ListAsync(CancellationToken ct)
    {
        try
        {
            var response = await Client().ListTriggerableActionsAsync(new ListTriggerableActionsRequest(), Options(ct));
            return [.. response.Actions.Select(a => new GameAction(a.ActionName, a.Category, a.Holdable))];
        }
        catch (Exception ex) when (ex is RpcException || IsUnusable(ex))
        {
            return null;
        }
    }

    /// <summary>An address that can't be used, or the channel closed because the address just changed.</summary>
    private static bool IsUnusable(Exception ex) => ex is UriFormatException or ArgumentException or InvalidOperationException;

    private CallOptions Options(CancellationToken ct) => new(target.AuthHeaders(), DateTime.UtcNow + Timeout, ct);

    private GameTelemetryService.GameTelemetryServiceClient Client()
    {
        lock (_gate)
        {
            var address = target.Address;
            if (_open is not { } open || open.Address != address)
            {
                _open?.Channel.Dispose();
                _open = null;
                open = (address, GrpcChannel.ForAddress(TelemetryClient.ToUri(address)));
                _open = open;
            }
            return new GameTelemetryService.GameTelemetryServiceClient(open.Channel);
        }
    }

    private static string? NullIfEmpty(string? text) => string.IsNullOrWhiteSpace(text) ? null : text;

    public void Dispose()
    {
        lock (_gate)
        {
            _open?.Channel.Dispose();
            _open = null;
        }
    }
}
