using System.Text.Json;
using System.Text.Json.Serialization;

namespace ScDataTunnel.Core.Settings;

/// <summary>
/// Loads <see cref="AppSettings"/> from <c>settings.json</c> in the app data folder, creating it with
/// defaults when missing. Environment variables (<c>GRPC_ADDRESS</c>, <c>GAME_CHANNEL</c>,
/// <c>GAME_DIR</c>, <c>HTTP_HOST</c>, <c>HTTP_PORT</c>, <c>EVENTS_BUFFER</c>, <c>WEB_DIR</c>,
/// <c>CHECK_FOR_UPDATES</c>)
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
        var path = Path.Combine(appDataDir, FileName);
        var settings = LoadOrCreateFile(path);
        return Validate(ApplyEnvironment(settings, getEnv), path);
    }

    /// <summary>
    /// Null or blank strings (e.g. <c>"webDir": null</c>) fall back to the defaults; numbers out of
    /// range are rejected with a message naming the setting.
    /// </summary>
    internal static AppSettings Validate(AppSettings settings, string path)
    {
        var defaults = new AppSettings();
        static string Or(string? value, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();

        settings = settings with
        {
            GrpcAddress = Or(settings.GrpcAddress, defaults.GrpcAddress),
            Channel = Or(settings.Channel, defaults.Channel),
            GameDir = string.IsNullOrWhiteSpace(settings.GameDir) ? null : settings.GameDir.Trim(),
            HttpHost = Or(settings.HttpHost, defaults.HttpHost),
            WebDir = Or(settings.WebDir, defaults.WebDir),
        };

        void Check(bool ok, string name, object value, string expected)
        {
            if (!ok) throw new InvalidOperationException($"Invalid {name} {value} in {path} (expected {expected}).");
        }
        Check(settings.HttpPort is >= 1 and <= 65535, "httpPort", settings.HttpPort, "1-65535");
        Check(settings.EventsBuffer >= 0, "eventsBuffer", settings.EventsBuffer, "0 or more");
        Check(settings.ProtoCacheBuilds >= 1, "protoCacheBuilds", settings.ProtoCacheBuilds, "1 or more");
        return settings;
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
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                throw new InvalidOperationException($"Could not read the settings file {path}: {ex.Message}", ex);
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
            CheckForUpdates = BoolFromEnv(getEnv, "CHECK_FOR_UPDATES") ?? settings.CheckForUpdates,
        };
    }

    private static bool? BoolFromEnv(Func<string, string?> getEnv, string name) => getEnv(name)?.Trim().ToLowerInvariant() switch
    {
        null or "" => null,
        "1" or "true" or "yes" => true,
        "0" or "false" or "no" => false,
        var raw => throw new InvalidOperationException($"Invalid value for {name}: \"{raw}\" (expected true or false)"),
    };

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
