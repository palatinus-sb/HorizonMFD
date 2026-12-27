using HorizonMFD.Core.Game;
using HorizonMFD.Core.Input;
using HorizonMFD.Core.Store;

namespace HorizonMFD.Tests;

/// <summary>Records key events as <c>"31↓"</c> / <c>"31↑"</c>, thread-safe.</summary>
internal sealed class RecordingSink(bool supported = true) : InputSinkBase
{
    private readonly List<string> _events = [];

    /// <summary>Runs as a key goes down.</summary>
    public Action? OnKeyDown { get; set; }

    public override bool IsSupported => supported;

    public string[] Events
    {
        get { lock (_events) return [.. _events]; }
    }

    public void Clear()
    {
        lock (_events) _events.Clear();
    }

    protected override void Send(ScanCode key, bool up)
    {
        lock (_events) _events.Add($"{key}{(up ? "↑" : "↓")}");
        if (!up) OnKeyDown?.Invoke();
    }
}

internal sealed class FakeFocus : IFocusProbe
{
    public int? Foreground { get; set; }
    public bool Supported { get; set; } = true;
    public bool BringToFrontWorks { get; set; }
    public int BringToFrontCalls;

    public bool IsSupported => Supported;

    public int? ForegroundPid() => Foreground;

    public bool TryBringToFront(int pid)
    {
        BringToFrontCalls++;
        if (BringToFrontWorks) Foreground = pid;
        return BringToFrontWorks;
    }

    public void Start()
    {
    }

    public event Action? ForegroundChanged;

    public void Focus(int? pid)
    {
        Foreground = pid;
        ForegroundChanged?.Invoke();
    }

    public void Dispose()
    {
    }
}

public sealed class InputServiceTests
{
    private const int GamePid = 4242;
    private const string Owner = "conn-1";

    private readonly RecordingSink _sink = new();
    private readonly FakeFocus _focus = new() { Foreground = GamePid };
    private readonly FakeLocator _locator = new() { Running = [new RunningGame(GamePid, null, "LIVE")] };
    private readonly GameMonitor _game;

    public InputServiceTests()
    {
        _game = new GameMonitor(_locator, "auto");
        _game.Refresh(rescanInstalls: true);
    }

    private InputService Service(bool bringToFront = false, bool selfElevated = false, IInputSink? sink = null, TelemetryStore? store = null, Func<bool>? skipFocusCheck = null, Func<bool>? blockSystemKeys = null) =>
        new(sink ?? _sink, _focus, _game, store, () => bringToFront, selfElevated: selfElevated, skipFocusCheck: skipFocusCheck, blockSystemKeys: blockSystemKeys);

    private static KeyCombo Keys(string key, params string[] modifiers) => new(modifiers, key);

