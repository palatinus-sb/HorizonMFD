using System.Collections;
using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using Sc.Game.Telemetry.V1;
using ScDataTunnel.Core.Protos;

namespace ScDataTunnel.Tests;

/// <summary>
/// docs/PLAN.md 2.1.1: the dynamic decoder (used for reflection, cache and extracted descriptors)
/// must produce exactly the JSON of the generated classes.
/// </summary>
public class DecoderEquivalenceTests
{
    private static readonly DescriptorProtoSource Dynamic = CreateDynamic();

    private static DescriptorProtoSource CreateDynamic()
    {
        Assert.True(DescriptorProtoSource.TryCreate("cache", BundledProtoSource.DescriptorSet(), out var source, out var error), error);
        return source!;
    }

    /// <summary>Fills every field of a generated message with random values, recursively.</summary>
    private static void Fill(IMessage message, Random random, int depth)
    {
        foreach (var field in message.Descriptor.Fields.InDeclarationOrder())
        {
            // Leave some fields unset so presence and default handling is exercised too.
            if (random.NextDouble() < 0.2) continue;
            if (field.IsMap) continue; // the telemetry protos have no maps

            if (field.IsRepeated)
            {
                var list = (IList)field.Accessor.GetValue(message);
                var count = random.Next(0, 4);
                for (var i = 0; i < count; i++)
                {
                    var value = RandomValue(field, random, depth);
                    if (value is not null) list.Add(value);
                }
            }
            else
            {
                var value = RandomValue(field, random, depth);
                if (value is not null) field.Accessor.SetValue(message, value);
            }
        }
    }

    private static object? RandomValue(FieldDescriptor field, Random random, int depth)
    {
        switch (field.FieldType)
        {
            case FieldType.Message:
                if (depth > 6) return null;
                var nested = field.MessageType.Parser.ParseFrom(ByteString.Empty);
                Fill(nested, random, depth + 1);
                return nested;
            case FieldType.Enum:
                var values = field.EnumType.Values;
                // Occasionally a number the descriptor doesn't know (newer game build).
                var number = random.NextDouble() < 0.15 ? 77 : values[random.Next(values.Count)].Number;
                return Enum.ToObject(field.EnumType.ClrType, number);
            case FieldType.Float:
                return random.Next(12) switch
                {
                    0 => float.NaN,
                    1 => float.PositiveInfinity,
                    2 => float.NegativeInfinity,
                    3 => 0f,
                    4 => 1e-10f,
                    5 => 3.4e38f,
                    _ => (float)(random.NextDouble() * 2000 - 1000),
                };
            case FieldType.Double:
                return random.Next(6) == 0 ? double.NaN : random.NextDouble() * 1e6;
            case FieldType.Bool:
                return random.Next(2) == 0;
            case FieldType.String:
                return random.Next(4) == 0 ? "" : $"text \"{random.Next()}\" ü ✓ \n";
            case FieldType.Bytes:
                return ByteString.CopyFrom([.. Enumerable.Range(0, random.Next(5)).Select(_ => (byte)random.Next(256))]);
            case FieldType.Int32 or FieldType.SInt32 or FieldType.SFixed32:
                return random.Next(int.MinValue, int.MaxValue);
            case FieldType.UInt32 or FieldType.Fixed32:
                return (uint)random.Next();
            case FieldType.Int64 or FieldType.SInt64 or FieldType.SFixed64:
                return random.NextInt64(long.MinValue, long.MaxValue);
            case FieldType.UInt64 or FieldType.Fixed64:
                return (ulong)random.NextInt64();
            default:
                return null;
        }
    }

    private static string Normalize(JsonElement element) => JsonSerializer.Serialize(element);

    private static void AssertSame(TelemetryStreamResponse frame)
    {
        var bytes = frame.ToByteArray();
        var expected = Frames.Protos.Decode(bytes);
        var actual = Dynamic.Decode(bytes);
        Assert.Equal(expected.Select(kv => kv.Key), actual.Select(kv => kv.Key));
        for (var i = 0; i < expected.Count; i++)
        {
            Assert.Equal(Normalize(expected[i].Value), Normalize(actual[i].Value));
        }
    }

