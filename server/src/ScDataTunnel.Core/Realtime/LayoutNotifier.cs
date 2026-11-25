using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Layouts;

namespace ScDataTunnel.Core.Realtime;

/// <summary>
/// Tells every viewer when a layout changes (<c>layoutChanged { id, etag, deleted }</c>), so it can
/// fetch the new version. Also watches the layouts folder for hand edits when
/// <paramref name="watchFiles"/> is on (off in tests, which use their own folders).
/// </summary>
public sealed class LayoutNotifier(LayoutStore layouts, IHubContext<ViewerHub> hub, bool watchFiles, ILogger<LayoutNotifier>? log = null) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        layouts.Changed += OnChanged;
        if (watchFiles) layouts.StartWatching();
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        layouts.Changed -= OnChanged;
        return Task.CompletedTask;
    }

    private async void OnChanged(LayoutChange change)
    {
        try
        {
            await hub.Clients.All.SendAsync("layoutChanged", new { id = change.Id, etag = change.ETag, deleted = change.Deleted });
        }
        catch (Exception ex)
        {
            log?.LogWarning(ex, "Could not tell the viewers that layout {Id} changed", change.Id);
        }
    }
}
