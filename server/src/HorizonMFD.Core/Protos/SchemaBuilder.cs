using Google.Protobuf.Reflection;
using HorizonMFD.Core.GameLog;

namespace HorizonMFD.Core.Protos;

/// <summary>One field in <c>/schema</c>.</summary>
public sealed record SchemaField(
    string Name,
    int Number,
    string Type,
    string JsonType,
    string? TypeName,
    bool Repeated,
    bool Optional,
    bool? Map);

public sealed record SchemaMessage(IReadOnlyList<SchemaField> Fields);

/// <summary>
/// The <c>GET /schema</c> body: sections map to message names; messages and
/// enums are listed flat by full name, so recursive types are fine.
/// </summary>
public sealed record Schema(
    string ProtoSource,
    ProtoBuild? Build,
    string Root,
    IReadOnlyDictionary<string, string> Sections,
    IReadOnlyDictionary<string, SchemaMessage> Messages,
    IReadOnlyDictionary<string, IReadOnlyList<string>> Enums);

public static class SchemaBuilder
{
    public static Schema Build(IProtoSource source, ProtoBuild? build)
    {
        var messages = new SortedDictionary<string, SchemaMessage>(StringComparer.Ordinal);
        var enums = new SortedDictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
        Visit(source.Response, messages, enums);

        var sections = source.Response.Fields.InDeclarationOrder()
            .ToDictionary(f => f.Name, f => f.FieldType == FieldType.Message ? f.MessageType.FullName : ProtoType(f.FieldType));
        // Then the sections read from the game's log; one the game has itself is the one served.
        foreach (var field in GameLogFollower.LogSections.Fields.InDeclarationOrder())
        {
            if (sections.TryAdd(field.Name, field.MessageType.FullName)) Visit(field.MessageType, messages, enums);
        }
        return new Schema(source.Name, build, source.Response.FullName, sections, messages, enums);
    }

    private static void Visit(MessageDescriptor message, IDictionary<string, SchemaMessage> messages, IDictionary<string, IReadOnlyList<string>> enums)
    {
        if (messages.ContainsKey(message.FullName)) return;
        var fields = new List<SchemaField>();
        messages[message.FullName] = new SchemaMessage(fields); // registered first, so cycles terminate

        foreach (var field in message.Fields.InDeclarationOrder())
        {
            string? typeName = null;
            if (field.IsMap)
            {
                var valueField = field.MessageType.FindFieldByNumber(2);
                typeName = valueField.FieldType switch
                {
                    FieldType.Message => valueField.MessageType.FullName,
                    FieldType.Enum => valueField.EnumType.FullName,
                    _ => null,
                };
                if (valueField.FieldType == FieldType.Message) Visit(valueField.MessageType, messages, enums);
                if (valueField.FieldType == FieldType.Enum) AddEnum(valueField.EnumType, enums);
                fields.Add(new SchemaField(field.Name, field.FieldNumber, ProtoType(valueField.FieldType), "object", typeName, false, false, true));
                continue;
            }

            if (field.FieldType == FieldType.Message)
            {
                typeName = field.MessageType.FullName;
                Visit(field.MessageType, messages, enums);
            }
            else if (field.FieldType == FieldType.Enum)
            {
                typeName = field.EnumType.FullName;
                AddEnum(field.EnumType, enums);
            }

            fields.Add(new SchemaField(
                field.Name,
                field.FieldNumber,
                ProtoType(field.FieldType),
                field.IsRepeated ? "array" : JsonType(field.FieldType),
                typeName,
                field.IsRepeated,
                Optional: !field.IsRepeated && field.HasPresence && field.FieldType != FieldType.Message,
                Map: null));
        }
    }

    private static void AddEnum(EnumDescriptor descriptor, IDictionary<string, IReadOnlyList<string>> enums) =>
        enums.TryAdd(descriptor.FullName, descriptor.Values.Select(v => v.Name).ToArray());

    private static string ProtoType(FieldType type) => type.ToString().ToLowerInvariant();

    /// <summary>How the value appears in the JSON endpoints (64-bit integers are strings).</summary>
    private static string JsonType(FieldType type) => type switch
    {
        FieldType.Bool => "boolean",
        FieldType.String or FieldType.Bytes or FieldType.Enum => "string",
        FieldType.Int64 or FieldType.UInt64 or FieldType.SInt64 or FieldType.Fixed64 or FieldType.SFixed64 => "string",
        FieldType.Message or FieldType.Group => "object",
        _ => "number",
    };
}
