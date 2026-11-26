using System.Diagnostics;
using System.Runtime.InteropServices;
using Google.Protobuf;
using Google.Protobuf.Reflection;
using ScDataTunnel.Core.Protos;

namespace ScDataTunnel.Tests;

/// <summary>
/// The printer's output compiles back to the same descriptors: source → protoc → print → protoc,
/// compared without json_name and source info. Uses the protoc from the Grpc.Tools package.
/// </summary>
public class ProtoTextPrinterTests
{
    private const string Proto3 = """
        syntax = "proto3";

        package demo.v1;

        import "google/protobuf/timestamp.proto";

        option csharp_namespace = "Demo.V1";
        option java_multiple_files = true;

        // A thing.
        message Thing {
          string name = 1;
          optional int32 count = 2;
          repeated double values = 3 [packed = false];
          map<string, Thing> children = 4;
          map<int32, Kind> kinds = 5;
          oneof choice {
            string text = 6;
            Inner inner = 7;
          }
          google.protobuf.Timestamp at = 8;
          Kind kind = 9 [deprecated = true];
          string renamed = 10 [json_name = "other"];
          reserved 20, 22 to 25, 100 to max;
          reserved "old", "older";

          message Inner {
            enum Mode {
              MODE_UNSPECIFIED = 0;
              MODE_ON = 1;
            }
            Mode mode = 1;
            Thing.Inner self = 2;
          }
        }

        // A message whose nested type shadows a top-level name.
        message Shadow {
          message Kind {
            int32 x = 1;
          }
          .demo.v1.Kind top = 1;
          Kind nested = 2;
        }

        enum Kind {
          option allow_alias = true;
          KIND_UNSPECIFIED = 0;
          KIND_A = 1;
          KIND_ALIAS = 1;
          reserved 5, 7 to 9, 20 to max;
          reserved "KIND_OLD";
        }

        service Things {
          rpc Get(Thing) returns (Thing);
          rpc Watch(Thing) returns (stream Thing);
          rpc Upload(stream Thing) returns (Thing) {
            option deprecated = true;
          }
        }
        """;

    private const string Proto2 = """
        syntax = "proto2";

        package demo.legacy;

        message Old {
          required string id = 1;
          optional int32 size = 2 [default = 42];
          optional string label = 3 [default = "a \"quoted\"\n"];
          optional Color color = 4 [default = GREEN];
          optional double ratio = 5 [default = -inf];
          optional bytes blob = 6 [default = "\001\377"];
          repeated int32 packed_values = 7 [packed = true];
          extensions 100 to 199;

          enum Color {
            RED = 0;
            GREEN = 1;
          }
        }

        extend Old {
          optional string note = 100;
        }
        """;

    [Fact]
    public void Proto3_features_round_trip() => RoundTrip(("demo/v1/thing.proto", Proto3));

    [Fact]
    public void Proto2_features_round_trip() => RoundTrip(("demo/legacy/old.proto", Proto2));

    [Fact]
    public void The_bundled_protos_round_trip()
    {
        var protoc = Protoc.FindOrSkip();
        var original = BundledProtoSource.DescriptorSet();
        var printed = ProtoTextPrinter.Print(original);
        var compiled = protoc.Compile(printed);
        AssertSame(original, compiled);
    }

    [Fact]
    public void Prints_readable_source()
    {
        var protoc = Protoc.FindOrSkip();
        var set = protoc.Compile([("demo/v1/thing.proto", Proto3)]);
        var text = ProtoTextPrinter.Print(set.File[0]);
        Assert.Contains("map<string, Thing> children = 4;", text);
        Assert.Contains("optional int32 count = 2;", text);
        Assert.Contains("  oneof choice {\n    string text = 6;", text);
        Assert.Contains(".demo.v1.Kind top = 1;", text); // shadowed by Shadow.Kind
        Assert.Contains("rpc Watch(Thing) returns (stream Thing);", text);
        Assert.Contains("reserved 20, 22 to 25, 100 to max;", text);
        Assert.Contains("string renamed = 10 [json_name = \"other\"];", text);
        Assert.DoesNotContain("ChildrenEntry", text);
    }

