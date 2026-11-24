using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Store;

/// <summary>
/// Holds the most recent value of every telemetry section. Sections absent from a frame keep their
/// previous value; events are accumulated in a ring buffer. Thread-safe.
/// </summary>
public sealed class TelemetryStore
{
    /// <summary>Field name of the response section that carries transient events.</summary>
    public const string EventsSection = "events";

    private readonly object _lock = new();
    private readonly Dictionary<string, SectionState> _sections;
    private readonly Queue<BufferedEvent> _events = new();
    private readonly int _eventsBufferSize;
    private readonly TimeProvider _time;
    private readonly ILogger<TelemetryStore>? _logger;
    private long _nextSeq = 1;
    private TelemetryStatus _status;

    public TelemetryStore(
        IReadOnlyList<string> sectionNames,
        string grpcAddress,
        string protoSource,
        int eventsBufferSize,
        TimeProvider? time = null,
        ILogger<TelemetryStore>? logger = null)
    {
        SectionNames = sectionNames;
        _eventsBufferSize = eventsBufferSize;
        _time = time ?? TimeProvider.System;
        _logger = logger;
        _sections = sectionNames.ToDictionary(n => n, _ => SectionState.Empty);
        _status = new TelemetryStatus { GrpcAddress = grpcAddress, ProtoSource = protoSource };
    }

    public IReadOnlyList<string> SectionNames { get; }

    public TelemetryStatus Status
    {
        get { lock (_lock) return _status; }
    }

    /// <summary>Raised after every ingest and disconnect, outside the store lock.</summary>
    public event Action<StoreChange>? Changed;

    /// <summary>Raised when <see cref="Status"/> changes connection state or error.</summary>
    public event Action<TelemetryStatus>? ConnectionChanged;

    public void Ingest(IReadOnlyList<KeyValuePair<string, JsonElement>> frame)
    {
        StoreChange change;
        TelemetryStatus? connectionChanged = null;
        lock (_lock)
        {
            var now = NowMs();
            var status = _status with { FramesReceived = _status.FramesReceived + 1, LastFrameAt = now };
            if (!status.Connected)
            {
                status = status with { Connected = true, ConnectedSince = now, LastError = null };
                connectionChanged = status;
            }
            _status = status;

            var sections = new List<string>();
            IReadOnlyList<BufferedEvent> events = [];
            foreach (var (name, value) in frame)
            {
                if (value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) continue;

                if (name == EventsSection)
                {
                    events = PushEvents(value, now);
                    continue;
                }
                // Unknown fields (shouldn't happen) are still stored so nothing is lost.
                _sections[name] = new SectionState(value, now);
                sections.Add(name);
            }
            change = new StoreChange(sections, events);
        }

        if (connectionChanged is not null) Raise(ConnectionChanged, connectionChanged);
        Raise(Changed, change);
    }

    private List<BufferedEvent> PushEvents(JsonElement value, DateTimeOffset receivedAt)
    {
        var added = ToEventList(value).Select(e => new BufferedEvent(_nextSeq++, receivedAt, e)).ToList();
        if (added.Count == 0) return added;
        foreach (var e in added) _events.Enqueue(e);
        while (_events.Count > _eventsBufferSize) _events.Dequeue();
        _sections[EventsSection] = new SectionState(value, receivedAt);
        return added;
    }

    /// <summary>
    /// Normalises the events section to a list of events. Handles a plain array, a wrapper message
    /// such as <c>EventsFrame { repeated GameEvent events }</c>, or a single event message.
    /// </summary>
    internal static IEnumerable<JsonElement> ToEventList(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Array) return value.EnumerateArray().ToArray();
        if (value.ValueKind == JsonValueKind.Object)
        {
            var props = value.EnumerateObject().ToArray();
            if (props.Length == 1 && props[0].Value.ValueKind == JsonValueKind.Array)
            {
                return props[0].Value.EnumerateArray().ToArray();
            }
        }
        return [value];
    }

    public void MarkDisconnected(string? error = null)
    {
        TelemetryStatus status;
        lock (_lock)
        {
            status = _status with
            {
                Connected = false,
                ConnectedSince = null,
                LastError = error ?? _status.LastError,
            };
            _status = status;
        }
        Raise(ConnectionChanged, status);
        Raise(Changed, StoreChange.None);
    }

    public SectionState? GetSection(string name)
    {
        lock (_lock) return _sections.GetValueOrDefault(name);
    }

    public IReadOnlyDictionary<string, SectionState> GetAllSections()
    {
        lock (_lock) return new Dictionary<string, SectionState>(_sections);
    }

    public IReadOnlyList<BufferedEvent> GetEvents(DateTimeOffset? since = null)
    {
        lock (_lock)
        {
            return since is null ? _events.ToArray() : _events.Where(e => e.ReceivedAt > since).ToArray();
        }
    }

    /// <summary>Current UTC time truncated to milliseconds, the precision timestamps are served with.</summary>
    private DateTimeOffset NowMs()
    {
        var now = _time.GetUtcNow();
        return new DateTimeOffset(now.Ticks - now.Ticks % TimeSpan.TicksPerMillisecond, TimeSpan.Zero);
    }

    private void Raise<T>(Action<T>? handler, T arg)
    {
        if (handler is null) return;
        foreach (var listener in handler.GetInvocationList().Cast<Action<T>>())
        {
            try
            {
                listener(arg);
            }
            catch (Exception ex)
            {
                _logger?.LogError(ex, "Store listener failed");
            }
        }
    }
}
