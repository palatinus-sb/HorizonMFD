using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using Sc.Game.Telemetry.V1;

namespace ScDataTunnel.Core.Protos;

/// <summary>Decodes frames with the C# classes generated at build time from <c>proto/</c>. The last-resort fallback.</summary>
public sealed class BundledProtoSource : IProtoSource
{
    private readonly FieldDescriptor[] _fields = TelemetryStreamResponse.Descriptor.Fields.InDeclarationOrder().ToArray();

    public BundledProtoSource() => SectionNames = _fields.Select(f => f.Name).ToArray();

    public string Name => "bundled";

    public MessageDescriptor Response => TelemetryStreamResponse.Descriptor;

    public IReadOnlyList<string> SectionNames { get; }

    /// <summary>The bundled descriptors as a set, dependencies first (used by tests and as a reference).</summary>
    public static FileDescriptorSet DescriptorSet()
    {
        var set = new FileDescriptorSet();
        set.File.Add(FileDescriptorProto.Parser.ParseFrom(TypesReflection.Descriptor.SerializedData));
        set.File.Add(FileDescriptorProto.Parser.ParseFrom(ApiReflection.Descriptor.SerializedData));
        return set;
    }

    public IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(ReadOnlySpan<byte> frame)
    {
        var response = TelemetryStreamResponse.Parser.ParseFrom(frame);
        var result = new List<KeyValuePair<string, JsonElement>>(_fields.Length);
        foreach (var field in _fields)
        {
            if (field.FieldType != FieldType.Message || field.IsRepeated)
            {
                // TelemetryStreamResponse only has singular message fields. Anything else would
                // need presence rules per type; skip rather than guess.
                continue;
            }
            if (!field.Accessor.HasValue(response)) continue;
            var value = (IMessage)field.Accessor.GetValue(response);
            result.Add(new(field.Name, JsonText.ToElement(JsonText.Formatter.Format(value))));
        }
        return result;
    }
}

internal static class JsonText
{
    /// <summary>
    /// The JSON rules every source must follow: proto field names, default values included, enum
    /// names, 64-bit integers as strings. <see cref="DynamicJsonDecoder"/> reproduces this output.
    /// </summary>
    public static readonly JsonFormatter Formatter = new(
        JsonFormatter.Settings.Default
            .WithFormatDefaultValues(true)
            .WithPreserveProtoFieldNames(true));

    public static JsonElement ToElement(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }
}
