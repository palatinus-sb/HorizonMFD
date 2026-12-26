using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// A layout or image file that can't be read or written (open in another program, no access, a full
/// disk) answers with a message instead of a blank 500. The details, with the path, only go to the
/// log: paired devices read layouts too.
/// </summary>
internal static class StoreErrors
{
    /// <param name="what">What was tried, e.g. <c>read layout "alpha"</c>.</param>
    /// <param name="handle">Calls the store before its first await, so a store error is thrown, not returned.</param>
    public static Task Catch(HttpContext ctx, string what, Func<Task> handle)
    {
        try
        {
            return handle();
        }
        catch (Exception ex) when (IsStoreError(ex))
        {
            return Write(ctx, what, ex);
        }
    }

    public static bool IsStoreError(Exception ex) => ex is IOException or UnauthorizedAccessException;

    public static Task Write(HttpContext ctx, string what, Exception ex)
    {
        ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(StoreErrors)).LogWarning(ex, "Could not {What}", what);
        return Json.Write(ctx, StatusCodes.Status500InternalServerError,
            new { error = $"Could not {what}. The file may be open in another program; the log says more." });
    }
}
