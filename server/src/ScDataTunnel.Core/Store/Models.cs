using System.Text.Json;
using System.Text.Json.Serialization;
using ScDataTunnel.Core.Game;
using ScDataTunnel.Core.Protos;

namespace ScDataTunnel.Core.Store;

/// <summary>Latest value of one section. <see cref="Data"/> is null until the section is first received.</summary>
public sealed record SectionState(JsonElement? Data, DateTimeOffset? UpdatedAt)
{
    public static readonly SectionState Empty = new(null, null);

    /// <summary>
    /// Only set by <see cref="ApplyMaxAge"/>: true when the section was received but is older than
    /// maxAge, in which case <see cref="Data"/> is null. Left out of JSON otherwise.
    /// </summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? Stale { get; init; }

    /// <summary>Feature 1 (docs/PLAN.md): hides data last updated more than <paramref name="maxAge"/> before <paramref name="now"/>.</summary>
    public SectionState ApplyMaxAge(TimeSpan maxAge, DateTimeOffset now)
    {
        var stale = UpdatedAt is { } at && now - at > maxAge;
        return this with { Data = stale ? null : Data, Stale = stale };
    }
}

/// <summary>An event from the events section, with a sequence number unique per process.</summary>
public sealed record BufferedEvent(long Seq, DateTimeOffset ReceivedAt, JsonElement Event);

public sealed record TelemetryStatus
{
    public bool Connected { get; init; }
    public required string GrpcAddress { get; init; }
    public DateTimeOffset? LastFrameAt { get; init; }
    public long FramesReceived { get; init; }
    public DateTimeOffset? ConnectedSince { get; init; }
    public string? LastError { get; init; }
    public required string ProtoSource { get; init; }
    public ProtoBuild? ProtoBuild { get; init; }
    public GameStatus Game { get; init; } = new();
    public InputStatus Input { get; init; } = new();
}

/// <summary>The <c>input</c> block of <c>/status</c>: whether key presses can reach the game right now (docs/PLAN.md 2.7).</summary>
public sealed record InputStatus
{
    /// <summary>This platform can send key presses.</summary>
    public bool Supported { get; init; }

    /// <summary>The game's window is in the foreground. Presses are dropped otherwise.</summary>
    public bool GameFocused { get; init; }

    /// <summary>The game runs as administrator and this app doesn't, so Windows blocks the presses (UIPI).</summary>
    public bool GameElevated { get; init; }

    /// <summary>
    /// Presses wait for the game to be focused. False when the user turned the check off
    /// (<c>sendWhenNotFocused</c>): presses then go to whichever window is in front.
    /// </summary>
    public bool FocusCheck { get; init; } = true;
}

/// <summary>What one store update changed.</summary>
/// <param name="Sections">Sections whose data changed (excluding events).</param>
/// <param name="Events">Events added by this change.</param>
public sealed record StoreChange(IReadOnlyList<string> Sections, IReadOnlyList<BufferedEvent> Events)
{
    public static readonly StoreChange None = new([], []);
}
