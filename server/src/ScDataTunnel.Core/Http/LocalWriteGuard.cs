using System.Net;
using Microsoft.AspNetCore.Http;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Decides who may call the endpoints that change the PC (the setup fixes). Reads are open with
/// CORS <c>*</c>, so without this any website open in a browser could send a plain cross-site form
/// POST and change the registry or <c>user.cfg</c>. A write must:
/// <list type="bullet">
/// <item>come from this machine (still true once the server listens on the LAN, phase 3);</item>
/// <item>name a loopback <c>Host</c>, which defeats DNS rebinding (an attacker's host name pointing at 127.0.0.1);</item>
/// <item>carry <see cref="HeaderName"/>, which a cross-site page can only send after a CORS preflight, and the preflight only allows GET;</item>
/// <item>have no <c>Origin</c>, or the server's own.</item>
/// </list>
/// </summary>
public static class LocalWriteGuard
{
    public const string HeaderName = "X-Sc-Data-Tunnel";
    public const string HeaderValue = "1";

    private static readonly string[] LoopbackHosts = ["127.0.0.1", "localhost", "[::1]", "::1"];

    /// <summary>Null when allowed, else the reason.</summary>
    public static string? Reject(HttpContext ctx)
    {
        if (ctx.Connection.RemoteIpAddress is not { } remote || !IPAddress.IsLoopback(remote)) return "Only allowed from this PC";
        var host = ctx.Request.Host.Host;
        if (!LoopbackHosts.Contains(host, StringComparer.OrdinalIgnoreCase)) return "Only allowed on a loopback address";
        if (ctx.Request.Headers[HeaderName] != HeaderValue) return $"Missing the {HeaderName} header";
        var origin = ctx.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && !string.Equals(origin, $"{ctx.Request.Scheme}://{ctx.Request.Host}", StringComparison.OrdinalIgnoreCase))
        {
            return "Cross-origin requests are not allowed";
        }
        return null;
    }
}
