using System.Text.Json;

namespace ScDataTunnel.Core.Store;

/// <summary>Latest value of one section. <see cref="Data"/> is null until the section is first received.</summary>
public sealed record SectionState(JsonElement? Data, DateTimeOffset? UpdatedAt)
{
    public static readonly SectionState Empty = new(null, null);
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
}

/// <summary>What one store update changed.</summary>
/// <param name="Sections">Sections whose data changed (excluding events).</param>
/// <param name="Events">Events added by this change.</param>
public sealed record StoreChange(IReadOnlyList<string> Sections, IReadOnlyList<BufferedEvent> Events)
{
    public static readonly StoreChange None = new([], []);
}
