using System.Collections.Concurrent;
using Grpc.Core;
using Sc.Game.Telemetry.V1;
using HorizonMFD.Core.Game;
using HorizonMFD.Core.Grpc;
using HorizonMFD.Core.Input;

namespace HorizonMFD.Tests;

/// <summary>A game that records the actions it is asked for.</summary>
internal sealed class FakeGameActions : IGameActions
{
    private readonly ConcurrentQueue<(string Name, int? HoldMs)> _triggered = new();

    public (string Name, int? HoldMs)[] Triggered => [.. _triggered];
    public TriggerAnswer Answer { get; set; } = new(TriggerGameActionStatus.Ok);
    public IReadOnlyList<GameAction>? Actions { get; set; }

    /// <summary>Awaited before an action counts as triggered.</summary>
    public Func<Task>? Before { get; set; }

    public async Task<TriggerAnswer> TriggerAsync(string name, int? holdMs, CancellationToken ct)
    {
        if (Before is { } before) await before();
        _triggered.Enqueue((name, holdMs));
        return Answer;
    }

    public Task<IReadOnlyList<GameAction>?> ListAsync(CancellationToken ct) => Task.FromResult(Actions);
}

public sealed class GameActionServiceTests
{
    private const string Owner = "conn-1";

    private readonly FakeGameActions _game = new();
    private readonly ConcurrentQueue<(string Owner, PressOutcome Outcome)> _outcomes = new();
    private readonly ManualTime _time = new();
    private bool _running = true;
    private bool? _allowed = true;
    private int _next;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>A clock for the gap between taps; timers still run in real time.</summary>
    private sealed class ManualTime : TimeProvider
    {
        private long _ms;
        public override long TimestampFrequency => 1000;
        public override long GetTimestamp() => Volatile.Read(ref _ms);
        public void Advance(int ms) => Interlocked.Add(ref _ms, ms);
    }

    private GameActionService Service() => new(_game, () => _running, () => _allowed, (owner, outcome) =>
    {
        _outcomes.Enqueue((owner, outcome));
        return Task.CompletedTask;
    }, _time);

    private async Task<PressOutcome> Outcome()
    {
        var until = DateTime.UtcNow.AddSeconds(5);
        (string, PressOutcome Outcome) next;
        while (!_outcomes.TryDequeue(out next))
        {
            if (DateTime.UtcNow > until) Assert.Fail("No outcome was reported.");
            await Task.Delay(5, Ct);
        }
        return next.Outcome;
    }

    private async Task<PressOutcome> Tap(GameActionService service, ScAction action, string button = "a", string owner = Owner)
    {
        var id = $"p{++_next}";
        Assert.True(service.Press(owner, id, button, action).Ok);
        service.Release(owner, id);
        var outcome = await Outcome();
        Assert.Equal(id, outcome.PressId);
        return outcome;
    }

    private static ScAction Confirmed(string mode, int? ms = null, string name = "v_eject") => new(name, Confirm: new ActionConfirm(mode, ms));

    [Fact]
    public async Task Triggers_once_and_reports_it()
    {
        var service = Service();
        Assert.True((await Tap(service, new ScAction("v_invoke_ping", 800))).Ok);
        Assert.Equal([("v_invoke_ping", 800)], _game.Triggered);
        Assert.Equal(0, service.ActivePresses);
    }

    [Fact]
    public void Picks_the_off_action_only_while_on_and_only_with_one()
    {
        var pair = new ScAction("v_lights_on", OffAction: "v_lights_off", Confirm: new ActionConfirm(ActionConfirm.Hold));
        Assert.Equal("v_lights_on", pair.For(false).Action);
        Assert.Equal("v_lights_off", pair.For(true).Action);
        Assert.Equal(pair.Confirm, pair.For(true).Confirm);
        Assert.Equal("v_lights", new ScAction("v_lights").For(true).Action);
    }

    [Theory]
    [InlineData("")]
    [InlineData("v lights")]
    public void Refuses_a_bad_off_action_before_it_is_needed(string name) =>
        Assert.Throws<InvalidInputActionException>(() => Service().Press(Owner, "p", "a", new ScAction("v_lights_on", OffAction: name)));

