using System.Globalization;

namespace HorizonMFD.Core.Setup;

/// <summary>Windows Firewall profiles, with the values of <c>NET_FW_PROFILE_TYPE2</c>.</summary>
[Flags]
public enum FirewallProfiles
{
    None = 0,
    Domain = 1,
    Private = 2,
    Public = 4,
}

/// <summary>An inbound firewall rule that applies to the app, or to its port.</summary>
public sealed record FirewallRule(string Name, bool Enabled, bool Allow, FirewallProfiles Profiles);

/// <summary>What the firewall check needs: whether the firewall is on for private networks, and the rules for the app.</summary>
public sealed record FirewallState(bool PrivateEnabled, IReadOnlyList<FirewallRule> Rules);

/// <summary>What the firewall must let in: the app's exe and its HTTP port. <see cref="LanEnabled"/> is false when the server only listens on this PC.</summary>
public sealed record FirewallTarget(string? ExePath, int Port, bool LanEnabled);

/// <summary>Helpers for reading rules: which ones apply to the app, and what they add up to.</summary>
public static class Firewall
{
    public const string RuleName = "HorizonMFD";

    /// <summary>
    /// The programs the commands need, by full path: they run with admin rights, so nothing named the
    /// same in another folder may run instead. System32's path has no spaces, so it needs no quotes.
    /// </summary>
    public static readonly string Cmd = Path.Combine(Environment.SystemDirectory, "cmd.exe");

    private static readonly string Netsh = Path.Combine(Environment.SystemDirectory, "netsh.exe");

    /// <summary>
    /// Whether a rule with these fields applies to the app: inbound TCP (or any protocol), and either
    /// for the app's exe, or for no program with the port named explicitly (a <c>*</c> port is
    /// someone else's broad rule, not one for this app).
    /// </summary>
    public static bool Applies(string? ruleProgram, string? localPorts, int protocol, string exePath, int port)
    {
        const int tcp = 6, any = 256;
        if (protocol is not (tcp or any)) return false;
        if (!string.IsNullOrWhiteSpace(ruleProgram))
        {
            return string.Equals(Path.GetFullPath(Environment.ExpandEnvironmentVariables(ruleProgram.Trim())), Path.GetFullPath(exePath), StringComparison.OrdinalIgnoreCase);
        }
        return CoversPort(localPorts, port);
    }

    /// <summary>A port list like <c>3000</c>, <c>80,443</c> or <c>3000-3010</c>; <c>*</c> never counts.</summary>
    internal static bool CoversPort(string? localPorts, int port)
    {
        if (string.IsNullOrWhiteSpace(localPorts)) return false;
        foreach (var part in localPorts.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            var dash = part.IndexOf('-');
            if (dash < 0)
            {
                if (int.TryParse(part, NumberStyles.None, CultureInfo.InvariantCulture, out var single) && single == port) return true;
                continue;
            }
            if (int.TryParse(part[..dash], NumberStyles.None, CultureInfo.InvariantCulture, out var from)
                && int.TryParse(part[(dash + 1)..], NumberStyles.None, CultureInfo.InvariantCulture, out var to)
                && port >= from && port <= to)
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// The <c>netsh</c> commands that remove the app's rules (uninstall): by name, and any for its exe,
    /// including the block rule Windows adds when its own prompt is cancelled. <c>/d</c>: without the
    /// user's cmd AutoRun commands.
    /// </summary>
    public static string RemoveCommand(string exePath) =>
        $"/d /c {Netsh} advfirewall firewall delete rule name=\"{RuleName}\" >nul" +
        $" & {Netsh} advfirewall firewall delete rule name=all program=\"{exePath}\" >nul";

    /// <summary>
    /// The <c>netsh</c> commands the fix runs elevated. The delete also removes the block rule Windows
    /// adds when its own prompt is cancelled: a block rule beats any allow rule.
    /// </summary>
    public static string FixCommand(string exePath, int port) =>
        RemoveCommand(exePath) +
        $" & {Netsh} advfirewall firewall add rule name=\"{RuleName}\" dir=in action=allow program=\"{exePath}\" protocol=TCP localport={port.ToString(CultureInfo.InvariantCulture)} profile=private";
}
