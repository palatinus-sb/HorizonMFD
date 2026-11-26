using System.Globalization;
using System.Text;
using Google.Protobuf;
using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Turns descriptors back into <c>.proto</c> source, for <i>Export .proto files</i> on the settings
/// page: the reconstructed protos, for other tools. Compiling the output with protoc gives the same
/// descriptors back (apart from <c>json_name</c> and source info; see the tests).
/// </summary>
/// <remarks>
/// Covers what descriptors from protoc carry: proto2 and proto3, nested types, maps, oneofs, proto3
/// <c>optional</c>, reserved ranges and names, extension ranges and extensions, defaults, services
/// and the standard options. Custom options are not printed. Comments come from source info when
/// the set has it (sets taken from the game don't).
/// </remarks>
public static class ProtoTextPrinter
{
    private const int MaxFieldNumber = 536_870_911;

    // Source info paths (descriptor.proto field numbers).
    private const int FileMessageType = 4, FileEnumType = 5, FileService = 6, FileExtension = 7;
    private const int MessageField = 2, MessageNestedType = 3, MessageEnumType = 4, MessageExtension = 6, MessageOneof = 8;
    private const int EnumValue = 2, ServiceMethod = 2;

    /// <summary>The <c>.proto</c> text of every file in the set, by file name.</summary>
    public static IReadOnlyList<(string Name, string Text)> Print(FileDescriptorSet set) =>
        set.File.Select(f => (f.Name, Print(f))).ToList();

    public static string Print(FileDescriptorProto file) => new FileWriter(file).Write();

    private sealed class FileWriter
    {
        private readonly FileDescriptorProto _file;
        private readonly StringBuilder _out = new();
        private readonly Dictionary<string, SourceCodeInfo.Types.Location> _comments = new();
        private readonly bool _proto3;
        private readonly bool _editions;
        private readonly string _packagePrefix;

        /// <summary>Names of nested types anywhere in the file: a short name that one of these shadows stays qualified.</summary>
        private readonly HashSet<string> _nestedNames = new(StringComparer.Ordinal);

        private int _indent;

        public FileWriter(FileDescriptorProto file)
        {
            _file = file;
            _proto3 = file.Syntax == "proto3";
            _editions = file.Syntax == "editions";
            _packagePrefix = file.Package.Length > 0 ? "." + file.Package + "." : ".";
            foreach (var location in file.SourceCodeInfo?.Location ?? [])
            {
                _comments.TryAdd(string.Join(',', location.Path), location);
            }
            foreach (var message in file.MessageType) CollectNested(message);
        }

        private void CollectNested(DescriptorProto message)
        {
            foreach (var nested in message.NestedType)
            {
                _nestedNames.Add(nested.Name);
                CollectNested(nested);
            }
            foreach (var e in message.EnumType) _nestedNames.Add(e.Name);
        }

        public string Write()
        {
            if (_editions) Line($"edition = \"{EditionName(_file.Edition)}\";");
            else Line($"syntax = \"{(_proto3 ? "proto3" : "proto2")}\";");

            if (_file.Package.Length > 0)
            {
                Blank();
                Line($"package {_file.Package};");
            }

            if (_file.Dependency.Count > 0)
            {
                Blank();
                for (var i = 0; i < _file.Dependency.Count; i++)
                {
                    var kind = _file.PublicDependency.Contains(i) ? "public " : _file.WeakDependency.Contains(i) ? "weak " : "";
                    Line($"import {kind}\"{Escape(_file.Dependency[i])}\";");
                }
            }

            var options = Options(_file.Options);
            if (options.Count > 0)
            {
                Blank();
                foreach (var (name, value) in options) Line($"option {name} = {value};");
            }

            for (var i = 0; i < _file.Service.Count; i++) WithBlank(() => WriteService(_file.Service[i], [FileService, i]));
            for (var i = 0; i < _file.MessageType.Count; i++) WithBlank(() => WriteMessage(_file.MessageType[i], [FileMessageType, i]));
            for (var i = 0; i < _file.EnumType.Count; i++) WithBlank(() => WriteEnum(_file.EnumType[i], [FileEnumType, i]));
            WriteExtensions(_file.Extension, [FileExtension]);
            return _out.ToString();
        }

