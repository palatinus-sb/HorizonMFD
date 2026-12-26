namespace ScDataTunnel.Core.Store;

/// <summary>
/// Store changes waiting to be sent, collected between two updates. A client that reads slowly
/// makes them pile up: section names only repeat, but every event is kept, so those are limited and
/// the oldest are dropped.
/// </summary>
internal sealed class PendingChanges(int maxEvents = PendingChanges.DefaultMaxEvents)
{
    /// <summary>Far more than arrive between two updates of a client that keeps up.</summary>
    public const int DefaultMaxEvents = 1000;

    private readonly Lock _lock = new();
    private readonly HashSet<string> _sections = new(StringComparer.Ordinal);
    private readonly Queue<BufferedEvent> _events = new();

    public void Add(StoreChange change)
    {
        lock (_lock)
        {
            _sections.UnionWith(change.Sections);
            foreach (var e in change.Events) _events.Enqueue(e);
            while (_events.Count > maxEvents) _events.Dequeue();
        }
    }

    /// <summary>Returns what was collected and starts over.</summary>
    public (string[] Sections, BufferedEvent[] Events) Take()
    {
        lock (_lock)
        {
            var taken = (_sections.ToArray(), _events.ToArray());
            _sections.Clear();
            _events.Clear();
            return taken;
        }
    }
}
