using System.Text.Json;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Where the telemetry message definitions come from, and how frames are decoded with them.
/// Only <see cref="BundledProtoSource"/> exists so far. Reflection, the per-build cache and
/// extraction from the game exe will implement this too (docs/PLAN.md 2.1.1).
/// </summary>
public interface IProtoSource
{
    /// <summary>Reported as <c>protoSource</c> in <c>/status</c>: reflection, cache, extracted or bundled.</summary>
    string Name { get; }

    /// <summary>Field names of <c>TelemetryStreamResponse</c>, in declaration order.</summary>
    IReadOnlyList<string> SectionNames { get; }

    /// <summary>
    /// Decodes one serialized <c>TelemetryStreamResponse</c> into its set sections. Unset sections
    /// are left out. Values use proto field names, enums as strings, 64-bit integers as strings,
    /// and include default values.
    /// </summary>
    IReadOnlyList<KeyValuePair<string, JsonElement>> Decode(ReadOnlySpan<byte> frame);
}
