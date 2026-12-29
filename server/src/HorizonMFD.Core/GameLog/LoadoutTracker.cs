using System.Text.RegularExpressions;

namespace HorizonMFD.Core.GameLog;

/// <summary>
/// What the player wears and carries, from the lines the game logs when an item is attached. All
/// gear is logged on spawning, then each change. Taking something off isn't logged: an item leaves
/// its slot when it shows up elsewhere, another takes the slot, or it is put in a container.
/// </summary>
public sealed partial class LoadoutTracker
{
    /// <summary>An item's parts are logged right after it, with nearly the same time.</summary>
    internal static readonly TimeSpan SameBatch = TimeSpan.FromMilliseconds(50);

    private const string RightHand = "weapon_attach_hand_right";
    private const string LeftHand = "weapon_attach_hand_left";
    private const string HelmetHook = "helmethook_attach";

    private sealed record Item(string Id, string Class);

    /// <summary>Weapons and tools keep their slot while they are in the hand.</summary>
    private readonly Dictionary<string, Item> _slots = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>The parts on an item (by its id), by their port.</summary>
    private readonly Dictionary<string, SortedDictionary<string, Item>> _parts = [];

    private (string Id, DateTimeOffset At)? _lastHolder;
    private bool _inMenu;

    public void Reset()
    {
        Clear();
        _inMenu = false;
    }

    private void Clear()
    {
        _slots.Clear();
        _parts.Clear();
        _lastHolder = null;
    }

    public void Read(LogLine line)
    {
        switch (line.Tag)
        {
            case LogTags.GameMode when line.Body.StartsWith("Frontend_Main", StringComparison.Ordinal):
                // The menu shows a character in default gear.
                _inMenu = true;
                Clear();
                break;
            case LogTags.GameMode:
                _inMenu = false;
                break;
            case LogTags.Connected when !line.Body.Contains("remoteAddr=<local>", StringComparison.Ordinal):
                _inMenu = false;
                break;
            case LogTags.StoreItem when StoreRegex().Match(line.Body) is { Success: true } store:
                Remove(store.Groups[1].Value);
                break;
            case LogTags.Attachment when !_inMenu && AttachmentRegex().Match(line.Body) is { Success: true } m:
                // "local" is only shown, e.g. while looking at it in the inventory.
                if (m.Groups[3].Value == "local") break;
                Attach(line.At, new Item(m.Groups[2].Value, m.Groups[1].Value), m.Groups[4].Value);
                break;
        }
    }

    private void Attach(DateTimeOffset at, Item item, string port)
    {
        if (port.Equals(BodyPort, StringComparison.OrdinalIgnoreCase))
        {
            Clear();
            return;
        }
        switch (KindOf(port, item.Class))
        {
            case PortKind.Hand:
                // Whatever was in this hand and not put back first was dropped.
                if (_slots.GetValueOrDefault(port) is { } dropped && dropped.Id != item.Id) Remove(dropped.Id);
                if (!IsHome(item.Id)) Detach(item.Id);
                else ClearHands(item.Id);
                _slots[port] = item;
                _lastHolder = (item.Id, at);
                break;
            case PortKind.Holder:
                Detach(item.Id);
                Put(port, item);
                _lastHolder = (item.Id, at);
                break;
            case PortKind.Slot:
                Detach(item.Id);
                Put(port, item);
                break;
            case PortKind.Part:
                var holder = _lastHolder is { } last && at - last.At <= SameBatch ? last.Id : InHand?.Id;
                Detach(item.Id);
                if (holder is null || holder == item.Id) break;
                if (!_parts.TryGetValue(holder, out var parts)) _parts[holder] = parts = new(StringComparer.OrdinalIgnoreCase);
                parts[port] = item;
                break;
        }
    }

    internal const string BodyPort = "Body_ItemPort";

    private enum PortKind { Ignored, Hand, Holder, Slot, Part }

    private static PortKind KindOf(string port, string itemClass)
    {
        port = port.ToLowerInvariant();
        if (port is RightHand or LeftHand) return PortKind.Hand;
        // Other things can hang there too.
        if (port == HelmetHook) return itemClass.Contains("helmet", StringComparison.OrdinalIgnoreCase) ? PortKind.Slot : PortKind.Ignored;
        if (port is "armor_helmet" or "armor_torso" or "armor_arms" or "armor_legs" or "armor_undersuit" or "backpack") return PortKind.Slot;
        if (IsWeapon(port) || IsUtility(port)) return PortKind.Holder;
        if (port.EndsWith("_itemport", StringComparison.Ordinal) || port.Contains("mobiglas", StringComparison.Ordinal)) return PortKind.Ignored;
        // magazine_attach is the loaded one, magazine_attach_2 a spare in a pouch.
        if (SupplyRegex().IsMatch(port)) return PortKind.Slot;
        return port.EndsWith("_attach", StringComparison.Ordinal) ? PortKind.Part : PortKind.Ignored;
    }

