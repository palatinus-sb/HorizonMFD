using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using Sc.Game.Telemetry.V1;

namespace ScDataTunnel.Core.Protos;

/// <summary>Decodes frames with the C# classes generated at build time from <c>proto/</c>.</summary>
public sealed class BundledProtoSource : IProtoSource
{
    private readonly IReadOnlyList<FieldDescriptor> _fields = TelemetryStreamResponse.Descriptor.Fields.InDeclarationOrder().ToArray();

    public string Name => "bundled";

    public IReadOnlyList<string> SectionNames => _fields.Select(f => f.Name).ToArray();

    public IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(ReadOnlySpan<byte> frame)
    {
        var response = TelemetryStreamResponse.Parser.ParseFrom(frame);
        return FrameJson.Sections(response, _fields);
    }
}

/// <summary>Turns the set top-level fields of a message into JSON, one entry per field.</summary>
internal static class FrameJson
{
    private static readonly JsonFormatter Formatter = new(
        JsonFormatter.Settings.Default
            .WithFormatDefaultValues(true)
            .WithPreserveProtoFieldNames(true));

    public static IReadOnlyList<KeyValuePair<string, JsonElement>> Sections(IMessage message, IReadOnlyList<FieldDescriptor> fields)
    {
        var result = new List<KeyValuePair<string, JsonElement>>(fields.Count);
        foreach (var field in fields)
        {
            if (field.FieldType != FieldType.Message || field.IsRepeated || field.IsMap)
            {
                // TelemetryStreamResponse only has singular message fields today. Anything else is
                // still exposed, formatted through a single-field JSON object.
                if (!IsSet(field, message)) continue;
                result.Add(new(field.Name, FormatScalar(field, message)));
                continue;
            }

            if (!field.Accessor.HasValue(message)) continue;
            var value = (IMessage)field.Accessor.GetValue(message);
            result.Add(new(field.Name, ToElement(Formatter.Format(value))));
        }
        return result;
    }

    public static JsonElement ToElement(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return doc.RootElement.Clone();
    }

    private static bool IsSet(FieldDescriptor field, IMessage message)
    {
        if (field.IsRepeated || field.IsMap)
        {
            return field.Accessor.GetValue(message) is System.Collections.ICollection { Count: > 0 };
        }
        return !field.HasPresence || field.Accessor.HasValue(message);
    }

    private static JsonElement FormatScalar(FieldDescriptor field, IMessage message)
    {
        // Format the whole message and pick the one property, so scalar rules (int64 as string,
        // enum names) stay identical to nested fields.
        using var doc = JsonDocument.Parse(Formatter.Format(message));
        return doc.RootElement.TryGetProperty(field.Name, out var prop) ? prop.Clone() : default;
    }
}
