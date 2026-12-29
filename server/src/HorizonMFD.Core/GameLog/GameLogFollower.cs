using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Store;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// Follows the running game's log and puts what it says into the store, as sections next to the
/// telemetry's. A session is always read from its start, so the app can be started later than the
/// game. After the game exits the sections stay until the next session, like the telemetry's.
/// </summary>
public sealed class GameLogFollower(GameMonitor game, TelemetryStore store, ILogger<GameLogFollower>? logger = null) : BackgroundService
{
    public static readonly TimeSpan PollInterval = TimeSpan.FromMilliseconds(250);

    /// <summary>The sections, in <c>GameLogSections</c>'s order.</summary>
    public static readonly IReadOnlyList<string> SectionNames =
        LogSections.Fields.InDeclarationOrder().Select(f => f.Name).ToArray();

    internal static MessageDescriptor LogSections => GameLogSections.Descriptor;

    private const int ChunkBytes = 1024 * 1024;

    private readonly LogLineReader _reader = new();
    private readonly LoadoutTracker _loadout = new();
    private readonly ContractTracker _contracts = new();
    private readonly InjuryTracker _injuries = new();
    private readonly ActivityTracker _activity = new();
    private readonly Dictionary<string, IMessage> _published = [];
    private readonly HashSet<string> _failedTags = [];

    private (string Dir, DateTimeOffset StartedAt)? _session;
    private LogTail? _tail;
    private ItemNames _names = ItemNames.None;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(PollInterval);
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    Poll(stoppingToken);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // The telemetry works without the log, and the next poll tries again.
                    logger?.LogDebug(ex, "[log] reading Game.log failed");
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Shutting down.
        }
    }

    /// <summary>Reads everything new, then publishes what changed.</summary>
    internal void Poll(CancellationToken ct = default)
    {
        var state = game.Current;
        if (state is not { Running: not null, Active: { } active, Session: { } session }) return;
        if (_session != (active.Dir, session.StartedAt)) Start(active.Dir, session.StartedAt);

        while (true)
        {
            ct.ThrowIfCancellationRequested();
            var (data, restarted) = _tail!.Read(ChunkBytes);
            if (restarted) ResetTrackers();
            if (data.Length == 0) break;
            foreach (var line in _reader.Read(data)) Read(line);
        }
        if (MaxHealth() is { } health) _injuries.SetMaxHealth(health.Max, health.At);
        Publish();
    }

    private void Start(string dir, DateTimeOffset startedAt)
    {
        _names = ItemNames.Load(dir);
        _tail = new LogTail(Path.Combine(dir, GameLogHeader.FileName));
        ResetTrackers();
        _session = (dir, startedAt);
    }

    private void ResetTrackers()
    {
        _reader.Reset();
        _loadout.Reset();
        _contracts.Reset();
        _injuries.Reset();
        _activity.Reset();
    }

    private void Read(LogLine line)
    {
        try
        {
            _loadout.Read(line);
            _contracts.Read(line);
            _injuries.Read(line);
            _activity.Read(line, _names);
        }
        catch (Exception ex)
        {
            // A line the game writes differently than expected: the others still count.
            if (_failedTags.Add(line.Tag)) logger?.LogWarning(ex, "[log] a <{Tag}> line of Game.log couldn't be read", line.Tag);
        }
    }

    /// <summary>The telemetry's maximum health; null while there is none.</summary>
    private (double Max, DateTimeOffset At)? MaxHealth() =>
        store.GetSection("actor") is { Data: { } data, UpdatedAt: { } at }
        && Property(data, "vitals") is { } vitals && Property(vitals, "health") is { } health && Property(health, "max") is { ValueKind: JsonValueKind.Number } max
            ? (max.GetDouble(), at)
            : null;

    private static JsonElement? Property(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value) ? value : null;

    private void Publish()
    {
        Publish("log_loadout", _loadout.Current(_names));
        Publish("log_contracts", _contracts.Current());
        Publish("log_injuries", _injuries.Current());
        Publish("log_activity", _activity.Current());
    }

    private void Publish(string section, IMessage message)
    {
        if (_published.TryGetValue(section, out var last) && last.Equals(message)) return;
        _published[section] = message;
        store.SetLogSection(section, JsonText.ToElement(JsonText.Formatter.Format(message)));
    }
}
