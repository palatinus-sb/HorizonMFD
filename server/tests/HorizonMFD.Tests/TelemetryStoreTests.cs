using Sc.Game.Telemetry.V1;
using HorizonMFD.Core.Protos;
using HorizonMFD.Core.Store;
using EventType = Sc.Game.Telemetry.V1.GameEvent.Types.GameEventType;

namespace HorizonMFD.Tests;

public class TelemetryStoreTests
{
    private static TelemetryStore NewStore(int eventsBuffer = 100) =>
        new(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", eventsBuffer,
            revisionedFields: RevisionedFields.Find(Frames.Protos.Response));

    private static System.Text.Json.JsonElement ActorState(TelemetryStore store) =>
        store.GetSection("actor")!.Data!.Value.GetProperty("state");

    private static string? ContractTitle(TelemetryStore store) =>
        ActorState(store).TryGetProperty("tracked_contract", out var c) && c.TryGetProperty("details", out var d)
            ? d.GetProperty("title").GetString()
            : null;

    [Fact]
    public void Starts_empty_and_disconnected()
    {
        var store = NewStore();
        Assert.False(store.Status.Connected);
        Assert.All(store.GetAllSections().Values, s => Assert.Equal(SectionState.Empty, s));
        Assert.Empty(store.GetEvents());
    }

    [Fact]
    public void Ingest_updates_section_and_status()
    {
        var store = NewStore();
        StoreChange? change = null;
        store.Changed += c => change = c;

        store.Ingest(Frames.Decode(Frames.Actor()));

        var actor = store.GetSection("actor")!;
        Assert.NotNull(actor.Data);
        Assert.NotNull(actor.UpdatedAt);
        Assert.Equal(0, actor.UpdatedAt!.Value.Ticks % TimeSpan.TicksPerMillisecond);
        Assert.True(store.Status.Connected);
        Assert.Equal(1, store.Status.FramesReceived);
        Assert.Equal(actor.UpdatedAt, store.Status.ConnectedSince);
        Assert.Equal(["actor"], change!.Sections);
    }