    [Fact]
    public async Task Asks_again_when_the_state_changed_between_two_taps()
    {
        var service = Service();
        var pair = new ScAction("v_power_set_on", OffAction: "v_power_set_off", Confirm: new ActionConfirm(ActionConfirm.Tap));
        Assert.NotNull((await Tap(service, pair.For(true))).ArmedMs);
        _time.Advance(500);
        Assert.NotNull((await Tap(service, pair.For(false))).ArmedMs);
        Assert.Empty(_game.Triggered);
        _time.Advance(500);
        Assert.Null((await Tap(service, pair.For(false))).ArmedMs);
        Assert.Equal([("v_power_set_on", null)], _game.Triggered);
    }

    [Fact]
    public void Needs_a_running_game()
    {
        _running = false;
        Assert.Equal(PressRejection.GameNotRunning, Service().Press(Owner, "p", "a", new ScAction("v_lights")).Reason);
        Assert.Empty(_game.Triggered);
    }

    [Theory]
    [InlineData(TriggerGameActionStatus.UnknownAction, PressRejection.UnknownAction)]
    [InlineData(TriggerGameActionStatus.MapInactive, PressRejection.ActionUnavailable)]
    [InlineData(TriggerGameActionStatus.RateLimited, PressRejection.RateLimited)]
    [InlineData(TriggerGameActionStatus.HoldNotAllowed, PressRejection.ActionFailed)]
    [InlineData(TriggerGameActionStatus.Failed, PressRejection.ActionFailed)]
    [InlineData(TriggerGameActionStatus.Filtered, PressRejection.ActionFailed)]
    [InlineData(TriggerGameActionStatus.Unspecified, PressRejection.ActionFailed)]
    public async Task Says_what_the_game_answered(TriggerGameActionStatus status, string reason)
    {
        _game.Answer = new TriggerAnswer(status, Message: "why");
        var outcome = await Tap(Service(), new ScAction("v_lights"));
        Assert.False(outcome.Ok);
        Assert.Equal(reason, outcome.Reason);
        Assert.Equal("why", outcome.Detail);
    }

    [Theory]
    [InlineData(StatusCode.Unimplemented, PressRejection.ActionsUnsupported)]
    [InlineData(StatusCode.PermissionDenied, PressRejection.ActionsOff)]
    [InlineData(StatusCode.Unavailable, PressRejection.NotConnected)]
    [InlineData(StatusCode.Unauthenticated, PressRejection.NotConnected)]
    [InlineData(StatusCode.DeadlineExceeded, PressRejection.ActionFailed)]
    public async Task Says_why_the_call_failed(StatusCode error, string reason)
    {
        _game.Answer = new TriggerAnswer(null, error);
        Assert.Equal(reason, (await Tap(Service(), new ScAction("v_lights"))).Reason);
    }

    [Fact]
    public async Task An_unclear_refusal_is_put_down_to_the_setting_when_it_is_off()
    {
        _allowed = null;
        _game.Answer = new TriggerAnswer(TriggerGameActionStatus.Failed);
        Assert.Equal(PressRejection.ActionsOff, (await Tap(Service(), new ScAction("v_lights"))).Reason);
    }

    [Fact]
    public async Task Hold_to_confirm_sends_after_the_time_and_not_before()
    {
        var service = Service();
        Assert.Equal(PressRejection.NotHeld, (await Tap(service, Confirmed("hold", 400))).Reason);
        Assert.Empty(_game.Triggered);

        Assert.True(service.Press(Owner, "held", "a", Confirmed("hold", 400)).Ok);
        await Task.Delay(100, Ct);
        Assert.Empty(_game.Triggered);
        Assert.True((await Outcome()).Ok);
        service.Release(Owner, "held");
        Assert.Single(_game.Triggered);
    }

    [Fact]
    public async Task Hold_to_confirm_stops_when_the_viewer_goes_away()
    {
        var service = Service();
        service.Press(Owner, "held", "a", Confirmed("hold", 300));
        service.ReleaseOwner(Owner);
        await Task.Delay(500, Ct);
        Assert.Empty(_game.Triggered);
        Assert.Empty(_outcomes);
        Assert.Equal(0, service.ActivePresses);
    }

