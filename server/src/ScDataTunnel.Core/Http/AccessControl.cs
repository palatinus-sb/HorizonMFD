using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using ScDataTunnel.Core.Pairing;

namespace ScDataTunnel.Core.Http;

/// <summary>Who is calling: this PC, a paired device on the LAN, or an unpaired one.</summary>
public enum ClientKind
{
    Local,
    Paired,
    Anonymous,
}

/// <summary>
/// LAN access control. Requests from this PC pass as before. Requests from the
/// LAN need a paired device's token, from the <see cref="CookieName"/> cookie (pages, <c>fetch</c>
/// and <c>EventSource</c> send it on their own) or an <c>Authorization: Bearer</c> header (scripts,
/// overlays). Unpaired devices only reach the pairing page: page loads are sent there, everything
/// else gets a 401.
/// </summary>
public static class AccessControl
{
    public const string CookieName = "starmfd-token";

    /// <summary>The cookie devices paired before the rename (sc-data-tunnel) still send.</summary>
    public const string LegacyCookieName = "sc-data-tunnel-token";

    /// <summary>The longest cookie lifetime browsers accept.</summary>
    public static readonly TimeSpan CookieLifetime = TimeSpan.FromDays(400);

    public const string PairPage = "/pair";
    public const string PairClaimPath = "/pair/claim";
    public const string PairStatusPath = "/pair/status";

    private const string AssetsPrefix = "/assets";
    private const string KindKey = "ScDataTunnel.ClientKind";
    private const string DeviceKey = "ScDataTunnel.Device";

    public static IApplicationBuilder UseScDataTunnelAccessControl(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            var (kind, device) = Classify(ctx);
            ctx.Items[KindKey] = kind;
            if (device is not null) ctx.Items[DeviceKey] = device;
            if (kind != ClientKind.Anonymous || IsOpen(ctx.Request))
            {
                await next(ctx);
                return;
            }

            if (HttpMethods.IsGet(ctx.Request.Method) && AcceptsHtml(ctx.Request))
            {
                ctx.Response.Headers.CacheControl = "no-store";
                ctx.Response.Redirect(PairPage);
                return;
            }
            await Json.Write(ctx, StatusCodes.Status401Unauthorized, new { error = "Pair this device first", pair = PairPage });
        });

    public static ClientKind KindOf(HttpContext ctx) =>
        ctx.Items.TryGetValue(KindKey, out var kind) && kind is ClientKind k ? k : Classify(ctx).Kind;

    /// <summary>The paired device making the request, or null.</summary>
    public static PairedDevice? DeviceOf(HttpContext ctx) =>
        ctx.Items.TryGetValue(DeviceKey, out var device) ? device as PairedDevice : null;

    /// <summary>Sets the token cookie after a device pairs.</summary>
    public static void SetTokenCookie(HttpContext ctx, string token) =>
        ctx.Response.Cookies.Append(CookieName, token, new CookieOptions
        {
            HttpOnly = true,
            // Lax, not Strict: a link to the viewer opened from a chat app is a cross-site navigation,
            // and Strict would send the device to the pairing page. Every write that matters is
            // local-only or needs the pairing code, so Lax gives nothing away.
            SameSite = SameSiteMode.Lax,
            Path = "/",
            MaxAge = CookieLifetime,
            IsEssential = true,
        });

    internal static string? TokenFrom(HttpRequest request)
    {
        var auth = request.Headers.Authorization.ToString();
        if (auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return auth["Bearer ".Length..].Trim();
        return request.Cookies.TryGetValue(CookieName, out var cookie) || request.Cookies.TryGetValue(LegacyCookieName, out cookie)
            ? cookie
            : null;
    }

    private static (ClientKind Kind, PairedDevice? Device) Classify(HttpContext ctx)
    {
        // TestServer and other in-process transports leave the address empty; Kestrel over TCP always sets it.
        if (ctx.Connection.RemoteIpAddress is not { } remote || LocalWriteGuard.IsLoopback(remote)) return (ClientKind.Local, null);
        // Paired or not, it got through the firewall. Not when this PC calls its own LAN address:
        // that traffic never passes the firewall.
        if (!IsSameMachine(remote, ctx.Connection.LocalIpAddress)) ctx.RequestServices.GetService<LanActivity>()?.Record(remote);
        var device = ctx.RequestServices.GetRequiredService<DeviceStore>().Authenticate(TokenFrom(ctx.Request));
        return device is null ? (ClientKind.Anonymous, null) : (ClientKind.Paired, device);
    }

    private static bool IsSameMachine(System.Net.IPAddress remote, System.Net.IPAddress? local)
    {
        if (local is null) return false;
        static System.Net.IPAddress Plain(System.Net.IPAddress a) => a.IsIPv4MappedToIPv6 ? a.MapToIPv4() : a;
        return Plain(remote).Equals(Plain(local));
    }

    /// <summary>What an unpaired device may load: the pairing page, its scripts and styles, and the pairing calls.</summary>
    private static bool IsOpen(HttpRequest request)
    {
        var path = request.Path;
        if (HttpMethods.IsOptions(request.Method)) return true;
        if (HttpMethods.IsPost(request.Method)) return path.Equals(PairClaimPath, StringComparison.OrdinalIgnoreCase);
        if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method)) return false;
        return path.Equals(PairPage, StringComparison.OrdinalIgnoreCase)
            || path.Equals(PairPage + "/", StringComparison.OrdinalIgnoreCase)
            || path.Equals(PairStatusPath, StringComparison.OrdinalIgnoreCase)
            || path.StartsWithSegments(AssetsPrefix, StringComparison.OrdinalIgnoreCase)
            || StaticFiles.IsInstallFile(path);
    }

    private static bool AcceptsHtml(HttpRequest request) =>
        request.Headers.Accept.ToString().Contains("text/html", StringComparison.OrdinalIgnoreCase);
}