    [Fact]
    public void Sections_keep_their_value_when_a_frame_omits_them()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor(seat: "first")));
        store.Ingest(Frames.Decode(Frames.Turret(true)));

        var seat = store.GetSection("actor")!.Data!.Value.GetProperty("state").GetProperty("seat_name").GetString();
        Assert.Equal("first", seat);
        Assert.NotNull(store.GetSection("turret")!.Data);
    }

    [Fact]
    public void Log_sections_are_served_but_are_not_telemetry()
    {
        var store = new TelemetryStore(Frames.Protos.SectionNames, "127.0.0.1:2942", "bundled", 10, logSections: ["log_a", "log_b"]);
        StoreChange? change = null;
        store.Changed += c => change = c;
        store.SetLogSection("log_a", System.Text.Json.JsonSerializer.SerializeToElement(new { x = 1 }));

        Assert.Equal(["log_a"], change!.Sections);
        Assert.Equal(1, store.GetSection("log_a")!.Data!.Value.GetProperty("x").GetInt32());
        Assert.Equal(SectionState.Empty, store.GetAllSections()["log_b"]);
        Assert.False(store.Status.Connected);
        Assert.Equal(0, store.Status.FramesReceived);
        Assert.Null(store.Status.LastFrameAt);
        Assert.Throws<ArgumentException>(() => store.SetLogSection("actor", default));

        // Another proto source keeps them; a section the game has under the same name wins.
        store.ResetSections(["actor", "log_b"], "reflection", null);
        Assert.Equal(["actor", "log_b", "log_a"], store.SectionNames);
        Assert.NotNull(store.GetSection("log_a")!.Data);
        change = null;
        store.SetLogSection("log_b", System.Text.Json.JsonSerializer.SerializeToElement(new { x = 2 }));
        Assert.Null(change);
        Assert.Null(store.GetSection("log_b")!.Data);
    }

    [Fact]
    public void Events_are_unwrapped_and_kept_in_a_ring_buffer()
    {
        var store = NewStore(eventsBuffer: 3);
        StoreChange? change = null;
        store.Changed += c => change = c;

        store.Ingest(Frames.Decode(Frames.Events(EventType.ActorSpawn, EventType.ActorEnterSeat)));
        Assert.Equal(2, change!.Events.Count);
        Assert.Empty(change.Sections);

        store.Ingest(Frames.Decode(Frames.Events(EventType.ActorLeaveSeat, EventType.ActorDead)));

        var events = store.GetEvents();
        Assert.Equal([2L, 3L, 4L], events.Select(e => e.Seq));
        Assert.Equal("GAME_EVENT_TYPE_ACTOR_DEAD", events[^1].Event.GetProperty("type").GetString());
        Assert.NotNull(store.GetSection("events")!.Data);
    }

    [Fact]
    public void GetEvents_filters_by_received_time()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Events(EventType.ActorSpawn)));
        var first = store.GetEvents()[0].ReceivedAt;

        Assert.Empty(store.GetEvents(first));
        Assert.Single(store.GetEvents(first.AddMilliseconds(-1)));
    }

    [Fact]
    public void MarkDisconnected_keeps_data_and_records_the_error()
    {
        var store = NewStore();
        TelemetryStatus? connection = null;
        store.ConnectionChanged += s => connection = s;
        store.Ingest(Frames.Decode(Frames.Actor()));
        Assert.True(connection!.Connected);

        store.MarkDisconnected("Unavailable: boom");

        Assert.False(store.Status.Connected);
        Assert.Null(store.Status.ConnectedSince);
        Assert.Equal("Unavailable: boom", store.Status.LastError);
        Assert.False(connection.Connected);
        Assert.NotNull(store.GetSection("actor")!.Data);

        store.MarkDisconnected();
        Assert.Equal("Unavailable: boom", store.Status.LastError);
    }

    [Fact]
    public void ResetSections_keeps_matching_data()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor()));
        StoreChange? change = null;
        store.Changed += c => change = c;

        var build = new HorizonMFD.Core.Protos.ProtoBuild("LIVE", "b1", "sc-alpha-4.10.0", "1");
        store.ResetSections(["actor", "turret", "new_section", "events"], "extracted", build);

        Assert.Equal(["actor", "turret", "new_section", "events"], store.SectionNames);
        Assert.NotNull(store.GetSection("actor")!.Data);
        Assert.Equal(SectionState.Empty, store.GetSection("new_section"));
        Assert.Null(store.GetSection("vehicle"));
        Assert.Equal("extracted", store.Status.ProtoSource);
        Assert.Equal(build, store.Status.ProtoBuild);
        Assert.Equal(["actor", "turret", "new_section"], change!.Sections);
    }

    [Fact]
    public void A_late_frame_from_the_previous_source_does_not_bring_back_a_removed_section()
    {
        var store = NewStore();
        store.ResetSections(["actor", "events"], "extracted", null);
        store.Ingest(Frames.Decode(Frames.Turret(true)));

        Assert.Null(store.GetSection("turret"));
        Assert.Equal(["actor", "events"], store.GetAllSections().Keys.Order());
        Assert.Equal(1, store.Status.FramesReceived);
    }

    [Fact]
    public void A_negative_events_buffer_keeps_no_events_instead_of_throwing()
    {
        var store = NewStore(eventsBuffer: -1);
        store.Ingest(Frames.Decode(Frames.Events(Sc.Game.Telemetry.V1.GameEvent.Types.GameEventType.ActorSpawn)));
        Assert.Empty(store.GetEvents());
    }

    [Fact]
    public void A_failing_listener_does_not_stop_others()
    {
        var store = NewStore();
        var called = false;
        store.Changed += _ => throw new InvalidOperationException("listener bug");
        store.Changed += _ => called = true;

        store.Ingest(Frames.Decode(Frames.Turret(true)));
        Assert.True(called);
    }

    // ---- Revisioned fields (the game sends tracked_contract details only when the revision changes)

    [Fact]
    public void Revisioned_fields_are_found_by_shape_in_both_proto_sources()
    {
        Assert.True(DescriptorProtoSource.TryCreate("cache", BundledProtoSource.DescriptorSet(), out var source, out var error), error);
        string[] expected = ["actor", "state", "tracked_contract"];
        Assert.Equal(expected, Assert.Single(RevisionedFields.Find(Frames.Protos.Response)));
        Assert.Equal(expected, Assert.Single(RevisionedFields.Find(source!.Response)));
    }

    [Fact]
    public void Contract_details_are_kept_while_the_revision_is_unchanged()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(1, "Gauntlet"))));
        store.Ingest(Frames.Decode(Frames.Actor(seat: "second", contract: Frames.Contract(1))));
        store.Ingest(Frames.Decode(Frames.Actor(seat: "third", contract: Frames.Contract(1))));

        Assert.Equal("Gauntlet", ContractTitle(store));
        Assert.Equal("third", ActorState(store).GetProperty("seat_name").GetString()); // the rest still updates
    }

    [Fact]
    public void A_new_revision_replaces_the_contract()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(1, "Gauntlet"))));
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(2, "Salvage"))));
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(2))));
        Assert.Equal("Salvage", ContractTitle(store));

        // A new revision without details (its full frame was missed) is not filled from an older one.
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(3))));
        Assert.Null(ContractTitle(store));
        Assert.Equal(3u, ActorState(store).GetProperty("tracked_contract").GetProperty("revision").GetUInt32());
    }

    [Fact]
    public void A_frame_without_the_contract_clears_it()
    {
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(1, "Gauntlet"))));
        store.Ingest(Frames.Decode(Frames.Actor()));
        Assert.False(ActorState(store).TryGetProperty("tracked_contract", out _));

        // Tracked again later: the game sends it in full with the next revision.
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(2, "Gauntlet"))));
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(2))));
        Assert.Equal("Gauntlet", ContractTitle(store));
    }

    [Fact]
    public void Other_optional_fields_are_still_replaced_each_frame()
    {
        var location = new Sc.Game.Telemetry.V1.ActorLocation { ArmisticeZone = true };
        var store = NewStore();
        store.Ingest(Frames.Decode(Frames.Actor(location: location)));
        store.Ingest(Frames.Decode(Frames.Actor()));
        Assert.False(ActorState(store).TryGetProperty("location", out _));
    }

    [Fact]
    public void Without_revisioned_fields_the_section_is_taken_as_is()
    {
        var store = NewStore();
        store.ResetSections(Frames.Protos.SectionNames, "extracted", null);
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(1, "Gauntlet"))));
        store.Ingest(Frames.Decode(Frames.Actor(contract: Frames.Contract(1))));
        Assert.Null(ContractTitle(store));
    }

    [Fact]
    public void Unknown_wrapper_shapes_fall_back_to_a_single_event()
    {
        var single = System.Text.Json.JsonDocument.Parse("""{"type":"X","extra":1}""").RootElement;
        Assert.Single(TelemetryStore.ToEventList(single));

        var array = System.Text.Json.JsonDocument.Parse("""[{"a":1},{"a":2}]""").RootElement;
        Assert.Equal(2, TelemetryStore.ToEventList(array).Count());
    }

    [Fact]
    public void Changes_waiting_for_a_slow_client_are_limited_to_the_newest_events()
    {
        var pending = new PendingChanges(maxEvents: 3);
        for (var i = 1; i <= 5; i++) pending.Add(new StoreChange(["actor", "turret"], [new BufferedEvent(i, default, default)]));
        var (sections, events) = pending.Take();
        Assert.Equal(["actor", "turret"], sections.Order());
        Assert.Equal([3, 4, 5], events.Select(e => e.Seq));
        Assert.Empty(pending.Take().Events);
    }
}