    [Fact]
    public void Section_names_match()
    {
        Assert.Equal(Frames.Protos.SectionNames, Dynamic.SectionNames);
        Assert.Equal("cache", Dynamic.Name);
    }

    [Fact]
    public void Empty_sections_produce_the_same_defaults()
    {
        AssertSame(new TelemetryStreamResponse
        {
            Vehicle = new VehicleFrame(),
            Weapons = new WeaponsFrame(),
            Events = new EventsFrame(),
            Actor = new ActorFrame(),
            ForceFeedback = new ForceFeedbackFrame(),
            Turret = new TurretFrame(),
        });
    }

    [Fact]
    public void Random_frames_produce_identical_json()
    {
        var random = new Random(20261124);
        for (var i = 0; i < 300; i++)
        {
            var frame = new TelemetryStreamResponse();
            Fill(frame, random, 0);
            AssertSame(frame);
        }
    }

    [Fact]
    public void Unknown_fields_are_skipped_and_singular_messages_merge()
    {
        // Same section twice: protobuf merges singular messages, last scalar wins.
        var first = new TelemetryStreamResponse { Actor = Frames.Actor(uec: 5, seat: "a").Actor };
        var second = new TelemetryStreamResponse { Actor = new ActorFrame { State = new ActorState { SeatName = "b" } } };
        var unknown = new byte[] { 0xF8, 0x07, 0x2A }; // field 127, varint 42
        var bytes = first.ToByteArray().Concat(unknown).Concat(second.ToByteArray()).ToArray();

        var expected = Frames.Protos.Decode(bytes).Single().Value;
        var actual = Dynamic.Decode(bytes).Single().Value;
        Assert.Equal(Normalize(expected), Normalize(actual));
        Assert.Equal("b", actual.GetProperty("state").GetProperty("seat_name").GetString());
        Assert.Equal("5", actual.GetProperty("state").GetProperty("uec_balance").GetString());
    }

    [Fact]
    public void Rejects_messages_nested_deeper_than_the_limit()
    {
        // message Node { Node child = 1; }
        var file = new FileDescriptorProto { Name = "node.proto", Package = "t", Syntax = "proto3" };
        file.MessageType.Add(new DescriptorProto
        {
            Name = "Node",
            Field =
            {
                new FieldDescriptorProto
                {
                    Name = "child", Number = 1, TypeName = ".t.Node",
                    Type = FieldDescriptorProto.Types.Type.Message,
                    Label = FieldDescriptorProto.Types.Label.Optional,
                },
            },
        });
        var node = FileDescriptor.BuildFromByteStrings([file.ToByteString()])[0].MessageTypes[0];

        static byte[] Nested(int depth)
        {
            var bytes = Array.Empty<byte>();
            for (var i = 0; i < depth; i++)
            {
                using var stream = new MemoryStream();
                var output = new CodedOutputStream(stream);
                output.WriteTag(1, WireFormat.WireType.LengthDelimited);
                output.WriteBytes(ByteString.CopyFrom(bytes));
                output.Flush();
                bytes = stream.ToArray();
            }
            return bytes;
        }

        Assert.StartsWith("""{"child":{"child":""", DynamicJsonDecoder.ToJson(node, Nested(DynamicJsonDecoder.MaxDepth)));
        Assert.Throws<InvalidOperationException>(() => DynamicJsonDecoder.ToJson(node, Nested(DynamicJsonDecoder.MaxDepth + 2)));
    }

    [Fact]
    public void Rejects_sets_without_the_telemetry_service()
    {
        var set = new FileDescriptorSet();
        set.File.Add(FileDescriptorProto.Parser.ParseFrom(TypesReflection.Descriptor.SerializedData));
        Assert.False(DescriptorProtoSource.TryCreate("cache", set, out _, out var error));
        Assert.Contains("TelemetryStreamResponse", error);

        var onlyApi = new FileDescriptorSet();
        onlyApi.File.Add(FileDescriptorProto.Parser.ParseFrom(ApiReflection.Descriptor.SerializedData));
        Assert.False(DescriptorProtoSource.TryCreate("cache", onlyApi, out _, out var missing));
        Assert.Contains("types.proto", missing);
    }
}