        private void WriteMessage(DescriptorProto message, int[] path)
        {
            Comments(path);
            Line($"message {message.Name} {{");
            _indent++;
            var start = _out.Length;

            foreach (var (name, value) in Options(message.Options, skip: "map_entry")) Line($"option {name} = {value};");

            // Fields in declaration order; a oneof prints where its first field is.
            var printedOneofs = new HashSet<int>();
            for (var i = 0; i < message.Field.Count; i++)
            {
                var field = message.Field[i];
                if (field.HasOneofIndex && !field.Proto3Optional)
                {
                    var oneof = field.OneofIndex;
                    if (!printedOneofs.Add(oneof)) continue;
                    var decl = message.OneofDecl[oneof];
                    Comments([.. path, MessageOneof, oneof]);
                    Line($"oneof {decl.Name} {{");
                    _indent++;
                    foreach (var (name, value) in Options(decl.Options)) Line($"option {name} = {value};");
                    for (var j = i; j < message.Field.Count; j++)
                    {
                        var member = message.Field[j];
                        if (member.HasOneofIndex && member.OneofIndex == oneof && !member.Proto3Optional)
                        {
                            WriteField(message, member, [.. path, MessageField, j], inOneof: true);
                        }
                    }
                    _indent--;
                    Line("}");
                    continue;
                }
                WriteField(message, field, [.. path, MessageField, i], inOneof: false);
            }

            for (var i = 0; i < message.NestedType.Count; i++)
            {
                var nested = message.NestedType[i];
                if (nested.Options?.MapEntry == true) continue; // printed as map<K, V> on its field
                WithBlank(() => WriteMessage(nested, [.. path, MessageNestedType, i]), start);
            }
            for (var i = 0; i < message.EnumType.Count; i++) WithBlank(() => WriteEnum(message.EnumType[i], [.. path, MessageEnumType, i]), start);
            WriteExtensions(message.Extension, [.. path, MessageExtension]);

            foreach (var range in message.ExtensionRange)
            {
                Line($"extensions {Range(range.Start, range.End - 1)};");
            }
            if (message.ReservedRange.Count > 0)
            {
                Line($"reserved {string.Join(", ", message.ReservedRange.Select(r => Range(r.Start, r.End - 1)))};");
            }
            if (message.ReservedName.Count > 0)
            {
                Line($"reserved {string.Join(", ", message.ReservedName.Select(n => $"\"{Escape(n)}\""))};");
            }

