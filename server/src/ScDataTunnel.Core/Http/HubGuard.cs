using Microsoft.AspNetCore.Http;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// Who may open the viewer hub (<see cref="Realtime.ViewerHub"/>). WebSockets are not covered by CORS,
/// so without this any website open in a browser on this PC could connect as a "local" client, and
/// from phase 5 on press keys. Unpaired LAN devices are already turned away by <see cref="AccessControl"/>.
/// <list type="bullet">
/// <item>No <c>Origin</c> (scripts), or the server's own.</item>
/// <item>For this PC, a loopback <c>Host</c>: a DNS-rebinding page has a matching Origin, but its own host name.</item>
/// </list>
/// </summary>
public static class HubGuard
{
    /// <summary>Null when allowed, else the reason.</summary>
    public static string? Reject(HttpContext ctx)
    {
        var request = ctx.Request;
        var origin = request.Headers.Origin.ToString();
        if (origin.Length > 0 && !string.Equals(origin, $"{request.Scheme}://{request.Host}", StringComparison.OrdinalIgnoreCase))
        {
            return "Cross-origin connections are not allowed";
        }
        if (AccessControl.KindOf(ctx) == ClientKind.Local && !LocalWriteGuard.IsLoopbackHost(request.Host.Host))
        {
            return "Only allowed on a loopback address";
        }
        return null;
    }
}
