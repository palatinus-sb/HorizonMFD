using System.Text.Json;
using System.Text.RegularExpressions;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Layouts;

namespace HorizonMFD.Tests;

public sealed class WidgetActionsTests : IDisposable
{
    private readonly LayoutStore _layouts = new(TempDir.Create());

    public void Dispose() => _layouts.Dispose();

    /// <summary>What the server knows of the layout format still fits what the editor writes.</summary>
    [Fact]
    public void Finds_every_button_of_the_sample_layouts()
    {
        var actions = new WidgetActions(_layouts);
        var total = _layouts.List().Sum(layout => FindAll(actions, layout.Id));
        Assert.True(total > 0);
    }

    /// <summary>Checks one layout's buttons. Returns how many have an action.</summary>
    private int FindAll(WidgetActions actions, string layoutId)
    {
        using var sample = JsonDocument.Parse(_layouts.Get(layoutId)!.Json);
        var found = 0;
        foreach (var widget in sample.RootElement.GetProperty("pages").EnumerateArray().SelectMany(p => p.GetProperty("widgets").EnumerateArray()))
        {
            var id = widget.GetProperty("id").GetString();
            var expected = widget.TryGetProperty("switches", out var switches)
                ? switches.EnumerateArray().Select(s => s.TryGetProperty("action", out _)).ToArray()
                : [widget.TryGetProperty("action", out _)];
            for (var part = 0; part < expected.Length; part++)
            {
                var action = actions.Find(layoutId, id, part);
                Assert.Equal(expected[part], action is not null);
                if (action is null) continue;
                // Checked as a press is (ViewerHub.Send).
                if (action is ScAction gameAction) InputLimits.Resolve(gameAction);
                else InputLimits.Resolve(action);
                found++;
            }
        }
        // As many as the file has, wherever they are. A game action's own "action" is its name, not an object.
        Assert.Equal(Regex.Count(sample.RootElement.GetRawText(), "\"action\":\\s*\\{"), found);
        return found;
    }

    [Fact]
    public void A_long_press_without_a_threshold_gets_the_editors_default()
    {
        _layouts.List();
        File.WriteAllText(Path.Combine(_layouts.Directory, "mine.json"), """
            { "pages": [{ "widgets": [
              { "id": "a", "action": { "tap": { "key": "a" }, "long": { "key": "b" }, "kind": "longPress" } },
              { "id": "b", "action": { "tap": { "key": "a" }, "long": { "key": "b" }, "kind": "longPress", "thresholdMs": 300 } }
            ] }] }
            """);
        var actions = new WidgetActions(_layouts);
        Assert.Equal(500, Assert.IsType<LongPressAction>(actions.Find("mine", "a", 0)).ThresholdMs);
        Assert.Equal(300, Assert.IsType<LongPressAction>(actions.Find("mine", "b", 0)).ThresholdMs);
    }
}