    [Fact]
    public async Task A_second_tap_in_time_confirms()
    {
        var service = Service();
        Assert.Equal(3000, (await Tap(service, Confirmed("tap"))).ArmedMs);
        Assert.Empty(_game.Triggered);
        _time.Advance(2900);
        var second = await Tap(service, Confirmed("tap"));
        Assert.True(second.Ok);
        Assert.Null(second.ArmedMs);
        Assert.Single(_game.Triggered);
        // Used up: the next tap is a first one again.
        _time.Advance(500);
        Assert.NotNull((await Tap(service, Confirmed("tap"))).ArmedMs);
        Assert.Single(_game.Triggered);
    }

    [Fact]
    public async Task A_second_tap_too_late_or_too_soon_does_not_confirm()
    {
        var service = Service();
        await Tap(service, Confirmed("tap", 1000));
        _time.Advance(1000);
        Assert.Equal(1000, (await Tap(service, Confirmed("tap", 1000))).ArmedMs);
        // A bounce of the finger: still armed, for what is left.
        _time.Advance(100);
        Assert.Equal(900, (await Tap(service, Confirmed("tap", 1000))).ArmedMs);
        Assert.Empty(_game.Triggered);
        _time.Advance(300);
        Assert.Null((await Tap(service, Confirmed("tap", 1000))).ArmedMs);
        Assert.Single(_game.Triggered);
    }

    [Fact]
    public async Task A_tap_only_confirms_the_same_button_action_and_viewer()
    {
        var service = Service();
        await Tap(service, Confirmed("tap"));
        _time.Advance(500);
        Assert.NotNull((await Tap(service, Confirmed("tap"), button: "b")).ArmedMs);
        Assert.NotNull((await Tap(service, Confirmed("tap"), owner: "conn-2")).ArmedMs);
        Assert.NotNull((await Tap(service, Confirmed("tap", name: "v_self_destruct"))).ArmedMs);
        service.ReleaseOwner(Owner);
        _time.Advance(500);
        Assert.NotNull((await Tap(service, Confirmed("tap", name: "v_self_destruct"))).ArmedMs);
        Assert.Empty(_game.Triggered);
    }

    [Fact]
    public async Task One_viewer_can_only_have_so_many_presses_running()
    {
        var answer = new TaskCompletionSource();
        _game.Before = () => answer.Task;
        var service = Service();
        for (var i = 0; i < InputLimits.MaxPressesPerOwner; i++) Assert.True(service.Press(Owner, $"p{i}", "a", new ScAction("v_lights")).Ok);
        Assert.Equal(PressRejection.TooMany, service.Press(Owner, "more", "a", new ScAction("v_lights")).Reason);
        Assert.True(service.Press("conn-2", "p", "a", new ScAction("v_lights")).Ok);
        answer.SetResult();
        for (var i = 0; i <= InputLimits.MaxPressesPerOwner; i++) await Outcome();
    }

    public static TheoryData<ScAction> Malformed =>
    [
        new ScAction(""),
        new ScAction(null!),
        new ScAction("v_lights; quit"),
        new ScAction(new string('a', 65)),
        new ScAction("v_lights", 0),
        new ScAction("v_lights", 60_000),
        new ScAction("v_lights", Confirm: new ActionConfirm("ask")),
        new ScAction("v_lights", Confirm: new ActionConfirm(null!)),
        new ScAction("v_lights", Confirm: new ActionConfirm("hold", 10)),
        new ScAction("v_lights", Confirm: new ActionConfirm("tap", 60_000)),
    ];

    [Theory]
    [MemberData(nameof(Malformed), DisableDiscoveryEnumeration = true)]
    public void Malformed_actions_are_refused(ScAction action) =>
        Assert.Throws<InvalidInputActionException>(() => Service().Press(Owner, "p", "a", action));
}

