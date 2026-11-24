using System.Text;
using Google.Protobuf;
using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Decodes protobuf wire data against runtime <see cref="MessageDescriptor"/>s (no generated
/// classes) and writes the same JSON as <see cref="JsonText.Formatter"/>:
/// fields in field-number order, presence fields only when set, other scalars and repeated/map
/// fields always, enum names (numbers when unknown), 64-bit integers as strings.
/// Scalar formatting is delegated to <see cref="JsonFormatter.WriteValue"/> so it matches exactly.
/// </summary>
/// <remarks>Well-known types (Timestamp, Struct, …) are written as plain messages.</remarks>
public static class DynamicJsonDecoder
{
    /// <summary>A decoded message: field number → value. Repeated fields hold a <see cref="List{T}"/>, maps a <see cref="MapValue"/>.</summary>
    private sealed class DynMessage(MessageDescriptor descriptor)
    {
        public MessageDescriptor Descriptor { get; } = descriptor;
        public Dictionary<int, object> Values { get; } = [];
    }

    private sealed class MapValue
    {
        /// <summary>Insertion-ordered; a repeated key replaces the earlier value in place.</summary>
        public List<KeyValuePair<object, object>> Entries { get; } = [];

        public void Set(object key, object value)
        {
            var i = Entries.FindIndex(e => Equals(e.Key, key));
            if (i >= 0) Entries[i] = new(key, value);
            else Entries.Add(new(key, value));
        }
    }

    public static string ToJson(MessageDescriptor descriptor, ReadOnlySpan<byte> data)
    {
        var message = Parse(descriptor, data);
        var writer = new StringWriter(new StringBuilder(data.Length * 2));
        WriteMessage(writer, message);
        return writer.ToString();
    }

    /// <summary>Decodes a message and returns each set top-level field as JSON text, in declaration order.</summary>
    public static IReadOnlyList<KeyValuePair<string, string>> TopLevelFields(MessageDescriptor descriptor, ReadOnlySpan<byte> data)
    {
        var message = Parse(descriptor, data);
        var result = new List<KeyValuePair<string, string>>();
        foreach (var field in descriptor.Fields.InDeclarationOrder())
        {
            if (!message.Values.TryGetValue(field.FieldNumber, out var value)) continue;
            if (field.FieldType != FieldType.Message || field.IsRepeated) continue;
            var writer = new StringWriter();
            WriteMessage(writer, (DynMessage)value);
            result.Add(new(field.Name, writer.ToString()));
        }
        return result;
    }

    // ---- Parsing -------------------------------------------------------------------------

    private static DynMessage Parse(MessageDescriptor descriptor, ReadOnlySpan<byte> data)
    {
        var message = new DynMessage(descriptor);
        MergeFrom(message, new CodedInputStream(data.ToArray()), depth: 0);
        return message;
    }

    /// <summary>
    /// Same as protobuf's default. Each nested message gets its own <see cref="CodedInputStream"/>, so
    /// the stream's own recursion limit never applies; without this, deep nesting overflows the stack.
    /// </summary>
    public const int MaxDepth = 100;

    private static void MergeFrom(DynMessage message, CodedInputStream input, int depth)
    {
        if (depth > MaxDepth) throw new InvalidOperationException($"Message nesting exceeds {MaxDepth} levels");
        uint tag;
        while ((tag = input.ReadTag()) != 0)
        {
            var field = message.Descriptor.FindFieldByNumber(WireFormat.GetTagFieldNumber(tag));
            var wireType = WireFormat.GetTagWireType(tag);
            if (field is null || wireType == WireFormat.WireType.StartGroup)
            {
                input.SkipLastField();
                continue;
            }

            if (field.IsMap)
            {
                if (wireType != WireFormat.WireType.LengthDelimited) { input.SkipLastField(); continue; }
                ReadMapEntry(message, field, input, depth);
                continue;
            }

            if (field.IsRepeated)
            {
                var list = message.Values.TryGetValue(field.FieldNumber, out var existing)
                    ? (List<object>)existing
                    : (List<object>)(message.Values[field.FieldNumber] = new List<object>());

                if (wireType == WireFormat.WireType.LengthDelimited && IsPackable(field.FieldType))
                {
                    var packed = new CodedInputStream(input.ReadBytes().ToByteArray());
                    while (!packed.IsAtEnd) list.Add(ReadScalar(field.FieldType, packed));
                }
                else if (wireType == ExpectedWireType(field.FieldType))
                {
                    list.Add(ReadValue(field, input, depth));
                }
                else
                {
                    input.SkipLastField();
                }
                continue;
            }

            if (wireType != ExpectedWireType(field.FieldType))
            {
                input.SkipLastField();
                continue;
            }

            if (field.FieldType == FieldType.Message)
            {
                // A singular message seen twice is merged, as protobuf does.
                if (!message.Values.TryGetValue(field.FieldNumber, out var existing))
                {
                    existing = message.Values[field.FieldNumber] = new DynMessage(field.MessageType);
                }
                MergeFrom((DynMessage)existing, new CodedInputStream(input.ReadBytes().ToByteArray()), depth + 1);
            }
            else
            {
                message.Values[field.FieldNumber] = ReadScalar(field.FieldType, input);
            }
        }
    }

    private static void ReadMapEntry(DynMessage message, FieldDescriptor field, CodedInputStream input, int depth)
    {
        var entryType = field.MessageType;
        var entry = new DynMessage(entryType);
        MergeFrom(entry, new CodedInputStream(input.ReadBytes().ToByteArray()), depth + 1);
        var keyField = entryType.FindFieldByNumber(1);
        var valueField = entryType.FindFieldByNumber(2);
        var key = entry.Values.TryGetValue(1, out var k) ? k : DefaultValue(keyField);
        var value = entry.Values.TryGetValue(2, out var v)
            ? v
            : valueField.FieldType == FieldType.Message ? new DynMessage(valueField.MessageType) : DefaultValue(valueField);

        var map = message.Values.TryGetValue(field.FieldNumber, out var existing)
            ? (MapValue)existing
            : (MapValue)(message.Values[field.FieldNumber] = new MapValue());
        map.Set(key, value);
    }

    private static object ReadValue(FieldDescriptor field, CodedInputStream input, int depth)
    {
        if (field.FieldType != FieldType.Message) return ReadScalar(field.FieldType, input);
        var nested = new DynMessage(field.MessageType);
        MergeFrom(nested, new CodedInputStream(input.ReadBytes().ToByteArray()), depth + 1);
        return nested;
    }

    private static object ReadScalar(FieldType type, CodedInputStream input) => type switch
    {
        FieldType.Double => input.ReadDouble(),
        FieldType.Float => input.ReadFloat(),
        FieldType.Int64 => input.ReadInt64(),
        FieldType.UInt64 => input.ReadUInt64(),
        FieldType.Int32 => input.ReadInt32(),
        FieldType.Fixed64 => input.ReadFixed64(),
        FieldType.Fixed32 => input.ReadFixed32(),
        FieldType.Bool => input.ReadBool(),
        FieldType.String => input.ReadString(),
        FieldType.Bytes => input.ReadBytes(),
        FieldType.UInt32 => input.ReadUInt32(),
        FieldType.SFixed32 => input.ReadSFixed32(),
        FieldType.SFixed64 => input.ReadSFixed64(),
        FieldType.SInt32 => input.ReadSInt32(),
        FieldType.SInt64 => input.ReadSInt64(),
        FieldType.Enum => input.ReadEnum(),
        _ => throw new InvalidOperationException($"Unsupported field type {type}"),
    };

    private static bool IsPackable(FieldType type) =>
        type is not (FieldType.String or FieldType.Bytes or FieldType.Message or FieldType.Group);

    private static WireFormat.WireType ExpectedWireType(FieldType type) => type switch
    {
        FieldType.Double or FieldType.Fixed64 or FieldType.SFixed64 => WireFormat.WireType.Fixed64,
        FieldType.Float or FieldType.Fixed32 or FieldType.SFixed32 => WireFormat.WireType.Fixed32,
        FieldType.String or FieldType.Bytes or FieldType.Message => WireFormat.WireType.LengthDelimited,
        FieldType.Group => WireFormat.WireType.StartGroup,
        _ => WireFormat.WireType.Varint,
    };

    private static object DefaultValue(FieldDescriptor field) => field.FieldType switch
    {
        FieldType.Double => 0d,
        FieldType.Float => 0f,
        FieldType.Int64 or FieldType.SFixed64 or FieldType.SInt64 => 0L,
        FieldType.UInt64 or FieldType.Fixed64 => 0UL,
        FieldType.Int32 or FieldType.SFixed32 or FieldType.SInt32 or FieldType.Enum => 0,
        FieldType.UInt32 or FieldType.Fixed32 => 0U,
        FieldType.Bool => false,
        FieldType.String => "",
        FieldType.Bytes => ByteString.Empty,
        _ => throw new InvalidOperationException($"No default for {field.FieldType}"),
    };

    // ---- Writing -------------------------------------------------------------------------

    private static void WriteMessage(TextWriter writer, DynMessage message)
    {
        writer.Write('{');
        var first = true;
        foreach (var field in message.Descriptor.Fields.InFieldNumberOrder())
        {
            var has = message.Values.TryGetValue(field.FieldNumber, out var value);
            if (!has)
            {
                if (field.IsMap) value = new MapValue();
                else if (field.IsRepeated) value = new List<object>();
                else if (field.HasPresence) continue;
                else value = DefaultValue(field);
            }

            if (!first) writer.Write(',');
            first = false;
            WriteString(writer, field.Name);
            writer.Write(':');

            if (field.IsMap) WriteMap(writer, field, (MapValue)value!);
            else if (field.IsRepeated) WriteList(writer, field, (List<object>)value!);
            else WriteSingle(writer, field, value!);
        }
        writer.Write('}');
    }

    private static void WriteList(TextWriter writer, FieldDescriptor field, List<object> values)
    {
        writer.Write('[');
        for (var i = 0; i < values.Count; i++)
        {
            if (i > 0) writer.Write(',');
            WriteSingle(writer, field, values[i]);
        }
        writer.Write(']');
    }

    private static void WriteMap(TextWriter writer, FieldDescriptor field, MapValue map)
    {
        var valueField = field.MessageType.FindFieldByNumber(2);
        writer.Write('{');
        var first = true;
        foreach (var (key, value) in map.Entries)
        {
            if (!first) writer.Write(',');
            first = false;
            WriteString(writer, key switch
            {
                bool b => b ? "true" : "false",
                string s => s,
                IFormattable f => f.ToString(null, System.Globalization.CultureInfo.InvariantCulture),
                _ => key.ToString() ?? "",
            });
            writer.Write(':');
            WriteSingle(writer, valueField, value);
        }
        writer.Write('}');
    }

    private static void WriteSingle(TextWriter writer, FieldDescriptor field, object value)
    {
        switch (field.FieldType)
        {
            case FieldType.Message:
                WriteMessage(writer, (DynMessage)value);
                break;
            case FieldType.Enum:
                var number = (int)value;
                var enumValue = field.EnumType.FindValueByNumber(number);
                if (enumValue is null) writer.Write(number.ToString(System.Globalization.CultureInfo.InvariantCulture));
                else WriteString(writer, enumValue.Name);
                break;
            default:
                JsonText.Formatter.WriteValue(writer, value);
                break;
        }
    }

    private static void WriteString(TextWriter writer, string text) => JsonText.Formatter.WriteValue(writer, text);
}
