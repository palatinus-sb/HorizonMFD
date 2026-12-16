using System.Text.Json;

namespace ScDataTunnel.Tests;

public class BundledProtoSourceTests
{
    [Fact]
    public void Section_names_follow_the_response_message()
    {
        Assert.Equal(["header", "vehicle", "weapons", "events", "actor", "force_feedback", "turret", "game"], Frames.Protos.SectionNames);
        Assert.Equal("bundled", Frames.Protos.Name);
    }

    [Fact]
    public void Only_set_sections_are_returned()
    {
        var sections = Frames.Decode(Frames.Actor());
        Assert.Equal("actor", Assert.Single(sections).Key);
    }

    [Fact]
    public void Uses_proto_field_names_enum_names_and_int64_strings()
    {
        var actor = Frames.Decode(Frames.Actor(uec: 9_007_199_254_740_993)).Single().Value;
        var state = actor.GetProperty("state");

        Assert.Equal("ACTOR_LOCOMOTION_STATE_SEATED", state.GetProperty("locomotion").GetString());
        Assert.Equal("ACTOR_CREW_ROLE_PILOT", state.GetProperty("crew_role").GetString());
        Assert.Equal(JsonValueKind.String, state.GetProperty("uec_balance").ValueKind);
        Assert.Equal("9007199254740993", state.GetProperty("uec_balance").GetString());
    }

    [Fact]
    public void Includes_default_values()
    {
        var turret = Frames.Decode(Frames.Turret(lightAmp: false)).Single().Value;
        Assert.False(turret.GetProperty("light_amplification").GetBoolean());

        var state = Frames.Decode(Frames.Actor(uec: 0, seat: "")).Single().Value.GetProperty("state");
        Assert.Equal("0", state.GetProperty("uec_balance").GetString());
        Assert.Equal("", state.GetProperty("seat_name").GetString());
    }
}
