using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace HorizonMFD.Core.Http;

/// <summary>
/// Decides who may call the endpoints that change the PC (the setup fixes, pairing and revoking
/// devices). Without this any website open in a browser could send a plain cross-site form POST
/// and change the registry or <c>user.cfg</c>. A write must:
/// <list type="bullet">
/// <item>come from this machine, even though the server listens on the LAN (paired devices can't either);</item>
/// <item>name a loopback <c>Host</c>, which defeats DNS rebinding (an attacker's host name pointing at 127.0.0.1);</item>
/// <item>carry <see cref="HeaderName"/>, which a cross-site page can only send after a CORS preflight, and the preflight only allows GET;</item>
/// <item>have no <c>Origin</c>, or the server's own.</item>
/// </list>
/// </summary>
public static class LocalWriteGuard
{
    public const string HeaderName = "X-HorizonMFD";
    public const string HeaderValue = "1";

    private static readonly string[] LoopbackHosts = ["127.0.0.1", "localhost", "[::1]", "::1"];

    /// <summary>Null when allowed, else the reason.</summary>
    public static string? Reject(HttpContext ctx)
    {
        if (RejectRead(ctx) is { } reason) return reason;
        if (ctx.Request.Headers[HeaderName] != HeaderValue) return $"Missing the {HeaderName} header";
        var origin = ctx.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && !string.Equals(origin, $"{ctx.Request.Scheme}://{ctx.Request.Host}", StringComparison.OrdinalIgnoreCase))
        {
            return "Cross-origin requests are not allowed";
        }
        return null;
    }

    /// <summary>
    /// For reads only this PC may see (the paired devices and the pairing code): a loopback client
    /// and a loopback <c>Host</c>. Null when allowed, else the reason.
    /// </summary>
    public static string? RejectRead(HttpContext ctx)
    {
        if (ctx.Connection.RemoteIpAddress is not { } remote || !IsLoopback(remote)) return "Only allowed from this PC";
        if (!IsLoopbackHost(ctx.Request.Host.Host)) return "Only allowed on a loopback address";
        return null;
    }

    /// <summary>Maps a read only this PC may see (<see cref="RejectRead"/>): anyone else gets a 403 with the reason.</summary>
    internal static IEndpointConventionBuilder MapLocalGet(this IEndpointRouteBuilder app, string path, RequestDelegate handler) =>
        app.MapGet(path, ctx => RejectRead(ctx) is { } reason ? Json.Write(ctx, StatusCodes.Status403Forbidden, new { error = reason }) : handler(ctx));

    /// <summary>A <c>Host</c> header name that means this PC: <c>127.0.0.1</c>, <c>localhost</c> or <c>[::1]</c>.</summary>
    public static bool IsLoopbackHost(string host) => LoopbackHosts.Contains(host, StringComparer.OrdinalIgnoreCase);

    /// <summary><see cref="IPAddress.IsLoopback"/>, also for IPv4 loopback mapped to IPv6 (<c>::ffff:127.0.0.1</c>).</summary>
    public static bool IsLoopback(IPAddress address) =>
        IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address);
}
