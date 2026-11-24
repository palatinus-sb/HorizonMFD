using System.IO.MemoryMappedFiles;
using System.Text;
using Google.Protobuf;
using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Finds the telemetry descriptors that protoc-generated C++ code embeds in the game exe
/// (serialized <c>FileDescriptorProto</c>s), docs/PLAN.md 2.1.1. Reads the file on disk only.
/// </summary>
/// <remarks>
/// Each embedded descriptor starts with its <c>name</c> field: tag <c>0x0A</c>, a varint length,
/// then the file name. The end isn't stored, so fields are walked forward while they look like a
/// <c>FileDescriptorProto</c> serialized by protoc (known field numbers with the right wire type,
/// in ascending order, singular fields once), and the prefix up to there is parsed.
/// </remarks>
public static class ExeDescriptorExtractor
{
    /// <summary>FileDescriptorProto field number → whether it may repeat. All are length-delimited except 10, 11 and 14.</summary>
    private static readonly Dictionary<int, bool> Fields = new()
    {
        [1] = false, // name
        [2] = false, // package
        [3] = true,  // dependency
        [4] = true,  // message_type
        [5] = true,  // enum_type
        [6] = true,  // service
        [7] = true,  // extension
        [8] = false, // options
        [9] = false, // source_code_info
        [10] = true, // public_dependency (varint, or packed)
        [11] = true, // weak_dependency (varint, or packed)
        [12] = false, // syntax
        [14] = false, // edition (varint)
        [15] = true, // option_dependency
    };

    private const int ChunkSize = 64 * 1024 * 1024;