            _indent--;
            Line("}");
        }

        private void WriteField(DescriptorProto message, FieldDescriptorProto field, int[] path, bool inOneof, bool asExtension = false)
        {
            Comments(path);
            string type;
            var label = "";
            if (MapEntryOf(message, field) is { } entry)
            {
                var key = entry.Field.First(f => f.Number == 1);
                var value = entry.Field.First(f => f.Number == 2);
                type = $"map<{TypeOf(key)}, {TypeOf(value)}>";
            }
            else
            {
                type = TypeOf(field);
                if (!inOneof)
                {
                    label = field.Label switch
                    {
                        FieldDescriptorProto.Types.Label.Repeated => "repeated ",
                        FieldDescriptorProto.Types.Label.Required => "required ",
                        _ when field.Proto3Optional => "optional ",
                        // proto2 spells out optional; proto3 and editions don't (or can't).
                        _ when !_proto3 && !_editions => "optional ",
                        _ => "",
                    };
                }
            }

            var options = new List<string>();
            if (field.HasDefaultValue) options.Add($"default = {DefaultLiteral(field)}");
            if (field.HasJsonName && field.JsonName != DefaultJsonName(field.Name) && !asExtension) options.Add($"json_name = \"{Escape(field.JsonName)}\"");
            options.AddRange(Options(field.Options).Select(o => $"{o.Name} = {o.Value}"));
            var suffix = options.Count > 0 ? $" [{string.Join(", ", options)}]" : "";
            Line($"{label}{type} {field.Name} = {field.Number}{suffix};");
        }

        private void WriteExtensions(IList<FieldDescriptorProto> extensions, int[] path)
        {
            // Grouped by what they extend, in order.
            foreach (var group in extensions.Select((field, i) => (field, i)).GroupBy(x => x.field.Extendee))
            {
                WithBlank(() =>
                {
                    Line($"extend {TypeName(group.Key)} {{");
                    _indent++;
                    foreach (var (field, i) in group) WriteField(new DescriptorProto(), field, [.. path, i], inOneof: false, asExtension: true);
                    _indent--;
                    Line("}");
                });
            }
        }

        private void WriteEnum(EnumDescriptorProto e, int[] path)
        {
            Comments(path);
            Line($"enum {e.Name} {{");
            _indent++;
            foreach (var (name, value) in Options(e.Options)) Line($"option {name} = {value};");
            for (var i = 0; i < e.Value.Count; i++)
            {
                var value = e.Value[i];
                Comments([.. path, EnumValue, i]);
                var options = Options(value.Options).Select(o => $"{o.Name} = {o.Value}").ToList();
                var suffix = options.Count > 0 ? $" [{string.Join(", ", options)}]" : "";
                Line($"{value.Name} = {value.Number.ToString(CultureInfo.InvariantCulture)}{suffix};");
            }
            // Enum reserved ranges are inclusive, unlike message ones.
            if (e.ReservedRange.Count > 0) Line($"reserved {string.Join(", ", e.ReservedRange.Select(r => Range(r.Start, r.End, enumRange: true)))};");
            if (e.ReservedName.Count > 0) Line($"reserved {string.Join(", ", e.ReservedName.Select(n => $"\"{Escape(n)}\""))};");
            _indent--;
            Line("}");
        }

        private void WriteService(ServiceDescriptorProto service, int[] path)
        {
            Comments(path);
            Line($"service {service.Name} {{");
            _indent++;
            foreach (var (name, value) in Options(service.Options)) Line($"option {name} = {value};");
            for (var i = 0; i < service.Method.Count; i++)
            {
                var method = service.Method[i];
                Comments([.. path, ServiceMethod, i]);
                var input = (method.ClientStreaming ? "stream " : "") + TypeName(method.InputType);
                var output = (method.ServerStreaming ? "stream " : "") + TypeName(method.OutputType);
                var options = Options(method.Options);
                if (options.Count == 0)
                {
                    Line($"rpc {method.Name}({input}) returns ({output});");
                    continue;
                }
                Line($"rpc {method.Name}({input}) returns ({output}) {{");
                _indent++;
                foreach (var (name, value) in options) Line($"option {name} = {value};");
                _indent--;
                Line("}");
            }
            _indent--;
            Line("}");
        }

        /// <summary>The map entry type a field stands for, if it is a map.</summary>
        private static DescriptorProto? MapEntryOf(DescriptorProto message, FieldDescriptorProto field)
        {
            if (field.Label != FieldDescriptorProto.Types.Label.Repeated || field.Type != FieldDescriptorProto.Types.Type.Message) return null;
            var shortName = field.TypeName[(field.TypeName.LastIndexOf('.') + 1)..];
            return message.NestedType.FirstOrDefault(n => n.Name == shortName && n.Options?.MapEntry == true && field.TypeName.EndsWith("." + message.Name + "." + n.Name, StringComparison.Ordinal));
        }

        private string TypeOf(FieldDescriptorProto field) => field.Type switch
        {
            FieldDescriptorProto.Types.Type.Double => "double",
            FieldDescriptorProto.Types.Type.Float => "float",
            FieldDescriptorProto.Types.Type.Int64 => "int64",
            FieldDescriptorProto.Types.Type.Uint64 => "uint64",
            FieldDescriptorProto.Types.Type.Int32 => "int32",
            FieldDescriptorProto.Types.Type.Fixed64 => "fixed64",
            FieldDescriptorProto.Types.Type.Fixed32 => "fixed32",
            FieldDescriptorProto.Types.Type.Bool => "bool",
            FieldDescriptorProto.Types.Type.String => "string",
            FieldDescriptorProto.Types.Type.Bytes => "bytes",
            FieldDescriptorProto.Types.Type.Uint32 => "uint32",
            FieldDescriptorProto.Types.Type.Sfixed32 => "sfixed32",
            FieldDescriptorProto.Types.Type.Sfixed64 => "sfixed64",
            FieldDescriptorProto.Types.Type.Sint32 => "sint32",
            FieldDescriptorProto.Types.Type.Sint64 => "sint64",
            _ => TypeName(field.TypeName),
        };

        /// <summary>
        /// A type reference, without the package when that can't be misread: a name that a nested
        /// type somewhere in the file shadows stays fully qualified.
        /// </summary>
        private string TypeName(string fullName)
        {
            if (!fullName.StartsWith(_packagePrefix, StringComparison.Ordinal)) return fullName;
            var relative = fullName[_packagePrefix.Length..];
            var first = relative.Split('.')[0];
            return _nestedNames.Contains(first) ? fullName : relative;
        }

        private static string DefaultLiteral(FieldDescriptorProto field) => field.Type switch
        {
            // Descriptors hold string defaults as they are, and bytes defaults C-escaped already.
            FieldDescriptorProto.Types.Type.String => $"\"{Escape(field.DefaultValue)}\"",
            FieldDescriptorProto.Types.Type.Bytes => $"\"{field.DefaultValue}\"",
            _ => field.DefaultValue,
        };

        /// <summary>protoc's json_name for a field name: lowerCamelCase from snake_case.</summary>
        private static string DefaultJsonName(string name)
        {
            var result = new StringBuilder(name.Length);
            var upper = false;
            foreach (var c in name)
            {
                if (c == '_')
                {
                    upper = true;
                    continue;
                }
                result.Append(upper ? char.ToUpperInvariant(c) : c);
                upper = false;
            }
            return result.ToString();
        }

        private static string Range(int start, int end, bool enumRange = false)
        {
            // Message ranges arrive end-exclusive (callers pass end - 1); enum ranges are inclusive.
            var max = enumRange ? int.MaxValue : MaxFieldNumber;
            var endText = end >= max ? "max" : end.ToString(CultureInfo.InvariantCulture);
            return start == end ? start.ToString(CultureInfo.InvariantCulture) : $"{start.ToString(CultureInfo.InvariantCulture)} to {endText}";
        }

        /// <summary>The options set on an options message, as <c>name = literal</c> pairs (custom options aren't included).</summary>
        private static List<(string Name, string Value)> Options(IMessage? options, string? skip = null)
        {
            var result = new List<(string, string)>();
            if (options is null) return result;
            foreach (var field in options.Descriptor.Fields.InFieldNumberOrder())
            {
                if (field.Name == skip || field.IsRepeated || field.FieldType == FieldType.Message) continue;
                if (!field.Accessor.HasValue(options)) continue;
                var value = field.Accessor.GetValue(options);
                var literal = value switch
                {
                    string s => $"\"{Escape(s)}\"",
                    bool b => b ? "true" : "false",
                    Enum e => field.EnumType.FindValueByNumber(Convert.ToInt32(e, CultureInfo.InvariantCulture))?.Name ?? e.ToString(),
                    IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
                    _ => value?.ToString(),
                };
                if (literal is not null) result.Add((field.Name, literal));
            }
            return result;
        }

        private static string EditionName(Edition edition) => edition switch
        {
            Edition._2023 => "2023",
            Edition._2024 => "2024",
            _ => ((int)edition).ToString(CultureInfo.InvariantCulture),
        };

        private void Comments(int[] path)
        {
            if (!_comments.TryGetValue(string.Join(',', path), out var location)) return;
            foreach (var detached in location.LeadingDetachedComments)
            {
                CommentLines(detached);
                Blank();
            }
            if (location.HasLeadingComments) CommentLines(location.LeadingComments);
        }

        private void CommentLines(string text)
        {
            foreach (var line in text.TrimEnd('\n').Split('\n')) Line("//" + line.TrimEnd());
        }

        /// <summary>A block with a blank line before it, unless it is the first thing in its block.</summary>
        private void WithBlank(Action write, int blockStart = 0)
        {
            if (_out.Length > blockStart) Blank();
            write();
        }

        private void Blank() => _out.Append('\n');

        private void Line(string text) => _out.Append(' ', _indent * 2).Append(text).Append('\n');
    }

    /// <summary>Escapes a string for a .proto string literal.</summary>
    private static string Escape(string value)
    {
        var result = new StringBuilder(value.Length);
        foreach (var c in value)
        {
            result.Append(c switch
            {
                '\\' => "\\\\",
                '"' => "\\\"",
                '\n' => "\\n",
                '\r' => "\\r",
                '\t' => "\\t",
                _ when c < ' ' => $"\\{Convert.ToString(c, 8).PadLeft(3, '0')}",
                _ => c.ToString(),
            });
        }
        return result.ToString();
    }
}