    private static void RoundTrip(params (string Name, string Text)[] files)
    {
        var protoc = Protoc.FindOrSkip();
        var first = protoc.Compile(files);
        var printed = ProtoTextPrinter.Print(first);
        var second = protoc.Compile(printed);
        AssertSame(first, second);
    }

    private static void AssertSame(FileDescriptorSet expected, FileDescriptorSet actual)
    {
        Assert.Equal(expected.File.Count, actual.File.Count);
        for (var i = 0; i < expected.File.Count; i++)
        {
            var e = Normalize(expected.File[i]);
            var a = Normalize(actual.File[i]);
            Assert.True(e.Equals(a), $"{e.Name} differs:\nexpected {e}\nactual   {a}\nprinted:\n{ProtoTextPrinter.Print(expected.File[i])}");
        }
    }

    /// <summary>Without what the printer doesn't keep: source info, and json_name (protoc fills in its own).</summary>
    private static FileDescriptorProto Normalize(FileDescriptorProto file)
    {
        var copy = file.Clone();
        copy.SourceCodeInfo = null;
        foreach (var field in copy.Extension) field.ClearJsonName();
        foreach (var message in copy.MessageType) ClearJsonNames(message);
        return copy;
    }

    private static void ClearJsonNames(DescriptorProto message)
    {
        foreach (var field in message.Field.Concat(message.Extension))
        {
            // A json_name set in the source is kept; protoc's default one isn't printed.
            if (field.JsonName == DefaultJsonName(field.Name)) field.ClearJsonName();
        }
        foreach (var nested in message.NestedType) ClearJsonNames(nested);
    }

    private static string DefaultJsonName(string name) =>
        string.Concat(name.Split('_').Select((part, i) => i == 0 || part.Length == 0 ? part : char.ToUpperInvariant(part[0]) + part[1..]));

    private sealed class Protoc(string exe, string include)
    {
        public static Protoc FindOrSkip()
        {
            var root = Environment.GetEnvironmentVariable("NUGET_PACKAGES")
                ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages");
            var tools = Path.Combine(root, "grpc.tools");
            var platform = OperatingSystem.IsWindows() ? "windows_x64/protoc.exe"
                : OperatingSystem.IsMacOS() ? "macosx_universal/protoc"
                : RuntimeInformation.OSArchitecture == Architecture.Arm64 ? "linux_arm64/protoc" : "linux_x64/protoc";
            var version = Directory.Exists(tools) ? Directory.GetDirectories(tools).OrderDescending().FirstOrDefault() : null;
            var exe = version is null ? null : Path.Combine(version, "tools", platform);
            if (exe is null || !File.Exists(exe)) Assert.Skip("protoc from the Grpc.Tools package not found");
            return new Protoc(exe, Path.Combine(version!, "build", "native", "include"));
        }

        public FileDescriptorSet Compile(IEnumerable<(string Name, string Text)> files)
        {
            var dir = Path.Combine(Path.GetTempPath(), "sc-data-tunnel-tests", Guid.NewGuid().ToString("N"));
            var names = new List<string>();
            foreach (var (name, text) in files)
            {
                var path = Path.Combine(dir, name);
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.WriteAllText(path, text);
                names.Add(name);
            }
            var output = Path.Combine(dir, "out.binpb");
            var start = new ProcessStartInfo(exe)
            {
                WorkingDirectory = dir,
                RedirectStandardError = true,
                RedirectStandardOutput = true,
            };
            foreach (var arg in new[] { "-I.", $"-I{include}", $"--descriptor_set_out={output}" }.Concat(names)) start.ArgumentList.Add(arg);
            using var process = Process.Start(start)!;
            var errors = process.StandardError.ReadToEnd();
            process.WaitForExit();
            Assert.True(process.ExitCode == 0, $"protoc failed:\n{errors}\n{string.Join("\n---\n", files.Select(f => f.Text))}");
            return FileDescriptorSet.Parser.ParseFrom(File.ReadAllBytes(output));
        }
    }
}
