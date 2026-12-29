using System.Globalization;
using System.Text.RegularExpressions;
using HorizonMFD.Core.Game;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// Names for the classes the log gives. From the game's language file when a language pack put one
/// on disk (the game's own is inside its data archive), else made from the class.
/// </summary>
public sealed partial class ItemNames
{
    public static readonly ItemNames None = new([], [], []);

    private readonly Dictionary<string, string> _items;
    private readonly Dictionary<string, string> _vehicles;
    private readonly Dictionary<string, ArmorWeight> _weights;

    private ItemNames(Dictionary<string, string> items, Dictionary<string, string> vehicles, Dictionary<string, ArmorWeight> weights)
    {
        _items = items;
        _vehicles = vehicles;
        _weights = weights;
    }

    /// <summary>Reads <c>Data\Localization\&lt;g_language&gt;\global.ini</c> of the channel; <see cref="None"/> without one.</summary>
    public static ItemNames Load(string channelDir)
    {
        try
        {
            var language = UserCfg.Find(channelDir) is { } cfg ? UserCfg.LastValue(BuildManifest.ReadShared(cfg), "g_language") : null;
            var folder = Path.Combine(channelDir, "Data", "Localization");
            // The value comes from a file: it only picks a folder in there.
            var name = Path.GetFileName(language?.Trim('"')) is { Length: > 0 } set ? set : "english";
            var path = Path.Combine(folder, name, "global.ini");
            if (!File.Exists(path)) return None;
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream);
            return Parse(reader);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return None;
        }
    }

    internal static ItemNames Parse(TextReader reader)
    {
        var items = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var vehicles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var weights = new Dictionary<string, ArmorWeight>(StringComparer.OrdinalIgnoreCase);
        while (reader.ReadLine() is { } line)
        {
            if (KeyAfter(line, "item_name") is { } item) AddName(items, item);
            else if (KeyAfter(line, "vehicle_name") is { } vehicle) AddName(vehicles, vehicle);
            else if (KeyAfter(line, "item_desc") is { } desc && TypeRegex().Match(desc.Value) is { Success: true } type)
            {
                weights[desc.Key] = type.Groups[1].Value.ToUpperInvariant() switch
                {
                    "LIGHT" => ArmorWeight.Light,
                    "MEDIUM" => ArmorWeight.Medium,
                    _ => ArmorWeight.Heavy,
                };
            }
        }
        return new ItemNames(items, vehicles, weights);
    }

    /// <summary>Keys come as <c>item_Namegrin_tractor_01</c>, <c>item_Name_…</c> and with a <c>,P</c> at the end.</summary>
    private static (string Key, string Value)? KeyAfter(string line, string prefix)
    {
        if (!line.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return null;
        var equals = line.IndexOf('=');
        if (equals < 0) return null;
        var key = line[prefix.Length..equals];
        var comma = key.IndexOf(',');
        if (comma >= 0) key = key[..comma];
        return (key.Trim().TrimStart('_'), line[(equals + 1)..].Trim());
    }

    private static void AddName(Dictionary<string, string> names, (string Key, string Value) entry)
    {
        // "@…" is a key the game didn't resolve either.
        if (entry.Key.Length > 0 && entry.Value.Length > 0 && entry.Value[0] != '@') names[entry.Key] = entry.Value;
    }

    public string Item(string itemClass)
    {
        if (_items.TryGetValue(itemClass, out var name)) return name;
        var plain = TintRegex().Replace(itemClass, "");
        return plain != itemClass && _items.TryGetValue(plain, out name) ? name : FromClass(itemClass);
    }

    /// <summary>A ship by its class, e.g. <c>VNCL_Blade_PU_AI_VAN</c>: the longest beginning that has a name.</summary>
    public string Vehicle(string vehicleClass)
    {
        for (var key = vehicleClass; key.Contains('_'); key = key[..key.LastIndexOf('_')])
        {
            if (_vehicles.TryGetValue(key, out var name)) return name;
        }
        return FromClass(NpcRegex().Replace(vehicleClass, ""));
    }

    /// <summary>What the description says ("Item Type: Heavy Armor"), else what the class says.</summary>
    public ArmorWeight Weight(string itemClass)
    {
        if (_weights.TryGetValue(itemClass, out var weight)) return weight;
        foreach (var part in itemClass.Split('_'))
        {
            switch (part.ToLowerInvariant())
            {
                case "light": return ArmorWeight.Light;
                case "medium": return ArmorWeight.Medium;
                case "heavy" or "superheavy": return ArmorWeight.Heavy;
            }
        }
        return ArmorWeight.Unspecified;
    }

    /// <summary><c>cds_armor_medium_helmet_01_01_01</c> → "CDS Armor Medium Helmet": without numbers and tints, the maker's code in capitals.</summary>
    internal static string FromClass(string itemClass)
    {
        var parts = itemClass.Split('_', StringSplitOptions.RemoveEmptyEntries)
            .Where(p => !p.All(char.IsAsciiDigit) && !TintPartRegex().IsMatch(p))
            .ToArray();
        if (parts.Length == 0) return itemClass;
        for (var i = 0; i < parts.Length; i++)
        {
            parts[i] = i == 0 && parts.Length > 1 && parts[i].Length <= 4
                ? parts[i].ToUpperInvariant()
                : char.ToUpper(parts[i][0], CultureInfo.InvariantCulture) + parts[i][1..];
        }
        return string.Join(' ', parts);
    }

    [GeneratedRegex(@"^Item Type:\s*(?:Super\s+)?(Light|Medium|Heavy)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TypeRegex();

    [GeneratedRegex(@"_tint\d+$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TintRegex();

    [GeneratedRegex(@"^tint\d+$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TintPartRegex();

    /// <summary>What the game adds to the class of a ship flown by an NPC.</summary>
    [GeneratedRegex(@"_(?:PU|AI|EA|Unmanned)(?:_.*)?$", RegexOptions.CultureInvariant)]
    private static partial Regex NpcRegex();
}
