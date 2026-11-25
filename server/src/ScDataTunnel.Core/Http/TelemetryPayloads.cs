using ScDataTunnel.Core.Store;

namespace ScDataTunnel.Core.Http;

/// <summary>
/// The telemetry messages pushed to clients, shared by the SSE stream and the viewer hub so both
/// send the same JSON: <c>snapshot</c> on connect, <c>update</c> with the changed sections and new
/// events, and <c>status</c>.
/// </summary>
internal static class TelemetryPayloads
{
    public static object Snapshot(TelemetryStore store)
    {
        var sections = store.GetAllSections()
            .Where(kv => kv.Key != TelemetryStore.EventsSection)
            .ToDictionary(kv => kv.Key, kv => kv.Value);
        return new { status = store.Status, sections, events = store.GetEvents() };
    }

    public static object Update(TelemetryStore store, IEnumerable<string> changedSections, IReadOnlyList<BufferedEvent> events) =>
        new { status = store.Status, sections = changedSections.ToDictionary(n => n, n => store.GetSection(n)), events };
}
