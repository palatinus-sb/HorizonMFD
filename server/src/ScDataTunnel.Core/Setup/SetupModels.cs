namespace ScDataTunnel.Core.Setup;

/// <summary>Status values of a <see cref="SetupCheck"/>, as written to JSON.</summary>
public static class CheckStatus
{
    public const string Ok = "ok";
    public const string Failed = "failed";

    /// <summary>Nothing is wrong yet; waiting for the user or the game (e.g. not launched, not spawned).</summary>
    public const string Waiting = "waiting";

    /// <summary>Can't be checked until an earlier check passes.</summary>
    public const string Skipped = "skipped";
}

/// <summary>A one-click fix for a failed check. The page asks with <see cref="Confirm"/> before applying it.</summary>
public sealed record SetupFix(string Id, string Label, string Confirm);

/// <param name="Manual">Steps to do the same by hand.</param>
public sealed record SetupCheck(string Id, string Status, string Title, string Detail, IReadOnlyList<string> Manual, SetupFix? Fix = null);

/// <param name="FirstProblem">Id of the first check that is failed or waiting, null when all pass.</param>
/// <param name="Supported">False on platforms the assistant can't check yet.</param>
public sealed record SetupReport(IReadOnlyList<SetupCheck> Checks, string? FirstProblem, bool Supported)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public SetupCheck? Problem => Checks.FirstOrDefault(c => c.Id == FirstProblem);
}

/// <summary>Result of <c>POST /setup/fixes/{id}</c>.</summary>
public sealed record SetupFixResult(bool Ok, string Message, SetupReport Report);
