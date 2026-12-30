using System.Text.RegularExpressions;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// Every contract the player holds. Goes by the ids the lines carry, not by their texts, so it works
/// in any language: the first notification about an unknown contract announces it, and the ones that
/// follow its end are about its outcome.
/// </summary>
public sealed partial class ContractTracker
{
    private sealed class Contract(string id)
    {
        public string Id { get; } = id;
        public string? Title;
        /// <summary>The telemetry's id for it, which the log only has where it marks an objective's place.</summary>
        public string DefinitionId = "";
        /// <summary>Announced in the current stay in the game.</summary>
        public bool Held;
        public int Order;
        public List<Objective> Objectives { get; } = [];

        public Objective Objective(string id)
        {
            var found = Objectives.Find(o => o.Id == id);
            if (found is null) Objectives.Add(found = new Objective(id));
            return found;
        }
    }

    private sealed class Objective(string id)
    {
        public string Id { get; } = id;
        /// <summary>Null until a notification names it; the hidden ones never get one.</summary>
        public string? Text;
        public ObjectiveState State = ObjectiveState.Open;
        public bool Withdrawn;
    }

    private readonly Dictionary<string, Contract> _contracts = [];
    private readonly HashSet<string> _ended = [];
    private int _announced;

    public void Reset()
    {
        _contracts.Clear();
        _ended.Clear();
        _announced = 0;
    }

    public void Read(LogLine line)
    {
        switch (line.Tag)
        {
            case LogTags.GameMode:
                // Joining announces the ones still held again.
                foreach (var contract in _contracts.Values) contract.Held = false;
                break;
            case LogTags.Notification when line.Notification is { MissionId: { } mission } notification && !_ended.Contains(mission):
                Notified(Of(mission), notification);
                break;
            case LogTags.ObjectiveUpserted when UpsertedRegex().Match(line.Body) is { Success: true } m && !_ended.Contains(m.Groups[1].Value):
                SetState(Of(m.Groups[1].Value).Objective(m.Groups[2].Value), m.Groups[3].Value);
                break;
            case LogTags.MissionMarker when MarkerRegex().Match(line.Body) is { Success: true } m && !_ended.Contains(m.Groups[1].Value):
                // Logged just before the contract is announced.
                Of(m.Groups[1].Value).DefinitionId = m.Groups[2].Value;
                break;
            case LogTags.EndMission or LogTags.MissionEnded when ContractEnd.Parse(line) is { } end:
                _ended.Add(end.MissionId);
                _contracts.Remove(end.MissionId);
                break;
        }
    }

    private Contract Of(string id)
    {
        if (!_contracts.TryGetValue(id, out var contract)) _contracts[id] = contract = new Contract(id);
        return contract;
    }

    private void Notified(Contract contract, LogNotification notification)
    {
        if (notification.ObjectiveId is { } id)
        {
            var objective = contract.Objective(id);
            // Which one it is stands only in the text; in other languages than English, the first
            // notification is about a new objective and the next about its end.
            var state = notification.Kind switch
            {
                "New Objective" => "INPROGRESS",
                "Objective Complete" => "COMPLETED",
                "Objective Withdrawn" => "WITHDRAWN",
                "Objective Failed" => "FAILED",
                _ => objective.Text is null ? "INPROGRESS" : "COMPLETED",
            };
            if (notification.Subject.Length > 0) objective.Text = notification.Subject;
            SetState(objective, state);
            return;
        }
        if (contract.Held || notification.Subject.Length == 0) return;
        contract.Title ??= notification.Subject;
        if (contract.Order == 0) contract.Order = ++_announced;
        contract.Held = true;
    }

    private static void SetState(Objective objective, string state)
    {
        objective.Withdrawn = state == "WITHDRAWN";
        objective.State = state switch
        {
            "COMPLETED" => ObjectiveState.Completed,
            "FAILED" => ObjectiveState.Failed,
            _ => ObjectiveState.Open,
        };
    }

    public LogContracts Current()
    {
        var result = new LogContracts();
        foreach (var contract in _contracts.Values.Where(c => c.Held).OrderByDescending(c => c.Order))
        {
            var entry = new LogContract { Id = contract.Id, Title = contract.Title, DefinitionId = contract.DefinitionId };
            entry.Objectives.AddRange(contract.Objectives
                .Where(o => o.Text is not null && !o.Withdrawn)
                .Select(o => new LogObjective { Id = o.Id, Text = o.Text, State = o.State }));
            entry.ObjectivesCompleted = entry.Objectives.Count(o => o.State == ObjectiveState.Completed);
            result.Contracts.Add(entry);
        }
        return result;
    }

    [GeneratedRegex(@"\bmission_id (\S+) - objective_id (\S+) - state MISSION_OBJECTIVE_STATE_(\w+)", RegexOptions.CultureInvariant)]
    private static partial Regex UpsertedRegex();

    /// <summary><c>Creating objective marker: missionId […], generator name […], contract […], contractDefinitionId[…], …</c></summary>
    [GeneratedRegex(@"\bmissionId \[([^\]]+)\].*?\bcontractDefinitionId ?\[([^\]]+)\]", RegexOptions.CultureInvariant)]
    private static partial Regex MarkerRegex();
}

public enum ContractOutcome { Completed, Failed, Abandoned, Ended }

/// <summary>A contract's end, which the game logs in two ways, often both.</summary>
public sealed partial record ContractEnd(string MissionId, ContractOutcome Outcome)
{
    public static ContractEnd? Parse(LogLine line)
    {
        var m = line.Tag switch
        {
            LogTags.EndMission => EndRegex().Match(line.Body),
            LogTags.MissionEnded => EndedRegex().Match(line.Body),
            _ => Match.Empty,
        };
        if (!m.Success) return null;
        return new ContractEnd(m.Groups[1].Value, m.Groups[2].Value.ToUpperInvariant() switch
        {
            "COMPLETE" or "COMPLETED" => ContractOutcome.Completed,
            "FAIL" or "FAILED" => ContractOutcome.Failed,
            "ABANDON" or "ABANDONED" => ContractOutcome.Abandoned,
            _ => ContractOutcome.Ended,
        });
    }

    [GeneratedRegex(@"\bMissionId\[([^\]]+)\].*?CompletionType\[(\w+)\]", RegexOptions.CultureInvariant)]
    private static partial Regex EndRegex();

    [GeneratedRegex(@"\bmission_id (\S+) - mission_state MISSION_STATE_(\w+)", RegexOptions.CultureInvariant)]
    private static partial Regex EndedRegex();
}