    /// <summary>Waits for a condition the service reaches on its own (it runs presses in the background).</summary>
    private static async Task Eventually(Func<bool> condition, int timeoutMs = 3000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!condition())
        {
            if (DateTime.UtcNow > until) Assert.Fail("Timed out waiting for the condition.");
            await Task.Delay(5, TestContext.Current.CancellationToken);
        }
    }

    [Theory]
    [InlineData("sc_e05b")] // Windows keys
    [InlineData("SC_E05C")]
    [InlineData("sc_e05e")] // power, sleep, wake
    [InlineData("sc_e05f")]
    [InlineData("sc_e063")]
    [InlineData("escape", "lctrl")] // opens Start
    [InlineData("escape", "rctrl", "lshift")]
    [InlineData("sc_01", "lctrl")] // Escape by its scan code
    public void System_keys_are_refused(string key, params string[] modifiers)
    {
        var service = Service();
        var combo = Keys(key, modifiers);
        InputAction[] actions =
        [
            new TapAction(combo),
            new HoldAction(combo),
            new LongPressAction(Keys("a"), combo, 400),
            new LongPressAction(combo, Keys("a"), 400),
            new SequenceAction([new SequenceStep(Keys("a"), 0), new SequenceStep(combo, 0)]),
        ];
        foreach (var action in actions)
        {
            var result = service.Press(Owner, "p1", action);
            Assert.False(result.Ok);
            Assert.Equal(PressRejection.BlockedKey, result.Reason);
        }
        Assert.Equal(0, service.ActivePresses);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task System_keys_are_sent_once_the_block_is_off()
    {
        var block = true;
        var service = Service(blockSystemKeys: () => block);
        Assert.Equal(PressRejection.BlockedKey, service.Press(Owner, "p1", new TapAction(Keys("sc_e05b"))).Reason);
        block = false;
        Assert.True(service.Press(Owner, "p2", new TapAction(Keys("sc_e05b"))).Ok);
        await Eventually(() => _sink.Events.Length == 2);
        Assert.Equal(["E0 5B↓", "E0 5B↑"], _sink.Events);
    }

    [Fact]
    public async Task Ctrl_held_by_one_button_and_escape_on_another_is_refused_too()
    {
        var service = Service();
        service.Press(Owner, "ctrl", new HoldAction(Keys("lctrl")));
        await Eventually(() => _sink.Events.Length == 1);

        service.Press("another device", "esc", new TapAction(Keys("escape")));
        await Eventually(() => service.ActivePresses == 1);
        Assert.Equal(["1D↓"], _sink.Events);

        // Escape alone still works.
        service.Release(Owner, "ctrl");
        await Eventually(() => service.ActivePresses == 0);
        service.Press(Owner, "esc", new TapAction(Keys("escape")));
        await Eventually(() => _sink.Events.Length == 4);
        Assert.Equal(["1D↓", "1D↑", "01↓", "01↑"], _sink.Events);
    }

    [Fact]
    public async Task One_viewer_can_only_have_so_many_presses_running()
    {
        var service = Service();
        for (var i = 0; i < InputLimits.MaxPressesPerOwner; i++) Assert.True(service.Press(Owner, $"p{i}", new HoldAction(Keys("w"))).Ok);

        Assert.Equal(PressRejection.TooMany, service.Press(Owner, "one more", new HoldAction(Keys("w"))).Reason);
        // A repeated id is still the same press, and other viewers aren't affected.
        Assert.True(service.Press(Owner, "p0", new HoldAction(Keys("w"))).Ok);
        Assert.True(service.Press("another device", "p0", new HoldAction(Keys("w"))).Ok);

        service.ReleaseOwner(Owner);
        await Eventually(() => service.ActivePresses == 1);
        Assert.True(service.Press(Owner, "again", new HoldAction(Keys("w"))).Ok);
        service.ReleaseAll();
    }

    [Fact]
    public async Task Tap_presses_modifiers_first_and_releases_in_reverse()
    {
        var service = Service();
        var result = service.Press(Owner, "p1", new TapAction(Keys("c", "lalt", "lshift")));
        Assert.True(result.Ok);

        await Eventually(() => _sink.Events.Length == 6);
        Assert.Equal(["38↓", "2A↓", "2E↓", "2E↑", "2A↑", "38↑"], _sink.Events);
        await Eventually(() => service.ActivePresses == 0);
    }

    [Fact]
    public async Task Tap_holds_the_key_at_least_the_minimum_time()
    {
        var service = Service();
        var started = DateTime.UtcNow;
        service.Press(Owner, "p1", new TapAction(Keys("n"), DurationMs: 0));
        await Eventually(() => _sink.Events.Length == 2);
        Assert.True(DateTime.UtcNow - started >= TimeSpan.FromMilliseconds(InputLimits.MinHoldMs - 5));
    }

    [Fact]
    public async Task Hold_keeps_the_key_down_until_released()
    {
        var service = Service();
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        await Task.Delay(150, TestContext.Current.CancellationToken);
        Assert.Equal(["11↓"], _sink.Events);

        service.Release(Owner, "p1");
        await Eventually(() => _sink.Events.Length == 2);
        Assert.Equal(["11↓", "11↑"], _sink.Events);
    }

    [Fact]
    public async Task Long_press_released_early_taps_the_short_combo()
    {
        var service = Service();
        service.Press(Owner, "p1", new LongPressAction(Keys("a"), Keys("b"), ThresholdMs: 400));
        service.Release(Owner, "p1");
        await Eventually(() => _sink.Events.Length == 2);
        Assert.Equal(["1E↓", "1E↑"], _sink.Events);
    }

    [Fact]
    public async Task Long_press_held_past_the_threshold_holds_the_long_combo()
    {
        var service = Service();
        service.Press(Owner, "p1", new LongPressAction(Keys("a"), Keys("b"), ThresholdMs: 100));
        await Eventually(() => _sink.Events.Length == 1);
        Assert.Equal(["30↓"], _sink.Events);

        service.Release(Owner, "p1");
        await Eventually(() => _sink.Events.Length == 2);
        Assert.Equal(["30↓", "30↑"], _sink.Events);
    }

    [Fact]
    public async Task Sequence_taps_each_step_in_order()
    {
        var service = Service();
        service.Press(Owner, "p1", new SequenceAction([new SequenceStep(Keys("1"), 0), new SequenceStep(Keys("2"), 20)]));
        await Eventually(() => service.ActivePresses == 0 && _sink.Events.Length == 4);
        Assert.Equal(["02↓", "02↑", "03↓", "03↑"], _sink.Events);
    }

    [Fact]
    public async Task Sequence_stops_when_the_game_loses_focus()
    {
        var service = Service();
        service.Press(Owner, "p1", new SequenceAction([new SequenceStep(Keys("1"), 0), new SequenceStep(Keys("2"), 300)]));
        await Eventually(() => _sink.Events.Length == 2);
        _focus.Focus(1);
        await Eventually(() => service.ActivePresses == 0, 2000);
        Assert.Equal(["02↓", "02↑"], _sink.Events);
    }

    // ---- Sequences with game actions ----

    private readonly FakeGameActions _actions = new();
    private readonly System.Collections.Concurrent.ConcurrentQueue<PressOutcome> _outcomes = new();

    private InputService WithActions(Func<bool>? gameRunning = null) =>
        new(_sink, _focus, _game, gameActions: new GameActionService(_actions, gameRunning ?? (() => true), () => true, (_, outcome) =>
        {
            _outcomes.Enqueue(outcome);
            return Task.CompletedTask;
        }));

    private static SequenceStep Does(string action, int delayMs = 0, int? holdMs = null) => new(null, delayMs, action, holdMs);

    [Fact]
    public async Task Sequence_of_game_actions_needs_no_focus_and_reports_once()
    {
        _focus.Focus(1);
        var service = WithActions();
        Assert.True(service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_nav"), Does("v_set_quantum_mode", 20, 300)])).Ok);
        service.Release(Owner, "p1");
        await Eventually(() => !_outcomes.IsEmpty && service.ActivePresses == 0);
        Assert.Equal([("v_master_mode_set_nav", null), ("v_set_quantum_mode", 300)], _actions.Triggered);
        Assert.Equal([new PressOutcome("p1", true)], _outcomes);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task Sequence_mixes_actions_and_keys_in_order()
    {
        var service = WithActions();
        var keysAtAction = -1;
        _actions.Before = () =>
        {
            keysAtAction = _sink.Events.Length;
            return Task.CompletedTask;
        };
        service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_scm"), new SequenceStep(Keys("2"), 20)]));
        await Eventually(() => !_outcomes.IsEmpty);
        Assert.Equal(0, keysAtAction);
        Assert.Equal(["03↓", "03↑"], _sink.Events);
        Assert.True(_outcomes.Single().Ok);
    }

    [Fact]
    public void Sequence_with_a_key_does_nothing_at_all_without_focus()
    {
        _focus.Focus(1);
        var service = WithActions();
        Assert.Equal(PressRejection.NotFocused, service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_scm"), new SequenceStep(Keys("2"), 0)])).Reason);
        Assert.Empty(_actions.Triggered);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task Sequence_stops_at_the_step_the_game_refuses()
    {
        _actions.Answer = new(Sc.Game.Telemetry.V1.TriggerGameActionStatus.MapInactive);
        var service = WithActions();
        service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_scm"), Does("v_set_guns_mode"), new SequenceStep(Keys("2"), 0)]));
        await Eventually(() => !_outcomes.IsEmpty);
        Assert.Equal(PressRejection.ActionUnavailable, _outcomes.Single().Reason);
        Assert.Single(_actions.Triggered);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task Sequence_reports_a_key_that_can_no_longer_be_sent()
    {
        var service = WithActions();
        service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_scm"), new SequenceStep(Keys("2"), 200)]));
        await Eventually(() => _actions.Triggered.Length == 1);
        _focus.Focus(1);
        await Eventually(() => !_outcomes.IsEmpty);
        Assert.Equal(PressRejection.NotFocused, _outcomes.Single().Reason);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task Sequence_of_game_actions_ends_with_its_connection()
    {
        var service = WithActions();
        service.Press(Owner, "p1", new SequenceAction([Does("v_master_mode_set_scm"), Does("v_set_guns_mode", 200)]));
        await Eventually(() => _actions.Triggered.Length == 1);
        service.ReleaseOwner(Owner);
        await Eventually(() => service.ActivePresses == 0);
        await Task.Delay(300, TestContext.Current.CancellationToken);
        Assert.Single(_actions.Triggered);
        Assert.Empty(_outcomes);
    }

    [Fact]
    public void Sequence_of_game_actions_needs_a_game() =>
        Assert.Equal(PressRejection.GameNotRunning, WithActions(() => false).Press(Owner, "p1", new SequenceAction([Does("v_lights")])).Reason);

    [Fact]
    public async Task Sequence_of_keys_reports_nothing()
    {
        var service = WithActions();
        service.Press(Owner, "p1", new SequenceAction([new SequenceStep(Keys("1"), 0)]));
        await Eventually(() => service.ActivePresses == 0 && _sink.Events.Length == 2);
        Assert.Empty(_outcomes);
    }

    [Fact]
    public void Sequence_steps_have_either_keys_or_an_action()
    {
        var service = WithActions();
        foreach (var step in new[] { new SequenceStep(Keys("1"), 0, "v_lights"), new SequenceStep(null, 0), Does(""), Does("v lights"), Does("v_lights", holdMs: 0) })
        {
            Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p1", new SequenceAction([step])));
        }
        Assert.Empty(_actions.Triggered);
    }

    [Fact]
    public async Task Shared_modifiers_stay_down_until_the_last_press_lets_go()
    {
        var service = Service();
        service.Press(Owner, "a", new HoldAction(Keys("1", "lalt")));
        service.Press(Owner, "b", new HoldAction(Keys("2", "lalt")));
        await Eventually(() => _sink.Events.Length == 3);
        // The presses run side by side: lalt goes down once, first; the keys in either order.
        Assert.Equal("38↓", _sink.Events[0]);
        Assert.Equal(["02↓", "03↓"], _sink.Events[1..].Order());

        service.Release(Owner, "a");
        await Eventually(() => _sink.Events.Length == 4);
        Assert.DoesNotContain("38↑", _sink.Events);

        service.Release(Owner, "b");
        await Eventually(() => _sink.Events.Length == 6);
        Assert.Equal("38↑", _sink.Events[^1]);
    }

    [Fact]
    public void Rejects_when_input_is_unsupported() =>
        Assert.Equal(new PressResult(false, PressRejection.Unsupported),
            Service(sink: new RecordingSink(supported: false)).Press(Owner, "p", new TapAction(Keys("n"))));

    [Fact]
    public void Rejects_when_the_game_is_not_running()
    {
        _locator.Running = [];
        _game.Refresh(rescanInstalls: false);
        Assert.Equal(PressRejection.GameNotRunning, Service().Press(Owner, "p", new TapAction(Keys("n"))).Reason);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public void Rejects_when_the_game_is_elevated_and_this_app_is_not()
    {
        _locator.Running = [new RunningGame(GamePid, null, "LIVE", Elevated: true)];
        _game.Refresh(rescanInstalls: false);
        Assert.Equal(PressRejection.GameElevated, Service().Press(Owner, "p", new TapAction(Keys("n"))).Reason);
        Assert.True(Service(selfElevated: true).Press(Owner, "q", new TapAction(Keys("n"))).Ok);
    }

    [Fact]
    public void Rejects_when_the_game_is_not_focused()
    {
        _focus.Foreground = 1;
        Assert.Equal(PressRejection.NotFocused, Service().Press(Owner, "p", new TapAction(Keys("n"))).Reason);
        Assert.Equal(0, _focus.BringToFrontCalls);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public void Brings_the_game_to_the_front_when_enabled()
    {
        _focus.Foreground = 1;
        _focus.BringToFrontWorks = true;
        Assert.True(Service(bringToFront: true).Press(Owner, "p", new TapAction(Keys("n"))).Ok);
        Assert.Equal(1, _focus.BringToFrontCalls);
    }

    [Fact]
    public async Task Sends_to_the_front_window_when_the_focus_check_is_off()
    {
        _focus.Foreground = 1;
        var skip = true;
        var service = Service(bringToFront: true, skipFocusCheck: () => skip);
        Assert.True(service.Press(Owner, "p", new TapAction(Keys("n"))).Ok);
        await Eventually(() => _sink.Events.Length == 2);
        // Nothing is brought to the front: the keys go wherever the user is.
        Assert.Equal(0, _focus.BringToFrontCalls);

        // Read on each press: turning it back on applies at once.
        skip = false;
        _focus.BringToFrontWorks = false;
        Assert.Equal(PressRejection.NotFocused, service.Press(Owner, "q", new TapAction(Keys("n"))).Reason);
    }

    [Fact]
    public void Skipping_the_focus_check_keeps_the_other_checks()
    {
        _locator.Running = [new RunningGame(GamePid, null, "LIVE", Elevated: true)];
        _game.Refresh(rescanInstalls: false);
        Assert.Equal(PressRejection.GameElevated, Service(skipFocusCheck: () => true).Press(Owner, "p", new TapAction(Keys("n"))).Reason);

        _locator.Running = [];
        _game.Refresh(rescanInstalls: false);
        Assert.Equal(PressRejection.GameNotRunning, Service(skipFocusCheck: () => true).Press(Owner, "q", new TapAction(Keys("n"))).Reason);
        Assert.Empty(_sink.Events);
    }

    [Fact]
    public async Task Status_says_whether_the_focus_check_is_on()
    {
        var store = new TelemetryStore(["vehicle"], "127.0.0.1:2942", "bundled", 10);
        var skip = false;
        var service = Service(store: store, skipFocusCheck: () => skip);
        await service.StartAsync(TestContext.Current.CancellationToken);
        Assert.True(store.Status.Input.FocusCheck);

        skip = true;
        service.RefreshStatus();
        Assert.False(store.Status.Input.FocusCheck);
    }

    [Fact]
    public async Task Keys_that_are_down_lift_when_another_window_comes_to_the_front()
    {
        var service = Service();
        await service.StartAsync(TestContext.Current.CancellationToken);
        service.Press(Owner, "p1", new HoldAction(Keys("w", "lshift")));
        service.Press("other", "p1", new HoldAction(Keys("s")));
        await Eventually(() => _sink.Held.Count == 3);

        _focus.Focus(1);
        Assert.Empty(_sink.Held);
        await Eventually(() => service.ActivePresses == 0);

        // The finger is still down: the key stays up when the game comes back, until it presses again.
        _focus.Focus(GamePid);
        service.Release(Owner, "p1");
        Assert.Empty(_sink.Held);
        service.Press(Owner, "p2", new HoldAction(Keys("w")));
        await Eventually(() => _sink.Held.Count == 1);
    }

    [Fact]
    public async Task Keys_stay_down_while_windows_names_no_front_window()
    {
        var service = Service();
        await service.StartAsync(TestContext.Current.CancellationToken);
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        await Eventually(() => _sink.Held.Count == 1);
        _focus.Focus(null);
        _focus.Focus(GamePid);
        Assert.Single(_sink.Held);
        Assert.Equal(1, service.ActivePresses);
    }

    [Fact]
    public async Task Keys_stay_down_without_the_focus_check()
    {
        var service = Service(skipFocusCheck: () => true);
        await service.StartAsync(TestContext.Current.CancellationToken);
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        await Eventually(() => _sink.Held.Count == 1);
        _focus.Focus(1);
        Assert.Single(_sink.Held);
        service.Release(Owner, "p1");
        await Eventually(() => _sink.Held.Count == 0);
    }

    [Fact]
    public async Task A_key_pressed_just_as_focus_moves_is_lifted()
    {
        // The focus moves between the guard and the key going down: no event comes after it.
        var service = Service();
        _sink.OnKeyDown = () => _focus.Foreground = 1;
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        await Eventually(() => _sink.Events.Length == 2);
        Assert.Equal(["11↓", "11↑"], _sink.Events);
        await Eventually(() => service.ActivePresses == 0);
    }

    [Fact]
    public async Task Release_owner_lifts_only_that_owners_keys()
    {
        var service = Service();
        service.Press(Owner, "p1", new HoldAction(Keys("w", "lshift")));
        service.Press("other", "p1", new HoldAction(Keys("s")));
        await Eventually(() => _sink.Events.Length == 3);

        service.ReleaseOwner(Owner);
        await Eventually(() => _sink.Events.Length == 5);
        Assert.Equal(["11↑", "2A↑"], _sink.Events[3..]);
        Assert.Equal([new ScanCode(0x1F)], _sink.Held);
        await Eventually(() => service.ActivePresses == 1);
    }

    [Fact]
    public async Task Release_all_lifts_everything()
    {
        var service = Service();
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        service.Press("other", "p1", new HoldAction(Keys("s")));
        await Eventually(() => _sink.Events.Length == 2);

        await service.StopAsync(TestContext.Current.CancellationToken);
        Assert.Empty(_sink.Held);
        await Eventually(() => service.ActivePresses == 0);
    }

    [Fact]
    public async Task A_repeated_press_id_is_ignored()
    {
        var service = Service();
        service.Press(Owner, "p1", new HoldAction(Keys("w")));
        service.Press(Owner, "p1", new HoldAction(Keys("s")));
        await Task.Delay(100, TestContext.Current.CancellationToken);
        Assert.Equal(["11↓"], _sink.Events);
        service.Release(Owner, "p1");
    }

    [Theory]
    [InlineData("nope")]
    [InlineData("")]
    public void Rejects_unknown_keys(string key) =>
        Assert.Throws<InvalidInputActionException>(() => Service().Press(Owner, "p", new TapAction(new KeyCombo([], key))));

    [Fact]
    public void Rejects_bad_actions()
    {
        var service = Service();
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new TapAction(Keys("n", "lalt", "lctrl", "lshift", "rshift"))));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new TapAction(Keys("n", "space"))));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new TapAction(Keys("n"), DurationMs: 60_000)));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new LongPressAction(Keys("a"), Keys("b"), 10)));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new SequenceAction([])));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", new ScAction("v_toggle_landing_system")));
        Assert.Throws<InvalidInputActionException>(() => service.Press(Owner, "p", null));
    }

    [Fact]
    public async Task Publishes_focus_and_elevation_in_the_status()
    {
        var store = new TelemetryStore(["vehicle"], "127.0.0.1:2942", "bundled", 10);
        var changes = 0;
        store.InputChanged += () => changes++;
        var service = Service(store: store);
        await service.StartAsync(TestContext.Current.CancellationToken);
        Assert.Equal(new InputStatus { Supported = true, GameFocused = true }, store.Status.Input);

        _focus.Focus(1);
        Assert.False(store.Status.Input.GameFocused);
        Assert.Equal(2, changes);

        _focus.Focus(1);
        Assert.Equal(2, changes); // unchanged: no event
    }

    [Fact]
    public async Task A_sequence_that_starts_with_a_delay_checks_focus_after_it()
    {
        var service = Service();
        service.Press(Owner, "p1", new SequenceAction([new SequenceStep(Keys("1"), 200)]));
        _focus.Focus(1);
        await Eventually(() => service.ActivePresses == 0, 2000);
        Assert.Empty(_sink.Events);
    }
}

