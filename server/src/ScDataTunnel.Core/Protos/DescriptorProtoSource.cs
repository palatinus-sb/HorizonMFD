using System.Text.Json;
using Google.Protobuf;
using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>Decodes frames with descriptors loaded at runtime: from reflection, the cache, or the game exe.</summary>
public sealed class DescriptorProtoSource : IProtoSource
{
    private DescriptorProtoSource(string name, FileDescriptorSet set, MessageDescriptor response)
    {
        Name = name;
        Set = set;
        Response = response;
        SectionNames = response.Fields.InDeclarationOrder().Select(f => f.Name).ToArray();
    }

    public string Name { get; }

    public FileDescriptorSet Set { get; }

    public MessageDescriptor Response { get; }

    public IReadOnlyList<string> SectionNames { get; }

    public IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(ReadOnlySpan<byte> frame) =>
        DynamicJsonDecoder.TopLevelFields(Response, frame)
            .Select(kv => new KeyValuePair<string, JsonElement>(kv.Key, JsonText.ToElement(kv.Value)))
            .ToArray();

    /// <summary>
    /// Builds and validates a source. Fails (with the reason) when the set doesn't link, or has no
    /// <c>TelemetryStreamResponse</c> message or <c>TelemetryStream</c> method.
    /// </summary>
    public static bool TryCreate(string name, FileDescriptorSet set, out DescriptorProtoSource? source, out string? error)
    {
        source = null;
        try
        {
            var files = Link(set);
            // FindTypeByName takes the name relative to the file's package.
            var telemetryFiles = files.Where(f => f.Package == TelemetryProto.Package).ToArray();
            var response = telemetryFiles.Select(f => f.FindTypeByName<MessageDescriptor>(ShortName(TelemetryProto.ResponseMessage))).FirstOrDefault(m => m is not null);
            if (response is null)
            {
                error = $"no {TelemetryProto.ResponseMessage} message";
                return false;
            }
            var service = telemetryFiles.Select(f => f.FindTypeByName<ServiceDescriptor>(ShortName(TelemetryProto.Service))).FirstOrDefault(s => s is not null);
            var method = service?.FindMethodByName(TelemetryProto.StreamMethod);
            if (method is null || method.OutputType.FullName != TelemetryProto.ResponseMessage || !method.IsServerStreaming)
            {
                error = $"no server-streaming {TelemetryProto.Service}/{TelemetryProto.StreamMethod} returning the response";
                return false;
            }
            source = new DescriptorProtoSource(name, set, response);
            error = null;
            return true;
        }
        catch (Exception ex) when (ex is DescriptorValidationException or InvalidProtocolBufferException or ArgumentException or InvalidOperationException)
        {
            error = ex.Message;
            return false;
        }
    }

    private static string ShortName(string fullName) => fullName[(TelemetryProto.Package.Length + 1)..];

    /// <summary>Links the files in dependency order. Imports of well-known types are satisfied from Google.Protobuf.</summary>
    private static IReadOnlyList<FileDescriptor> Link(FileDescriptorSet set)
    {
        var byName = set.File.ToDictionary(f => f.Name);
        var ordered = new List<FileDescriptorProto>();
        var visiting = new HashSet<string>();
        var done = new HashSet<string>();

        void Visit(string name)
        {
            if (done.Contains(name)) return;
            if (!visiting.Add(name)) throw new InvalidOperationException($"import cycle at {name}");
            if (!byName.TryGetValue(name, out var file))
            {
                file = WellKnown(name) ?? throw new InvalidOperationException($"missing dependency {name}");
                byName[name] = file;
            }
            foreach (var dep in file.Dependency) Visit(dep);
            visiting.Remove(name);
            done.Add(name);
            ordered.Add(file);
        }

        foreach (var file in set.File) Visit(file.Name);
        return FileDescriptor.BuildFromByteStrings(ordered.Select(f => f.ToByteString()));
    }

    private static FileDescriptorProto? WellKnown(string name)
    {
        FileDescriptor? file = name switch
        {
            "google/protobuf/any.proto" => Google.Protobuf.WellKnownTypes.AnyReflection.Descriptor,
            "google/protobuf/duration.proto" => Google.Protobuf.WellKnownTypes.DurationReflection.Descriptor,
            "google/protobuf/empty.proto" => Google.Protobuf.WellKnownTypes.EmptyReflection.Descriptor,
            "google/protobuf/field_mask.proto" => Google.Protobuf.WellKnownTypes.FieldMaskReflection.Descriptor,
            "google/protobuf/struct.proto" => Google.Protobuf.WellKnownTypes.StructReflection.Descriptor,
            "google/protobuf/timestamp.proto" => Google.Protobuf.WellKnownTypes.TimestampReflection.Descriptor,
            "google/protobuf/wrappers.proto" => Google.Protobuf.WellKnownTypes.WrappersReflection.Descriptor,
            "google/protobuf/descriptor.proto" => DescriptorReflection.Descriptor,
            _ => null,
        };
        return file is null ? null : FileDescriptorProto.Parser.ParseFrom(file.SerializedData);
    }
}
