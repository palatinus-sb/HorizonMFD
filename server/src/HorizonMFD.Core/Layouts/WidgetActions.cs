using System.Collections.Concurrent;
using System.Text.Json;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Input;

namespace HorizonMFD.Core.Layouts;

/// <summary>
/// What a widget of a saved layout does when it's pressed. Viewers name the widget, not its keys, so
/// a device can only do what a layout has a button for.
/// <para>
/// All the server knows of the layout format: a page's <c>widgets</c>, their <c>id</c>, and an
/// <c>action</c> on the widget or on each of its <c>switches</c> (<c>web/src/layout/types.ts</c>).
/// </para>
/// </summary>
public sealed class WidgetActions(LayoutStore layouts)
{
    /// <summary>For a long press without one, as in <c>web/src/layout/sanitize.ts</c>.</summary>
    private const int DefaultThresholdMs = 500;

    private readonly ConcurrentDictionary<string, Parsed> _byLayout = new(StringComparer.Ordinal);

    /// <summary>The action, or null when the saved layout has no such button (any more).</summary>
    /// <param name="part">Which control of the widget, for one with several (a rocker's switches).</param>
    /// <exception cref="InvalidInputActionException">The layout or the action can't be used.</exception>
    public InputAction? Find(string? layoutId, string? widgetId, int part)
    {
        if (!LayoutStore.IsValidId(layoutId) || widgetId is null) return null;
        if (Read(layoutId!) is not { } layout) return null;
        if (layout.RepeatedId is { } repeated)
        {
            // The viewer renames the second one, so its id may be another widget's here.
            throw new InvalidInputActionException($"The layout has two widgets with the id \"{repeated}\". Open and save it in the editor to fix that.");
        }
        return layout.Widgets.TryGetValue(widgetId, out var widget) && ActionOf(widget, part) is { } action ? ToAction(action) : null;
    }

    /// <summary>The layout, read again only when its file changed: this runs on every press.</summary>
    private Parsed? Read(string id)
    {
        var file = new FileInfo(layouts.PathOf(id));
        if (!file.Exists)
        {
            _byLayout.TryRemove(id, out _);
            return null;
        }
        // Taken before reading: a change in between is noticed on the next press.
        var stamp = (file.LastWriteTimeUtc, file.Length);
        if (_byLayout.TryGetValue(id, out var known) && known.Stamp == stamp) return known;
        try
        {
            var parsed = Parse(File.ReadAllText(file.FullName), stamp);
            _byLayout[id] = parsed;
            return parsed;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            throw new InvalidInputActionException("The saved layout can't be read right now. Try again.");
        }
    }

    private static Parsed Parse(string json, (DateTime, long) stamp)
    {
        using var document = JsonDocument.Parse(json);
        var widgets = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        string? repeated = null;
        foreach (var page in Items(Property(document.RootElement, "pages")))
        {
            foreach (var widget in Items(Property(page, "widgets")))
            {
                if (Property(widget, "id") is not { ValueKind: JsonValueKind.String } id) continue;
                // Outlives the document.
                if (!widgets.TryAdd(id.GetString()!, widget.Clone())) repeated ??= id.GetString();
            }
        }
        return new Parsed(stamp, widgets, repeated);
    }

    private static JsonElement? ActionOf(JsonElement widget, int part)
    {
        if (Property(widget, "switches") is not { ValueKind: JsonValueKind.Array } switches) return part == 0 ? Property(widget, "action") : null;
        return part >= 0 && part < switches.GetArrayLength() ? Property(switches[part], "action") : null;
    }

    private static InputAction? ToAction(JsonElement json)
    {
        try
        {
            var action = json.Deserialize<InputAction>(Json.Options);
            return action is LongPressAction longPress && Property(json, "thresholdMs") is not { ValueKind: JsonValueKind.Number }
                ? longPress with { ThresholdMs = DefaultThresholdMs }
                : action;
        }
        catch (Exception ex) when (ex is JsonException or NotSupportedException)
        {
            throw new InvalidInputActionException("The button's action isn't valid. Set it again in the editor.");
        }
    }

    private static JsonElement? Property(JsonElement? element, string name) =>
        element is { ValueKind: JsonValueKind.Object } obj && obj.TryGetProperty(name, out var value) ? value : null;

    private static IEnumerable<JsonElement> Items(JsonElement? element) =>
        element is { ValueKind: JsonValueKind.Array } array ? array.EnumerateArray() : [];

    /// <param name="Stamp">The file's time and size when it was read.</param>
    /// <param name="RepeatedId">A widget id the layout has twice, if any.</param>
    private sealed record Parsed((DateTime, long) Stamp, Dictionary<string, JsonElement> Widgets, string? RepeatedId);
}
