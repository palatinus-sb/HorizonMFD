using System.Text.RegularExpressions;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// What happened to the player, the newest first. Only what is listed here gets in: the log's other
/// notifications name other players (party, friends, quantum travel), and those stay out.
/// </summary>
public sealed partial class ActivityTracker
{
    public const int MaxEvents = 50;

    private readonly LinkedList<LogEvent> _events = [];
    private readonly Dictionary<string, string> _titles = [];
    private readonly HashSet<string> _ended = [];
    private readonly Dictionary<string, string> _objectives = [];
    private readonly HashSet<string> _destroyed = [];
    private readonly HashSet<string> _routed = [];
    private string? _playerId;

    public void Reset()
    {
        _events.Clear();
        _titles.Clear();
        _ended.Clear();
        _objectives.Clear();
        _destroyed.Clear();
        _routed.Clear();
        _playerId = null;
    }

    public void Read(LogLine line, ItemNames names)
    {
        switch (line.Tag)
        {
            case LogTags.Character when CharacterRegex().Match(line.Body) is { Success: true } m:
                _playerId = m.Groups[1].Value;
                break;
            case LogTags.Notification when line.Notification is { } notification:
                Notified(line.At, notification);
                break;
            case LogTags.EndMission or LogTags.MissionEnded when ContractEnd.Parse(line) is { } end && _ended.Add(end.MissionId):
                if (!_titles.TryGetValue(end.MissionId, out var title)) break;
                var (outcome, tone) = end.Outcome switch
                {
                    ContractOutcome.Completed => ("complete", LogEventTone.Unspecified),
                    ContractOutcome.Failed => ("failed", LogEventTone.Bad),
                    ContractOutcome.Abandoned => ("abandoned", LogEventTone.Caution),
                    _ => ("ended", LogEventTone.Caution),
                };
                Add(line.At, LogEventType.Contract, $"Contract {outcome}: {title}", tone);
                break;
            case LogTags.VehicleDestroyed when DestroyedRegex().Match(line.Body) is { Success: true } m:
                Destroyed(line.At, m, names);
                break;
            case LogTags.QuantumTarget when ShipRegex().Match(line.Body) is { Success: true } m:
                _routed.Add(m.Groups[2].Value);
                break;
            // Ships near the player are logged too: only one the player has set a course in counts.
            case LogTags.QuantumArrived when ShipRegex().Match(line.Body) is { Success: true } m && _routed.Contains(m.Groups[2].Value):
                Add(line.At, LogEventType.QuantumTravel, $"Quantum travel complete: {names.Vehicle(m.Groups[1].Value)}");
                break;
        }
    }

    private void Notified(DateTimeOffset at, LogNotification notification)
    {
        if (notification.MissionId is { } mission)
        {
            if (_ended.Contains(mission)) return;
            if (notification.ObjectiveId is { } objective) Objective(at, objective, notification);
            // Joining announces the contracts still held again.
            else if (notification.Subject.Length > 0 && _titles.TryAdd(mission, notification.Subject))
            {
                Add(at, LogEventType.Contract, $"Contract accepted: {notification.Subject}");
            }
            return;
        }
        if (InjuryTracker.Parse(notification) is { } injury)
        {
            var tone = injury.Severity switch
            {
                InjurySeverity.Severe => LogEventTone.Bad,
                InjurySeverity.Moderate => LogEventTone.Caution,
                _ => LogEventTone.Unspecified,
            };
            var part = SpaceRegex().Replace(injury.BodyPart.ToString(), " $1").ToLowerInvariant();
            Add(at, LogEventType.Injury, $"{injury.Severity} injury: {part}, tier {injury.Tier}", tone);
        }
        else if (notification.Kind == "Received Blueprint")
        {
            Add(at, LogEventType.Blueprint, $"Blueprint received: {notification.Subject}");
        }
        else if (notification.Text == "Hangar Request Completed")
        {
            Add(at, LogEventType.Hangar, "Hangar request completed");
        }
        else if (ZoneRegex().Match(notification.Text) is { Success: true } zone)
        {
            Add(at, LogEventType.Zone, $"{zone.Groups[1].Value} {zone.Groups[2].Value.ToLowerInvariant()}");
        }
        else if (JurisdictionRegex().Match(notification.Text) is { Success: true } jurisdiction)
        {
            Add(at, LogEventType.Jurisdiction, $"Entered {jurisdiction.Groups[1].Value} jurisdiction");
        }
    }