    /// <summary>
    /// Extracts <paramref name="entryFile"/> and everything it imports. Throws
    /// <see cref="InvalidDataException"/> with the reason when something can't be found.
    /// </summary>
    public static FileDescriptorSet Extract(string exePath, string entryFile = TelemetryProto.EntryFile, CancellationToken ct = default)
    {
        using var file = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (file.Length == 0) throw new InvalidDataException($"{exePath} is empty");
        using var map = MemoryMappedFile.CreateFromFile(file, null, 0, MemoryMappedFileAccess.Read, HandleInheritability.None, leaveOpen: true);
        using var view = map.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read);
        return Extract(new MappedBytes(view, file.Length), entryFile, ct);
    }

    /// <summary>Same as <see cref="Extract(string, string, CancellationToken)"/> on an in-memory buffer.</summary>
    public static FileDescriptorSet Extract(byte[] data, string entryFile = TelemetryProto.EntryFile, CancellationToken ct = default) =>
        Extract(new ArrayBytes(data), entryFile, ct);

    private static FileDescriptorSet Extract(IBytes data, string entryFile, CancellationToken ct)
    {
        var found = new Dictionary<string, FileDescriptorProto>();
        var pending = new Queue<string>();
        pending.Enqueue(entryFile);
        while (pending.Count > 0)
        {
            var name = pending.Dequeue();
            if (found.ContainsKey(name) || name.StartsWith("google/protobuf/", StringComparison.Ordinal)) continue;
            var proto = FindFile(data, name, ct)
                ?? throw new InvalidDataException($"no embedded descriptor for {name}");
            if (name == entryFile && proto.Package != TelemetryProto.Package)
            {
                throw new InvalidDataException($"{name} has package '{proto.Package}', expected {TelemetryProto.Package}");
            }
            found[name] = proto;
            foreach (var dep in proto.Dependency) pending.Enqueue(dep);
        }

        var set = new FileDescriptorSet();
        // Dependencies first is not required (DescriptorProtoSource orders them), but keeps the set readable.
        set.File.AddRange(found.Values.Reverse());
        return set;
    }

    /// <summary>Returns the first match that parses as a descriptor named <paramref name="name"/>.</summary>
    private static FileDescriptorProto? FindFile(IBytes data, string name, CancellationToken ct)
    {
        var needle = Encoding.UTF8.GetBytes(name);
        var prefix = new List<byte> { 0x0A };
        WriteVarint(prefix, (uint)needle.Length);
        var header = prefix.Concat(needle).ToArray();

        foreach (var start in data.FindAll(header, ct))
        {
            var length = MeasureDescriptor(data, start);
            if (length <= header.Length) continue;
            try
            {
                var proto = FileDescriptorProto.Parser.ParseFrom(data.Slice(start, length));
                if (proto.Name == name) return proto;
            }
            catch (InvalidProtocolBufferException)
            {
                // Not a descriptor after all; try the next match.
            }
        }
        return null;
    }

    /// <summary>Length of the longest prefix at <paramref name="start"/> that is a plausible protoc-serialized FileDescriptorProto.</summary>
    internal static int MeasureDescriptor(IBytes data, long start)
    {
        long pos = start;
        long lastGoodEnd = start;
        var lastField = 0;
        var end = data.Length;

        while (pos < end)
        {
            if (!TryReadVarint(data, ref pos, out var tag) || tag == 0) break;
            var fieldNumber = (int)(tag >> 3);
            var wireType = (int)(tag & 7);
            if (!Fields.TryGetValue(fieldNumber, out var repeatable)) break;
            if (fieldNumber < lastField || (fieldNumber == lastField && !repeatable)) break;

            var varintField = fieldNumber is 10 or 11 or 14;
            if (wireType == 0 && varintField)
            {
                if (!TryReadVarint(data, ref pos, out _)) break;
            }
            else if (wireType == 2 && (fieldNumber != 14))
            {
                if (!TryReadVarint(data, ref pos, out var len) || len > int.MaxValue || pos + (long)len > end) break;
                pos += (long)len;
            }
            else
            {
                break;
            }

            lastField = fieldNumber;
            lastGoodEnd = pos;
            if (lastGoodEnd - start > int.MaxValue / 2) break;
        }
        return (int)(lastGoodEnd - start);
    }

    private static bool TryReadVarint(IBytes data, ref long pos, out ulong value)
    {
        value = 0;
        for (var shift = 0; shift < 64; shift += 7)
        {
            if (pos >= data.Length) return false;
            var b = data[pos++];
            value |= (ulong)(b & 0x7F) << shift;
            if ((b & 0x80) == 0) return true;
        }
        return false;
    }

    private static void WriteVarint(List<byte> buffer, uint value)
    {
        while (value >= 0x80)
        {
            buffer.Add((byte)(value | 0x80));
            value >>= 7;
        }
        buffer.Add((byte)value);
    }

    // ---- Byte access over an array or a memory-mapped view ---------------------------------

    internal interface IBytes
    {
        long Length { get; }
        byte this[long index] { get; }
        byte[] Slice(long start, int length);
        IEnumerable<long> FindAll(byte[] needle, CancellationToken ct);
    }

    private sealed class ArrayBytes(byte[] data) : IBytes
    {
        public long Length => data.Length;
        public byte this[long index] => data[index];
        public byte[] Slice(long start, int length) => data.AsSpan((int)start, length).ToArray();

        public IEnumerable<long> FindAll(byte[] needle, CancellationToken ct)
        {
            var offset = 0;
            while (true)
            {
                ct.ThrowIfCancellationRequested();
                var i = data.AsSpan(offset).IndexOf(needle);
                if (i < 0) yield break;
                yield return offset + i;
                offset += i + 1;
            }
        }
    }

    private sealed unsafe class MappedBytes(MemoryMappedViewAccessor view, long length) : IBytes
    {
        public long Length => length;

        public byte this[long index] => view.ReadByte(index);

        public byte[] Slice(long start, int count)
        {
            var result = new byte[count];
            view.ReadArray(start, result, 0, count);
            return result;
        }

        public IEnumerable<long> FindAll(byte[] needle, CancellationToken ct)
        {
            var results = new List<long>();
            byte* basePtr = null;
            view.SafeMemoryMappedViewHandle.AcquirePointer(ref basePtr);
            try
            {
                basePtr += view.PointerOffset;
                // Chunks overlap by the needle length so matches across a boundary are found.
                for (long chunkStart = 0; chunkStart < length; chunkStart += ChunkSize)
                {
                    ct.ThrowIfCancellationRequested();
                    var chunkLength = (int)Math.Min(ChunkSize + needle.Length - 1, length - chunkStart);
                    var span = new ReadOnlySpan<byte>(basePtr + chunkStart, chunkLength);
                    var offset = 0;
                    while (true)
                    {
                        var i = span[offset..].IndexOf(needle);
                        if (i < 0) break;
                        var at = chunkStart + offset + i;
                        if (at < chunkStart + ChunkSize) results.Add(at);
                        offset += i + 1;
                    }
                }
            }
            finally
            {
                view.SafeMemoryMappedViewHandle.ReleasePointer();
            }
            return results;
        }
    }
}