    private static bool IsWeapon(string port) => port.StartsWith("wep_", StringComparison.OrdinalIgnoreCase);

    private static bool IsUtility(string port) => port.StartsWith("utility_attach", StringComparison.OrdinalIgnoreCase);

    private Item? InHand => _slots.GetValueOrDefault(RightHand) ?? _slots.GetValueOrDefault(LeftHand);

    private bool IsHome(string id) => _slots.Any(s => s.Value.Id == id && (IsWeapon(s.Key) || IsUtility(s.Key)));

    /// <summary>Puts an item in a slot; what was there is gone.</summary>
    private void Put(string port, Item item)
    {
        if (_slots.GetValueOrDefault(port) is { } old && old.Id != item.Id)
        {
            _slots.Remove(port);
            if (!_slots.Values.Any(i => i.Id == old.Id)) _parts.Remove(old.Id);
        }
        _slots[port] = item;
    }

    private void ClearHands(string id)
    {
        foreach (var hand in new[] { RightHand, LeftHand })
        {
            if (_slots.GetValueOrDefault(hand)?.Id == id) _slots.Remove(hand);
        }
    }

    /// <summary>Takes an item out of wherever it was, with its own parts still on it.</summary>
    private void Detach(string id)
    {
        foreach (var port in _slots.Where(s => s.Value.Id == id).Select(s => s.Key).ToArray()) _slots.Remove(port);
        foreach (var parts in _parts.Values)
        {
            foreach (var port in parts.Where(p => p.Value.Id == id).Select(p => p.Key).ToArray()) parts.Remove(port);
        }
    }

    private void Remove(string id)
    {
        Detach(id);
        _parts.Remove(id);
    }

    public LogLoadout Current(ItemNames names)
    {
        var loadout = new LogLoadout
        {
            Torso = Armor("Armor_Torso"),
            Arms = Armor("Armor_Arms"),
            Legs = Armor("Armor_Legs"),
            Undersuit = Armor("Armor_Undersuit"),
            Backpack = Armor("backpack"),
            Helmet = Armor("Armor_Helmet") ?? Armor(HelmetHook, stowed: true),
        };
        // On its way between head and belt.
        if (loadout.Helmet is null && _slots.GetValueOrDefault(LeftHand) is { } held && held.Class.Contains("helmet", StringComparison.OrdinalIgnoreCase))
        {
            loadout.Helmet = Armor(LeftHand, stowed: true);
        }
        if (InHand is { } hand) loadout.InHand = Named(hand);
        loadout.Weapons.AddRange(Holders(IsWeapon));
        loadout.Utilities.AddRange(Holders(IsUtility));
        loadout.Supplies.AddRange(_slots
            .Where(s => SupplyRegex().IsMatch(s.Key) && !IsUtility(s.Key))
            .GroupBy(s => s.Value.Class, StringComparer.OrdinalIgnoreCase)
            .Select(g => new LogSupply { Class = g.Key, Name = names.Item(g.Key), Count = g.Count() })
            .OrderByDescending(s => s.Count).ThenBy(s => s.Name, StringComparer.Ordinal));
        return loadout;

        LogArmor? Armor(string port, bool stowed = false) => _slots.GetValueOrDefault(port) is { } item
            ? new LogArmor { Class = item.Class, Name = names.Item(item.Class), Weight = names.Weight(item.Class), Stowed = stowed }
            : null;

        LogItem Named(Item item) => new() { Class = item.Class, Name = names.Item(item.Class) };

        // wep_sidearm sorts before wep_stocked_2; the long guns come first.
        IEnumerable<LogWeapon> Holders(Func<string, bool> isPort) => _slots
            .Where(s => isPort(s.Key))
            .OrderBy(s => s.Key.Contains("sidearm", StringComparison.OrdinalIgnoreCase)).ThenBy(s => s.Key, StringComparer.OrdinalIgnoreCase)
            .Select(s =>
            {
                var weapon = new LogWeapon { Class = s.Value.Class, Name = names.Item(s.Value.Class), InHand = InHand?.Id == s.Value.Id };
                if (_parts.TryGetValue(s.Value.Id, out var parts)) weapon.Parts.AddRange(parts.Values.Select(Named));
                return weapon;
            });
    }

    /// <summary><c>Player[…] Attachment[name_id, class, id] Status[persistent] Port[wep_sidearm] …</c></summary>
    [GeneratedRegex(@"\bAttachment\[[^,\]]*, ([^,\]]+), (\d+)\] Status\[(\w+)\] Port\[([^\]]+)\]", RegexOptions.CultureInvariant)]
    private static partial Regex AttachmentRegex();

    /// <summary><c>Request[131] store 'name_id' [id] by …</c></summary>
    [GeneratedRegex(@"\bstore '[^']*' \[(\d+)\]", RegexOptions.CultureInvariant)]
    private static partial Regex StoreRegex();

    [GeneratedRegex(@"^\w+_attach_\d+$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex SupplyRegex();
}
