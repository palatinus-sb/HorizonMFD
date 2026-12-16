namespace ScDataTunnel.Core.Protos;

/// <summary>Which protos decode a channel's telemetry (<c>protoSources</c> in the settings).</summary>
public enum ProtoSourceMode
{
    /// <summary>The running game (reflection), else the cache, else the exe, else the bundled protos.</summary>
    Auto,

    /// <summary>Only the running game (reflection); the bundled protos until it answers, or if it doesn't.</summary>
    Reflection,

    /// <summary>Only the game's exe (the cache, else extraction); the bundled protos if that fails.</summary>
    Exe,

    /// <summary>Only the protos bundled with the app.</summary>
    Bundled,
}

/// <summary>
/// Channel → mode name, as in <c>settings.json</c>. Channel names are compared case-insensitively,
/// and two maps with the same entries are equal, so <see cref="Settings.AppSettings"/> compares by value.
/// </summary>
public sealed class ProtoSourceMap : Dictionary<string, string>, IEquatable<ProtoSourceMap>
{
    public ProtoSourceMap() : base(StringComparer.OrdinalIgnoreCase) { }

    public ProtoSourceMap(IEnumerable<KeyValuePair<string, string>> entries) : base(StringComparer.OrdinalIgnoreCase)
    {
        foreach (var (key, value) in entries) this[key] = value;
    }

    public bool Equals(ProtoSourceMap? other) =>
        other is not null && Count == other.Count && this.All(kv => other.TryGetValue(kv.Key, out var v) && string.Equals(v, kv.Value, StringComparison.OrdinalIgnoreCase));

    public override bool Equals(object? obj) => Equals(obj as ProtoSourceMap);

    public override int GetHashCode() => Count;
}

public static class ProtoSourceModes
{
    /// <summary>The names used in <c>settings.json</c> and by the settings page.</summary>
    public static readonly IReadOnlyList<string> Names = ["auto", "reflection", "exe", "bundled"];

    public static string Name(this ProtoSourceMode mode) => Names[(int)mode];

    public static bool TryParse(string? name, out ProtoSourceMode mode)
    {
        for (var i = 0; i < Names.Count; i++)
        {
            if (string.Equals(Names[i], name?.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                mode = (ProtoSourceMode)i;
                return true;
            }
        }
        mode = ProtoSourceMode.Auto;
        return false;
    }

    /// <summary>A channel's mode in a <c>protoSources</c> map (channel names compared case-insensitively); Auto when unset.</summary>
    public static ProtoSourceMode For(IReadOnlyDictionary<string, string>? sources, string channel)
    {
        if (sources is null) return ProtoSourceMode.Auto;
        foreach (var (key, value) in sources)
        {
            if (string.Equals(key, channel, StringComparison.OrdinalIgnoreCase)) return TryParse(value, out var mode) ? mode : ProtoSourceMode.Auto;
        }
        return ProtoSourceMode.Auto;
    }
}
