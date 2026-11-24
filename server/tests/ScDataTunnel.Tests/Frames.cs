using Google.Protobuf;
using Sc.Game.Telemetry.V1;
using ScDataTunnel.Core.Protos;
using System.Text.Json;

namespace ScDataTunnel.Tests;

/// <summary>Sample frames built from the generated classes.</summary>
internal static class Frames
{
    public static readonly BundledProtoSource Protos = new();

    public static TelemetryStreamResponse Actor(long uec = 1_234_567_890_123, string seat = "pilot") => new()
    {
        Actor = new ActorFrame
        {
            State = new ActorState
            {
                Locomotion = ActorLocomotionState.Seated,
                CrewRole = ActorCrewRole.Pilot,
                SeatName = seat,
                UecBalance = uec,
            },
        },
    };

    public static TelemetryStreamResponse Events(params GameEvent.Types.GameEventType[] types)
    {
        var frame = new EventsFrame();
        frame.Events.AddRange(types.Select(t => new GameEvent { Type = t }));
        return new TelemetryStreamResponse { Events = frame };
    }

    public static TelemetryStreamResponse Turret(bool lightAmp) => new()
    {
        Turret = new TurretFrame { LightAmplification = lightAmp },
    };

    public static IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(TelemetryStreamResponse frame) =>
        Protos.Decode(frame.ToByteArray());
}
