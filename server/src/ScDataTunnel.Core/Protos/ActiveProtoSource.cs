namespace ScDataTunnel.Core.Protos;

/// <summary>The build a descriptor set belongs to; <c>protoBuild</c> in <c>/status</c>.</summary>
public sealed record ProtoBuild(string Channel, string BuildKey, string? Branch, string? Changelist);

/// <summary>The proto source in use right now. Swapped by <see cref="ProtoResolver"/> at runtime.</summary>
public sealed class ActiveProtoSource(IProtoSource initial)
{
    private sealed record State(IProtoSource Source, ProtoBuild? Build);

    private State _state = new(initial, null);

    public IProtoSource Current => Volatile.Read(ref _state).Source;

    public ProtoBuild? Build => Volatile.Read(ref _state).Build;

    public event Action<IProtoSource, ProtoBuild?>? Changed;

    public void Set(IProtoSource source, ProtoBuild? build)
    {
        var previous = Volatile.Read(ref _state);
        if (ReferenceEquals(previous.Source, source) && previous.Build == build) return;
        Volatile.Write(ref _state, new State(source, build));
        Changed?.Invoke(source, build);
    }
}
