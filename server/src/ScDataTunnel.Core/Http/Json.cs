using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;

namespace ScDataTunnel.Core.Http;

internal static class Json
{
    /// <summary>
    /// camelCase envelopes (<c>updatedAt</c>, <c>framesReceived</c>, …) with nulls written out, matching
    /// what <c>web/</c> expects. Section data is raw JSON and keeps proto names.
    /// </summary>
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        // Like JSON.stringify: don't escape ' < > & etc. Responses are JSON, never embedded in HTML.
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        Converters = { new IsoUtcDateConverter() },
        // Layout JSON written by hand or by the browser needn't put "kind" first (InputAction).
        AllowOutOfOrderMetadataProperties = true,
    };

    public static Task Write(HttpContext ctx, int statusCode, object body)
    {
        ctx.Response.StatusCode = statusCode;
        ctx.Response.Headers.CacheControl = "no-store";
        return ctx.Response.WriteAsJsonAsync(body, body.GetType(), Options, "application/json; charset=utf-8");
    }

    public static string Serialize(object body) => JsonSerializer.Serialize(body, body.GetType(), Options);

    /// <summary>Writes dates like JavaScript's <c>toISOString()</c>: <c>2026-11-23T18:04:11.120Z</c>.</summary>
    private sealed class IsoUtcDateConverter : JsonConverter<DateTimeOffset>
    {
        public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
            DateTimeOffset.Parse(reader.GetString()!, CultureInfo.InvariantCulture);

        public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) =>
            writer.WriteStringValue(value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture));
    }
}
