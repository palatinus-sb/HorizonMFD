namespace ScDataTunnel.Core.Pairing;

/// <summary>A readable default name for a device that pairs, from its User-Agent.</summary>
public static class DeviceNames
{
    public static string FromUserAgent(string? userAgent)
    {
        var ua = userAgent ?? "";
        bool Has(string text) => ua.Contains(text, StringComparison.OrdinalIgnoreCase);
        // Order matters: iPad and Android UAs also mention other platforms ("like Mac OS X", "Linux").
        if (Has("iPhone")) return "iPhone";
        if (Has("iPad")) return "iPad";
        if (Has("Android")) return Has("Mobile") ? "Android phone" : "Android tablet";
        if (Has("Windows")) return "Windows PC";
        if (Has("Macintosh") || Has("Mac OS")) return "Mac";
        if (Has("CrOS")) return "Chromebook";
        if (Has("Linux")) return "Linux PC";
        return "Device";
    }
}