    private void Objective(DateTimeOffset at, string id, LogNotification notification)
    {
        var known = _objectives.TryGetValue(id, out var last);
        var what = notification.Kind switch
        {
            "New Objective" => "New objective",
            "Objective Complete" => "Objective complete",
            "Objective Withdrawn" => "Objective withdrawn",
            "Objective Failed" => "Objective failed",
            _ => known ? "Objective complete" : "New objective",
        };
        // Joining announces the open ones again.
        if (notification.Subject.Length == 0 || last == what) return;
        _objectives[id] = what;
        Add(at, LogEventType.Objective, $"{what}: {notification.Subject}", what.EndsWith("failed", StringComparison.Ordinal) ? LogEventTone.Bad : LogEventTone.Unspecified);
    }

    private void Destroyed(DateTimeOffset at, Match m, ItemNames names)
    {
        if (_playerId is not { } me) return;
        var mine = m.Groups[3].Value == me || m.Groups[4].Value == me;
        if (!mine && m.Groups[5].Value != me) return;
        // A wreck is logged again as it falls apart.
        if (!_destroyed.Add(m.Groups[1].Value)) return;
        var name = names.Vehicle(m.Groups[2].Value);
        Add(at, LogEventType.VehicleDestroyed, mine ? $"Lost: {name}" : $"Destroyed: {name}", mine ? LogEventTone.Bad : LogEventTone.Unspecified);
    }

    private void Add(DateTimeOffset at, LogEventType type, string text, LogEventTone tone = LogEventTone.Unspecified)
    {
        _events.AddFirst(new LogEvent { AtUnixMs = at.ToUnixTimeMilliseconds(), Type = type, Text = text, Tone = tone });
        if (_events.Count > MaxEvents) _events.RemoveLast();
    }

    public LogActivity Current()
    {
        var result = new LogActivity();
        result.Events.AddRange(_events);
        return result;
    }

    [GeneratedRegex(@"\bgeid (\d+) - ", RegexOptions.CultureInvariant)]
    private static partial Regex CharacterRegex();

    /// <summary>
    /// <c>Vehicle 'name' [id] class 'VNCL_Blade' (owner player [0], driver [0]) destroyed: … killer 'name' [id] …</c>.
    /// The names in it can be other players'; only the ids are used.
    /// </summary>
    [GeneratedRegex(@"^Vehicle '[^']*' \[(\d+)\] class '([^']+)' \(owner player \[(\d+)\], driver \[(\d+)\]\) destroyed: .*? killer '.*?' \[(\d+)\]", RegexOptions.CultureInvariant)]
    private static partial Regex DestroyedRegex();

    /// <summary><c>[ItemNavigation][CL][123] | NOT AUTH | RSI_Aurora_MR_456[456]|CSCItemNavigation::…</c></summary>
    [GeneratedRegex(@"\| (\w+)_(\d+)\[\2\]\|", RegexOptions.CultureInvariant)]
    private static partial Regex ShipRegex();

    [GeneratedRegex(@"^(Entering|Entered|Leaving|Exited) (Armistice Zone|Monitored Space|Private Property)\b", RegexOptions.CultureInvariant)]
    private static partial Regex ZoneRegex();

    [GeneratedRegex(@"^Entered (.{1,60}) Jurisdiction$", RegexOptions.CultureInvariant)]
    private static partial Regex JurisdictionRegex();

    [GeneratedRegex(@"(?<=[a-z])([A-Z])", RegexOptions.CultureInvariant)]
    private static partial Regex SpaceRegex();
}
