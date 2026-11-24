using System.Text.Json;
using System.Text.Json.Serialization;

namespace ScDataTunnel.Core.Settings;

/// <summary>
/// Loads <see cref="AppSettings"/> from <c>settings.json</c> in the app data folder, creating it with
/// defaults when missing. Environment variables (<c>GRPC_ADDRESS</c>, <c>GAME_CHANNEL</c>,
/// <c>GAME_DIR</c>, <c>HTTP_HOST</c>, <c>HTTP_PORT</c>, <c>EVENTS_BUFFER</c>, <c>WEB_DIR</c>)
/// override the file, for development.
/// </summary>
public static class SettingsLoader
{
    public const string FileName = "settings.json";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
    };

    public static AppSettings Load(string appDataDir, Func<string, string?>? getEnv = null)
    {
        getEnv ??= Environment.GetEnvironmentVariable;
        var settings = LoadOrCreateFile(Path.Combine(appDataDir, FileName));
        return ApplyEnvironment(settings, getEnv);
    }

    private static AppSettings LoadOrCreateFile(string path)
    {
        if (File.Exists(path))
        {
            try
            {
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(path), JsonOptions) ?? new AppSettings();
            }
            catch (JsonException ex)
            {
                throw new InvalidOperationException($"Invalid settings file {path}: {ex.Message}", ex);
            }
        }

        var defaults = new AppSettings();
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            AtomicFile.WriteAllText(path, JsonSerializer.Serialize(defaults, JsonOptions));
        }
        catch (IOException)
        {
            // Not fatal: run on defaults.
        }
        catch (UnauthorizedAccessException)
        {
        }
        return defaults;
    }

    internal static AppSettings ApplyEnvironment(AppSettings settings, Func<string, string?> getEnv)
    {
        return settings with
        {
            GrpcAddress = NonEmpty(getEnv("GRPC_ADDRESS")) ?? settings.GrpcAddress,
            Channel = NonEmpty(getEnv("GAME_CHANNEL")) ?? settings.Channel,
            GameDir = NonEmpty(getEnv("GAME_DIR")) ?? settings.GameDir,
            HttpHost = NonEmpty(getEnv("HTTP_HOST")) ?? settings.HttpHost,
            HttpPort = IntFromEnv(getEnv, "HTTP_PORT") ?? settings.HttpPort,
            EventsBuffer = IntFromEnv(getEnv, "EVENTS_BUFFER") ?? settings.EventsBuffer,
            WebDir = NonEmpty(getEnv("WEB_DIR")) ?? settings.WebDir,
        };
    }

    private static string? NonEmpty(string? value) => string.IsNullOrEmpty(value) ? null : value;

    private static int? IntFromEnv(Func<string, string?> getEnv, string name)
    {
        var raw = getEnv(name);
        if (string.IsNullOrEmpty(raw)) return null;
        if (!int.TryParse(raw, out var value) || value < 0)
        {
            throw new InvalidOperationException(
                $"Invalid value for {name}: \"{raw}\" (expected a non-negative integer)");
        }
        return value;
    }
}