public sealed class GameActionClientTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Triggers_and_lists_with_the_passphrase()
    {
        await using var server = await FakeGameServer.StartAsync(passphrase: "secret");
        using var client = new GameActionClient(new TelemetryTarget(server.Address, passphrase: () => "secret"));

        var answer = await client.TriggerAsync("v_lights", null, Ct);
        Assert.Equal(TriggerGameActionStatus.Ok, answer.Status);
        Assert.Equal("from the game", answer.Message);
        await client.TriggerAsync("v_invoke_ping", 500, Ct);
        Assert.False(server.Triggered[0].HasHoldMs);
        Assert.Equal(500u, server.Triggered[1].HoldMs);
        Assert.Equal([new GameAction("v_invoke_ping", "spaceship_radar", true)], await client.ListAsync(Ct));

        using var stranger = new GameActionClient(new TelemetryTarget(server.Address, passphrase: () => null));
        Assert.Equal(StatusCode.Unauthenticated, (await stranger.TriggerAsync("v_lights", null, Ct)).Error);
        Assert.Null(await stranger.ListAsync(Ct));
    }

    [Fact]
    public async Task Reports_a_build_without_actions_and_a_game_that_is_gone()
    {
        var server = await FakeGameServer.StartAsync();
        server.HasActions = false;
        using var client = new GameActionClient(new TelemetryTarget(server.Address, passphrase: () => null));
        Assert.Equal(StatusCode.Unimplemented, (await client.TriggerAsync("v_lights", null, Ct)).Error);
        await server.DisposeAsync();
        Assert.Equal(StatusCode.Unavailable, (await client.TriggerAsync("v_lights", null, Ct)).Error);
        Assert.Null(await client.ListAsync(Ct));
    }

    [Fact]
    public async Task Gives_up_on_a_game_that_does_not_answer_without_trying_again()
    {
        await using var server = await FakeGameServer.StartAsync();
        server.TriggerDelay = TimeSpan.FromSeconds(30);
        using var client = new GameActionClient(new TelemetryTarget(server.Address, passphrase: () => null));
        Assert.Equal(StatusCode.DeadlineExceeded, (await client.TriggerAsync("v_lights", null, Ct)).Error);
        Assert.Single(server.Triggered);
    }

    [Fact]
    public async Task Follows_the_target()
    {
        await using var first = await FakeGameServer.StartAsync("first");
        await using var second = await FakeGameServer.StartAsync("second");
        var target = new TelemetryTarget("auto", passphrase: () => null);
        using var client = new GameActionClient(target);
        target.Set(first.Address);
        await client.TriggerAsync("a", null, Ct);
        target.Set(second.Address);
        await client.TriggerAsync("b", null, Ct);
        Assert.Equal("a", Assert.Single(first.Triggered).ActionName);
        Assert.Equal("b", Assert.Single(second.Triggered).ActionName);
    }

    [Fact]
    public async Task An_address_that_can_not_be_used_is_not_connected()
    {
        using var client = new GameActionClient(new TelemetryTarget("not an address", passphrase: () => null));
        Assert.Equal(StatusCode.Unavailable, (await client.TriggerAsync("v_lights", null, Ct)).Error);
        Assert.Null(await client.ListAsync(Ct));
    }

    [Theory]
    [InlineData(null, null, null)]
    [InlineData("server.game.telemetry.trigger.actions.enabled = 1", null, true)]
    [InlineData("server.game.telemetry.trigger.actions.enabled 0", null, false)]
    [InlineData(null, "1", true)]
    [InlineData(null, "0", false)]
    [InlineData("server.game.telemetry.enabled = 1", "1", true)]
    public void Reads_whether_actions_are_allowed(string? cfg, string? profile, bool? expected)
    {
        var dir = TempDir.Create();
        if (cfg is not null) File.WriteAllText(Path.Combine(dir, "USER.cfg"), cfg);
        if (profile is not null)
        {
            var path = Path.Combine(dir, GamePaths.ProfileAttributesPath);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, $"""<Attributes><Attr name="{GamePaths.TriggerActionsAttribute}" value="{profile}"/></Attributes>""");
        }
        Assert.Equal(expected, GamePaths.ReadTriggerActions(dir));
    }
}
