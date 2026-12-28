using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Realtime;
using Sc.Game.Telemetry.V1;

namespace HorizonMFD.Tests;

public sealed class HubTests : IAsyncLifetime
{
    private TestApp _t = null!;
    private readonly List<HubConnection> _connections = [];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public async ValueTask DisposeAsync()
    {
        foreach (var connection in _connections) await connection.DisposeAsync();
        await _t.DisposeAsync();
    }

    /// <summary>A hub client over a TestServer WebSocket, recording every message it gets.</summary>
    private async Task<(HubConnection Connection, Inbox Inbox)> Connect(string? token = null, string path = "hub")
    {
        var server = _t.Server;
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(server.BaseAddress, path), o =>
            {
                o.Transports = HttpTransportType.WebSockets;
                o.SkipNegotiation = true;
                o.WebSocketFactory = async (context, ct) =>
                {
                    var client = server.CreateWebSocketClient();
                    if (token is not null) client.ConfigureRequest = r => r.Headers.Cookie = $"{AccessControl.CookieName}={token}";
                    return await client.ConnectAsync(context.Uri, ct);
                };
            })
            .Build();
        var inbox = new Inbox();
        foreach (var method in new[] { "snapshot", "update", "status", "layoutChanged", "pressResult" })
        {
            connection.On<JsonElement>(method, payload => inbox.Add(method, payload));
        }
        _connections.Add(connection);
        await connection.StartAsync(Ct);
        return (connection, inbox);
    }

    [Fact]
    public async Task Sends_a_snapshot_then_updates_and_status()
    {
        _t.Telemetry.Ingest(Frames.Decode(Frames.Actor(seat: "pilot")));
        var (_, inbox) = await Connect();

        var snapshot = await inbox.Next("snapshot");
        Assert.Equal("pilot", snapshot.GetProperty("sections").GetProperty("actor").GetProperty("data").GetProperty("state").GetProperty("seat_name").GetString());
        Assert.True(snapshot.GetProperty("status").TryGetProperty("connected", out _));

        _t.Telemetry.Ingest(Frames.Decode(Frames.Actor(seat: "turret")));
        var update = await inbox.Next("update");
        var sections = update.GetProperty("sections");
        Assert.Equal(["actor"], sections.EnumerateObject().Select(p => p.Name));
        Assert.Equal("turret", sections.GetProperty("actor").GetProperty("data").GetProperty("state").GetProperty("seat_name").GetString());
        // Same date format as the HTTP API.
        Assert.EndsWith("Z", sections.GetProperty("actor").GetProperty("updatedAt").GetString());

        var status = await inbox.Next("status");
        Assert.True(status.TryGetProperty("framesReceived", out _));
    }

    [Fact]
    public async Task Telemetry_on_request_starts_and_stops_when_asked()
    {
        var (connection, inbox) = await Connect(path: "hub?telemetry=subscribe");
        // Longer than a heartbeat: a status would have come.
        await Task.Delay(1300, Ct);
        Assert.Equal(0, inbox.Count("snapshot") + inbox.Count("update") + inbox.Count("status"));
        // It still hears about layouts.
        Assert.Null(_t.Layouts.Put("mine", SampleLayouts.Minimal("mine"), out _));
        await inbox.Next("layoutChanged");

        _t.Telemetry.Ingest(Frames.Decode(Frames.Actor(seat: "pilot")));
        await connection.InvokeAsync("SubscribeTelemetry", Ct);
        var snapshot = await inbox.Next("snapshot");
        Assert.True(snapshot.GetProperty("sections").TryGetProperty("actor", out _));
        await inbox.Next("status");

        await connection.InvokeAsync("UnsubscribeTelemetry", Ct);
        // Whatever was being sent just then.
        await Task.Delay(100, Ct);
        var before = inbox.Count("status") + inbox.Count("update");
        await Task.Delay(1300, Ct);
        Assert.Equal(before, inbox.Count("status") + inbox.Count("update"));
    }

    [Fact]
    public async Task Coalesces_bursts_into_one_update()
    {
        var (_, inbox) = await Connect();
        await inbox.Next("snapshot");
        // The first change goes out at once; the rest of the burst waits for the flush interval.
        for (var i = 0; i < 5; i++) _t.Telemetry.Ingest(Frames.Decode(Frames.Actor(seat: $"s{i}")));
        await Task.Delay(400, Ct);
        var count = inbox.Count("update");
        Assert.InRange(count, 1, 2);
        JsonElement last = default;
        for (var i = 0; i < count; i++) last = await inbox.Next("update");
        Assert.Equal("s4", last.GetProperty("sections").GetProperty("actor").GetProperty("data").GetProperty("state").GetProperty("seat_name").GetString());
    }

    [Fact]
    public async Task Tells_viewers_when_a_layout_changes()
    {
        var (_, inbox) = await Connect();
        await inbox.Next("snapshot");

        Assert.Null(_t.Layouts.Put("mine", SampleLayouts.Minimal("mine"), out _));
        var saved = await inbox.Next("layoutChanged");
        Assert.Equal("mine", saved.GetProperty("id").GetString());
        Assert.Equal(_t.Layouts.Get("mine")!.ETag, saved.GetProperty("etag").GetString());
        Assert.False(saved.GetProperty("deleted").GetBoolean());

        Assert.True(_t.Layouts.Delete("mine"));
        var deleted = await inbox.Next("layoutChanged");
        Assert.True(deleted.GetProperty("deleted").GetBoolean());
        Assert.Equal(JsonValueKind.Null, deleted.GetProperty("etag").ValueKind);
    }

    private static object Tap(string key) => new { kind = "tap", keys = new { modifiers = Array.Empty<string>(), key } };

    private static object Hold(string key) => new { keys = new { modifiers = new[] { "lshift" }, key }, kind = "hold" };

    private async Task Eventually(Func<bool> condition)
    {
        var until = DateTime.UtcNow.AddSeconds(5);
        while (!condition())
        {
            if (DateTime.UtcNow > until) Assert.Fail("Timed out waiting for the condition.");
            await Task.Delay(10, Ct);
        }
    }

    [Fact]
    public async Task Presses_are_sent_when_the_game_has_focus()
    {
        _t.RunFocusedGame();
        var (connection, _) = await Connect();

        var result = await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p1", action = Tap("n") }, Ct);
        Assert.True(result.GetProperty("ok").GetBoolean());
        await Eventually(() => _t.Keys.Events.Length == 2);
        Assert.Equal(["31↓", "31↑"], _t.Keys.Events);
    }

    [Fact]
    public async Task Presses_say_why_they_were_not_sent()
    {
        var (connection, _) = await Connect();
        var result = await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p1", action = Tap("n") }, Ct);
        Assert.False(result.GetProperty("ok").GetBoolean());
        Assert.Equal("gameNotRunning", result.GetProperty("reason").GetString());

        _t.RunFocusedGame();
        _t.Focus.Focus(1);
        result = await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p2", action = Tap("n") }, Ct);
        Assert.Equal("notFocused", result.GetProperty("reason").GetString());
        Assert.Empty(_t.Keys.Events);
    }

    [Fact]
    public async Task Invalid_actions_are_refused()
    {
        _t.RunFocusedGame();
        var (connection, _) = await Connect();
        var error = await Assert.ThrowsAsync<HubException>(() =>
            connection.InvokeAsync<JsonElement>("Press", new { pressId = "p1", action = Tap("no-such-key") }, Ct));
        Assert.Contains("Unknown key", error.Message);
    }

    private static JsonObject WithWidgets(string id, params string[] widgets)
    {
        var layout = SampleLayouts.Minimal(id);
        layout["pages"]![0]!["widgets"] = new JsonArray([.. widgets.Select(w => JsonNode.Parse(w))]);
        return layout;
    }

    private const string TapN = """{ "kind": "tap", "keys": { "modifiers": [], "key": "n" } }""";
    private const string TapM = """{ "kind": "tap", "keys": { "key": "m" } }""";

    private static Task<JsonElement> PressWidget(HubConnection connection, string widgetId, int part = 0, string layoutId = "mine") =>
        connection.InvokeAsync<JsonElement>("PressWidget", new { pressId = Guid.NewGuid().ToString(), layoutId, widgetId, part }, Ct);

    [Fact]
    public async Task A_pressed_widget_runs_its_action_from_the_saved_layout()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        _t.RunFocusedGame();
        var button = $$"""{ "id": "lights", "kind": "touch-button", "action": {{TapN}} }""";
        var rocker = $$"""{ "id": "pair", "kind": "rocker", "switches": [{ "label": "A", "action": {{TapN}} }, { "label": "B", "action": {{TapM}} }, { "label": "C" }] }""";
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", button, rocker), out _));
        var (connection, _) = await Connect(token);

        async Task Sends(string widgetId, int part, params string[] events)
        {
            _t.Keys.Clear();
            Assert.True((await PressWidget(connection, widgetId, part)).GetProperty("ok").GetBoolean());
            await Eventually(() => _t.Keys.Events.Length == events.Length);
            Assert.Equal(events, _t.Keys.Events);
        }
        await Sends("lights", 0, "31↓", "31↑");
        await Sends("pair", 0, "31↓", "31↑");
        await Sends("pair", 1, "32↓", "32↑");

        // Saved with another key: the next press sends that one.
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", button.Replace("\"n\"", "\"m\"")), out _));
        await Sends("lights", 0, "32↓", "32↑");
        // Also when the file is edited by hand.
        var path = Path.Combine(_t.Layouts.Directory, "mine.json");
        await File.WriteAllTextAsync(path, (await File.ReadAllTextAsync(path, Ct)).Replace("\"m\"", "\"escape\""), Ct);
        await Sends("lights", 0, "01↓", "01↑");
    }

    private const string Lights = """{ "kind": "scAction", "action": "v_lights" }""";
    private const string Quantum = """{ "kind": "sequence", "steps": [{ "action": "v_master_mode_set_nav", "delayMs": 0 }, { "action": "v_set_quantum_mode", "delayMs": 10 }] }""";

    [Fact]
    public async Task A_game_action_is_triggered_without_focus_and_its_outcome_follows()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        _t.RunFocusedGame();
        _t.Focus.Focus(1);
        var held = """{ "kind": "scAction", "action": "v_invoke_ping", "holdMs": 700 }""";
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine",
            $$"""{ "id": "lights", "kind": "touch-button", "action": {{Lights}} }""",
            $$"""{ "id": "pair", "kind": "rocker", "switches": [{ "label": "A" }, { "label": "B", "action": {{held}} }] }"""), out _));
        var (connection, inbox) = await Connect(token);

        await connection.InvokeAsync<JsonElement>("PressWidget", new { pressId = "p1", layoutId = "mine", widgetId = "lights", part = 0 }, Ct);
        var outcome = await inbox.Next("pressResult");
        Assert.Equal("p1", outcome.GetProperty("pressId").GetString());
        Assert.True(outcome.GetProperty("ok").GetBoolean());
        Assert.True((await PressWidget(connection, "pair", 1)).GetProperty("ok").GetBoolean());
        await inbox.Next("pressResult");
        Assert.Equal([("v_lights", null), ("v_invoke_ping", 700)], _t.GameActions.Triggered);
        Assert.Empty(_t.Keys.Events);
    }

    [Fact]
    public async Task A_button_with_two_actions_sends_the_one_for_the_state_the_viewer_shows()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        _t.RunFocusedGame();
        var pair = """{ "kind": "scAction", "action": "v_lights_on", "offAction": "v_lights_off", "onWhen": { "ref": { "section": "vehicle", "path": "state.lights_enabled" }, "op": "truthy" } }""";
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine",
            $$"""{ "id": "pair", "kind": "touch-button", "action": {{pair}} }""",
            $$"""{ "id": "lights", "kind": "touch-button", "action": {{Lights}} }"""), out _));
        var (connection, inbox) = await Connect(token);

        async Task Press(object request)
        {
            await connection.InvokeAsync<JsonElement>("PressWidget", request, Ct);
            Assert.True((await inbox.Next("pressResult")).GetProperty("ok").GetBoolean());
        }
        await Press(new { pressId = "p1", layoutId = "mine", widgetId = "pair", part = 0, on = false });
        await Press(new { pressId = "p2", layoutId = "mine", widgetId = "pair", part = 0, on = true });
        // A page from before this doesn't say.
        await Press(new { pressId = "p3", layoutId = "mine", widgetId = "pair", part = 0 });
        await Press(new { pressId = "p4", layoutId = "mine", widgetId = "lights", part = 0, on = true });
        Assert.Equal(["v_lights_on", "v_lights_off", "v_lights_on", "v_lights"], _t.GameActions.Triggered.Select(t => t.Item1));
    }

    [Fact]
    public async Task A_sequence_of_game_actions_runs_from_the_saved_layout_and_reports_once()
    {
        _t.RunFocusedGame();
        _t.Focus.Focus(1);
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", $$"""{ "id": "qt", "kind": "ap-key", "action": {{Quantum}} }"""), out _));
        var (connection, inbox) = await Connect();
        await connection.InvokeAsync<JsonElement>("PressWidget", new { pressId = "p1", layoutId = "mine", widgetId = "qt", part = 0 }, Ct);
        var outcome = await inbox.Next("pressResult");
        Assert.Equal("p1", outcome.GetProperty("pressId").GetString());
        Assert.True(outcome.GetProperty("ok").GetBoolean());
        Assert.Equal(["v_master_mode_set_nav", "v_set_quantum_mode"], _t.GameActions.Triggered.Select(a => a.Name));
    }

    [Fact]
    public async Task A_game_action_that_was_not_done_says_why()
    {
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", $$"""{ "id": "lights", "kind": "touch-button", "action": {{Lights}} }"""), out _));
        var (connection, inbox) = await Connect();
        Assert.Equal("gameNotRunning", (await PressWidget(connection, "lights")).GetProperty("reason").GetString());

        _t.RunFocusedGame();
        _t.GameActions.Answer = new TriggerAnswer(TriggerGameActionStatus.MapInactive, Message: "not in a seat");
        await PressWidget(connection, "lights");
        var outcome = await inbox.Next("pressResult");
        Assert.False(outcome.GetProperty("ok").GetBoolean());
        Assert.Equal("actionUnavailable", outcome.GetProperty("reason").GetString());
        Assert.Equal("not in a seat", outcome.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task A_slow_game_does_not_hold_up_the_release_of_a_key()
    {
        _t.RunFocusedGame();
        var answer = new TaskCompletionSource();
        _t.GameActions.Before = () => answer.Task;
        var (connection, _) = await Connect();
        await connection.InvokeAsync<JsonElement>("Press", new { pressId = "key", action = Hold("n") }, Ct);
        await Eventually(() => _t.Keys.Events.Length == 2);
        await connection.InvokeAsync<JsonElement>("Press", new { pressId = "slow", action = new { kind = "scAction", action = "v_lights" } }, Ct);
        await connection.SendAsync("Release", "key", Ct);
        await Eventually(() => _t.Keys.Events.Length == 4);
        Assert.Empty(_t.GameActions.Triggered);
        answer.SetResult();
        await Eventually(() => _t.GameActions.Triggered.Length == 1);
    }

    [Fact]
    public async Task A_closed_viewer_does_not_go_on_confirming()
    {
        _t.RunFocusedGame();
        var (connection, _) = await Connect();
        var action = new { kind = "scAction", action = "v_eject", confirm = new { mode = "hold", ms = 600 } };
        await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p", action }, Ct);
        await connection.StopAsync(Ct);
        await Task.Delay(900, Ct);
        Assert.Empty(_t.GameActions.Triggered);
    }

    [Fact]
    public async Task The_action_list_is_the_games_or_the_bundled_one()
    {
        var bundled = await _t.Http.GetFromJsonAsync<JsonElement>("/game-actions", Ct);
        Assert.Equal("bundled", bundled.GetProperty("source").GetString());
        Assert.Equal(191, bundled.GetProperty("actions").GetArrayLength());

        _t.GameActions.Actions = [new GameAction("v_new", "spaceship_general", false)];
        _t.RunFocusedGame();
        var live = await _t.Http.GetFromJsonAsync<JsonElement>("/game-actions", Ct);
        Assert.Equal("game", live.GetProperty("source").GetString());
        Assert.Equal("v_new", live.GetProperty("actions")[0].GetProperty("name").GetString());
    }

    [Fact]
    public async Task A_widget_the_saved_layout_does_not_have_is_refused()
    {
        _t.RunFocusedGame();
        var rocker = $$"""{ "id": "pair", "kind": "rocker", "switches": [{ "label": "A", "action": {{TapN}} }, { "label": "B" }] }""";
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", rocker, """{ "id": "lamp", "kind": "indicator" }"""), out _));
        var (connection, _) = await Connect();

        foreach (var press in new[]
        {
            PressWidget(connection, "nope"),
            PressWidget(connection, "lamp"),
            PressWidget(connection, "pair", 1),
            PressWidget(connection, "pair", 2),
            PressWidget(connection, "pair", -1),
            PressWidget(connection, "pair", layoutId: "nope"),
            PressWidget(connection, "pair", layoutId: "../mine"),
        })
        {
            Assert.Equal("unknownWidget", (await press).GetProperty("reason").GetString());
        }
        Assert.True(_t.Layouts.Delete("mine"));
        Assert.Equal("unknownWidget", (await PressWidget(connection, "pair")).GetProperty("reason").GetString());
        Assert.Empty(_t.Keys.Events);
    }

    [Fact]
    public async Task A_layout_with_a_repeated_widget_id_sends_nothing()
    {
        _t.RunFocusedGame();
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine",
            $$"""{ "id": "a", "kind": "touch-button", "action": {{TapN}} }""",
            $$"""{ "id": "a", "kind": "touch-button", "action": {{TapM}} }"""), out _));
        var (connection, _) = await Connect();
        var error = await Assert.ThrowsAsync<HubException>(() => PressWidget(connection, "a"));
        Assert.Contains("save it in the editor", error.Message);
        Assert.Empty(_t.Keys.Events);
    }

    [Fact]
    public async Task A_broken_action_or_layout_file_is_refused_with_a_message()
    {
        _t.RunFocusedGame();
        Assert.Null(_t.Layouts.Put("mine", WithWidgets("mine", """{ "id": "a", "kind": "touch-button", "action": { "kind": "dance" } }"""), out _));
        var (connection, _) = await Connect();
        Assert.Contains("action isn't valid", (await Assert.ThrowsAsync<HubException>(() => PressWidget(connection, "a"))).Message);

        await File.WriteAllTextAsync(Path.Combine(_t.Layouts.Directory, "mine.json"), "{ half", Ct);
        Assert.Contains("can't be read", (await Assert.ThrowsAsync<HubException>(() => PressWidget(connection, "a"))).Message);
    }

    [Fact]
    public async Task Only_a_device_allowed_any_key_names_its_own_keys()
    {
        var token = _t.PairDevice();
        var id = Assert.Single(_t.Devices.List()).Id;
        _t.Remote = TestApp.LanClient;
        _t.RunFocusedGame();
        var (connection, _) = await Connect(token);
        Task<JsonElement> Press() => connection.InvokeAsync<JsonElement>("Press", new { pressId = "p", action = Tap("n") }, Ct);

        Assert.Contains("Reload this page", (await Assert.ThrowsAsync<HubException>(Press)).Message);
        Assert.Empty(_t.Keys.Events);

        // On the open connection, from the next press on.
        Assert.True(_t.Devices.AllowAnyKey(id, true));
        Assert.True((await Press()).GetProperty("ok").GetBoolean());
        Assert.True(_t.Devices.AllowAnyKey(id, false));
        await Assert.ThrowsAsync<HubException>(Press);
    }

    [Fact]
    public async Task Held_keys_are_released_when_the_viewer_disconnects()
    {
        _t.RunFocusedGame();
        var (connection, _) = await Connect();
        // "kind" second: layouts written by hand needn't put it first.
        await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p1", action = Hold("w") }, Ct);
        await Eventually(() => _t.Keys.Held.Count == 2);

        await connection.StopAsync(Ct);
        await Eventually(() => _t.Keys.Held.Count == 0);
        Assert.Equal(["2A↓", "11↓", "11↑", "2A↑"], _t.Keys.Events);
    }

    [Fact]
    public async Task Release_lifts_a_held_key()
    {
        _t.RunFocusedGame();
        var (connection, _) = await Connect();
        await connection.InvokeAsync<JsonElement>("Press", new { pressId = "p1", action = Hold("w") }, Ct);
        await Eventually(() => _t.Keys.Held.Count == 2);
        await connection.InvokeAsync("Release", "p1", Ct);
        await Eventually(() => _t.Keys.Held.Count == 0);
    }

    [Fact]
    public async Task Focus_changes_push_the_status_straight_away()
    {
        _t.RunFocusedGame();
        var (_, inbox) = await Connect();
        var snapshot = await inbox.Next("snapshot");
        Assert.True(snapshot.GetProperty("status").GetProperty("input").GetProperty("gameFocused").GetBoolean());

        var before = DateTime.UtcNow;
        _t.Focus.Focus(1);
        while (true)
        {
            var status = await inbox.Next("status");
            if (!status.GetProperty("input").GetProperty("gameFocused").GetBoolean()) break;
        }
        // Well before the 1 s heartbeat would have carried it.
        Assert.True(DateTime.UtcNow - before < TimeSpan.FromMilliseconds(800));
    }

    private static ScreenReport Screen(int w, int h) => new(w, h, 3);

    [Fact]
    public async Task Paired_devices_report_one_screen_for_both_orientations()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        var (connection, _) = await Connect(token);

        await connection.InvokeAsync("ReportScreen", Screen(390, 844), Ct);
        await connection.InvokeAsync("ReportScreen", Screen(844, 390), Ct);

        var screen = Assert.Single(_t.Devices.List()).Screen!;
        Assert.Equal((390, 844, 3.0), (screen.Width, screen.Height, screen.PixelRatio));

        var error = await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync("ReportScreen", Screen(20, 20000), Ct));
        Assert.Contains("Screen sizes", error.Message);
    }

    [Fact]
    public async Task This_pc_reports_are_ignored()
    {
        _t.PairDevice();
        var (connection, _) = await Connect();
        await connection.InvokeAsync("ReportScreen", Screen(1280, 720), Ct);
        Assert.Null(Assert.Single(_t.Devices.List()).Screen);
    }

    [Fact]
    public async Task Revoking_a_device_closes_its_connection()
    {
        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        var (connection, _) = await Connect(token);
        var closed = new TaskCompletionSource();
        connection.Closed += _ =>
        {
            closed.TrySetResult();
            return Task.CompletedTask;
        };

        Assert.True(_t.Devices.Revoke(Assert.Single(_t.Devices.List()).Id));
        await closed.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct);
        Assert.Equal(HubConnectionState.Disconnected, connection.State);
    }

    /// <summary>Just enough of a connection for <see cref="ViewerConnections"/>.</summary>
    private sealed class FakeCaller(string id) : HubCallerContext
    {
        public override string ConnectionId => id;
        public override string? UserIdentifier => null;
        public override System.Security.Claims.ClaimsPrincipal? User => null;
        public override IDictionary<object, object?> Items { get; } = new Dictionary<object, object?>();
        public override Microsoft.AspNetCore.Http.Features.IFeatureCollection Features { get; } = new Microsoft.AspNetCore.Http.Features.FeatureCollection();
        public override CancellationToken ConnectionAborted => CancellationToken.None;
        public override void Abort()
        {
        }
    }

    [Fact]
    public void A_device_revoked_while_it_connects_is_not_let_in()
    {
        _t.PairDevice();
        var connections = new ViewerConnections(_t.Devices);
        var client = new ViewerClient(ClientKind.Paired, Assert.Single(_t.Devices.List()).Id);
        Assert.True(connections.Add(new FakeCaller("first"), client));

        // Its request was let in, then the revoke ran, and only now does the connection open.
        Assert.True(_t.Devices.Revoke(client.DeviceId!));
        Assert.False(connections.Add(new FakeCaller("second"), client));
        Assert.Equal(0, connections.Count);

        Assert.True(connections.Add(new FakeCaller("this pc"), new ViewerClient(ClientKind.Local, null)));
    }

    private Task<HttpResponseMessage> Negotiate(Action<HttpRequestMessage>? configure = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/hub/negotiate?negotiateVersion=1") { Content = new StringContent("", Encoding.UTF8) };
        configure?.Invoke(request);
        return _t.Http.SendAsync(request, Ct);
    }

    [Fact]
    public async Task Negotiate_is_same_origin_only_without_cors()
    {
        var ok = await Negotiate(r => r.Headers.Add("Origin", "http://localhost"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.False(ok.Headers.Contains("Access-Control-Allow-Origin"));

        Assert.Equal(HttpStatusCode.Forbidden, (await Negotiate(r => r.Headers.Add("Origin", "http://evil.example"))).StatusCode);
    }

    [Fact]
    public async Task This_pc_needs_a_loopback_host()
    {
        // A DNS-rebinding page: its own host name, resolving to 127.0.0.1, with a matching Origin.
        var response = await Negotiate(r =>
        {
            r.Headers.Host = "evil.example";
            r.Headers.Add("Origin", "http://evil.example");
        });
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Unpaired_lan_devices_are_turned_away()
    {
        _t.Remote = TestApp.LanClient;
        Assert.Equal(HttpStatusCode.Unauthorized, (await Negotiate()).StatusCode);
    }

    [Fact]
    public async Task Other_methods_are_refused()
    {
        var response = await _t.Http.SendAsync(new HttpRequestMessage(HttpMethod.Options, "/hub/negotiate"), Ct);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    /// <summary>Messages received by a test client, by method.</summary>
    private sealed class Inbox
    {
        private readonly ConcurrentDictionary<string, ConcurrentQueue<JsonElement>> _queues = new();
        private readonly ConcurrentDictionary<string, int> _counts = new();
        private readonly SemaphoreSlim _arrived = new(0);

        public void Add(string method, JsonElement payload)
        {
            _queues.GetOrAdd(method, _ => new()).Enqueue(payload.Clone());
            _counts.AddOrUpdate(method, 1, (_, n) => n + 1);
            _arrived.Release();
        }

        public int Count(string method) => _counts.GetValueOrDefault(method);

        public async Task<JsonElement> Next(string method)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            while (true)
            {
                if (_queues.TryGetValue(method, out var queue) && queue.TryDequeue(out var payload)) return payload;
                await _arrived.WaitAsync(timeout.Token);
            }
        }
    }
}