public sealed class WindowsFocusProbeTests
{
    [Fact]
    public void Starts_its_hook_thread_reads_the_foreground_and_stops()
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "Windows only");
        using var probe = new WindowsFocusProbe();
        probe.Start();
        probe.Start(); // a second start is a no-op
        // No desktop (e.g. CI) means no foreground window; either way it mustn't throw.
        var pid = probe.ForegroundPid();
        Assert.True(pid is null or > 0);
        Assert.False(probe.TryBringToFront(int.MaxValue));
    }

    [Fact]
    public void Reads_whether_a_process_is_elevated()
    {
        Assert.SkipUnless(OperatingSystem.IsWindows(), "Windows only");
        Assert.Equal(Environment.IsPrivilegedProcess, WindowsProcessInfo.TryIsElevated(Environment.ProcessId));
    }
}

public sealed class KeyNamesTests
{
    [Theory]
    [InlineData("n", 0x31, false)]
    [InlineData("N", 0x31, false)]
    [InlineData("q", 0x10, false)]
    [InlineData("m", 0x32, false)]
    [InlineData("1", 0x02, false)]
    [InlineData("0", 0x0B, false)]
    [InlineData("f1", 0x3B, false)]
    [InlineData("f12", 0x58, false)]
    [InlineData("f13", 0x64, false)]
    [InlineData("np_1", 0x4F, false)]
    [InlineData("np_enter", 0x1C, true)]
    [InlineData("ralt", 0x38, true)]
    [InlineData("rctrl", 0x1D, true)]
    [InlineData("up", 0x48, true)]
    [InlineData("space", 0x39, false)]
    [InlineData("oem_102", 0x56, false)]
    public void Maps_star_citizen_names_to_scan_codes(string name, int code, bool extended)
    {
        Assert.True(KeyNames.TryGet(name, out var scan));
        Assert.Equal(new ScanCode((ushort)code, extended), scan);
    }

    [Theory]
    [InlineData("sc_56", 0x56, false)]
    [InlineData("sc_01", 0x01, false)]
    [InlineData("sc_7f", 0x7F, false)]
    [InlineData("sc_e05b", 0x5B, true)]
    [InlineData("SC_E05D", 0x5D, true)]
    public void Maps_raw_scan_codes(string name, int code, bool extended)
    {
        Assert.True(KeyNames.TryGet(name, out var scan));
        Assert.Equal(new ScanCode((ushort)code, extended), scan);
    }

    [Theory]
    [InlineData("kb1_n")]
    [InlineData("sc_00")]
    [InlineData("sc_80")]
    [InlineData("sc_zz")]
    [InlineData("sc_5")]
    [InlineData("sc_056")]
    [InlineData("sc_e1")]
    [InlineData("sc_e11d")]
    [InlineData("sc_e000")]
    [InlineData("sc_")]
    public void Unknown_names_are_not_found(string name) => Assert.False(KeyNames.TryGet(name, out _));

    [Fact]
    public void Every_name_has_a_distinct_scan_code() =>
        Assert.Equal(KeyNames.All.Count(), KeyNames.All.Select(n => KeyNames.TryGet(n, out var c) ? c : default).Distinct().Count());
}
