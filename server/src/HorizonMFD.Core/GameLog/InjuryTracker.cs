using System.Globalization;
using System.Text.RegularExpressions;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// The player's injuries. The log tells when one happens, but not when it is healed: an injury
/// lowers the maximum health, so they all count as healed once that is full again.
/// </summary>
public sealed partial class InjuryTracker
{
    /// <summary>The maximum health of an uninjured character.</summary>
    public const double FullHealth = 100;

    /// <summary>The log line and the lower maximum may not arrive together: a reading this soon after an injury doesn't count.</summary>
    internal static readonly TimeSpan Settle = TimeSpan.FromSeconds(5);

    private readonly Dictionary<BodyPart, LogInjury> _injuries = [];
    private DateTimeOffset _latest;

    public void Reset() => _injuries.Clear();

    public void Read(LogLine line)
    {
        if (line.Tag == LogTags.Attachment && line.Body.Contains($"Port[{LoadoutTracker.BodyPort}]", StringComparison.Ordinal))
        {
            _injuries.Clear();
        }
        else if (line.Notification is { } notification && Parse(notification) is { } injury)
        {
            _injuries[injury.BodyPart] = injury;
            _latest = line.At;
        }
    }

    /// <summary>The telemetry's maximum health, and when it was received.</summary>
    public void SetMaxHealth(double max, DateTimeOffset at)
    {
        // A gauge is a float: 100 may come as 99.99999.
        if (max >= FullHealth - 0.01 && at - _latest >= Settle) _injuries.Clear();
    }

    public LogInjuries Current()
    {
        var result = new LogInjuries();
        result.Injuries.AddRange(_injuries.Values.OrderByDescending(i => i.Severity).ThenBy(i => i.BodyPart).Select(i => i.Clone()));
        return result;
    }

    /// <summary>"Minor Injury Detected - Left arm - Tier 3 Treatment Required"; null for any other notification.</summary>
    internal static LogInjury? Parse(LogNotification notification)
    {
        var m = InjuryRegex().Match(notification.Text);
        if (!m.Success) return null;
        var part = m.Groups[2].Value.ToUpperInvariant() switch
        {
            "HEAD" => BodyPart.Head,
            "TORSO" => BodyPart.Torso,
            "LEFT ARM" => BodyPart.LeftArm,
            "RIGHT ARM" => BodyPart.RightArm,
            "LEFT LEG" => BodyPart.LeftLeg,
            "RIGHT LEG" => BodyPart.RightLeg,
            _ => BodyPart.Unspecified,
        };
        if (part == BodyPart.Unspecified) return null;
        return new LogInjury
        {
            BodyPart = part,
            Severity = Enum.Parse<InjurySeverity>(m.Groups[1].Value, ignoreCase: true),
            Tier = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture),
        };
    }

    [GeneratedRegex(@"^(Minor|Moderate|Severe) Injury Detected - ([A-Za-z ]+?) - Tier (\d) Treatment Required", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex InjuryRegex();
}
