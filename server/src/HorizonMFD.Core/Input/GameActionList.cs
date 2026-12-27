using System.Text.Json;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Http;

namespace HorizonMFD.Core.Input;

/// <summary>The body of <c>GET /game-actions</c>.</summary>
/// <param name="Source"><c>game</c>: the running game's own list; <c>bundled</c>: the one shipped with the app.</param>
public sealed record GameActionsReport(string Source, IReadOnlyList<GameAction> Actions);

/// <summary>
/// The actions a layout can trigger: the running game's, else a list taken from build 13486822 (alpha
/// 5.0), so layouts can be edited while the game isn't running.
/// </summary>
/// <param name="gameRunning">Whether there is a game to ask: finding out by asking takes seconds.</param>
public sealed class GameActionList(IGameActions game, Func<bool> gameRunning)
{
    private static readonly Lazy<IReadOnlyList<GameAction>> BundledList = new(() =>
    {
        using var stream = typeof(GameActionList).Assembly.GetManifestResourceStream("game-actions.json")!;
        return JsonSerializer.Deserialize<List<GameAction>>(stream, Json.Options)!;
    });

    public static IReadOnlyList<GameAction> Bundled => BundledList.Value;

    public async Task<GameActionsReport> GetAsync(CancellationToken ct) =>
        gameRunning() && await game.ListAsync(ct) is { Count: > 0 } live ? new("game", live) : new("bundled", Bundled);
}
