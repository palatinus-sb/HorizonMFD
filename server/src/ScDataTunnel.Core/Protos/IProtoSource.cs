using System.Text.Json;
using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Where the telemetry message definitions come from, and how frames are decoded with them
/// (docs/PLAN.md 2.1.1): <see cref="BundledProtoSource"/> (generated at build time) or
/// <see cref="DescriptorProtoSource"/> (descriptors from reflection, the cache or the game exe).
/// </summary>
public interface IProtoSource
{
    /// <summary>Reported as <c>protoSource</c> in <c>/status</c>: reflection, cache, extracted or bundled.</summary>
    string Name { get; }

    /// <summary>The <c>TelemetryStreamResponse</c> descriptor; its fields are the sections.</summary>
    MessageDescriptor Response { get; }

    /// <summary>Field names of <c>TelemetryStreamResponse</c>, in declaration order.</summary>
    IReadOnlyList<string> SectionNames { get; }

    /// <summary>
    /// Decodes one serialized <c>TelemetryStreamResponse</c> into its set sections. Unset sections
    /// are left out. Values use proto field names, enums as strings, 64-bit integers as strings,
    /// and include default values.
    /// </summary>
    IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(ReadOnlySpan<byte> frame);
}

public static class TelemetryProto
{
    public const string Package = "sc.game.telemetry.v1";
    public const string EntryFile = "sc/game/telemetry/v1/api.proto";
    public const string ResponseMessage = Package + ".TelemetryStreamResponse";
    public const string Service = Package + ".GameTelemetryService";
    public const string StreamMethod = "TelemetryStream";
}
