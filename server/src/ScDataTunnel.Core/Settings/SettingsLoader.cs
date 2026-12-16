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

    internal static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
    };

    /// <param name="onMigrated">Called with a message when a file from an earlier build was upgraded.</param>
    public static AppSettings Load(string appDataDir, Func<string, string?>? getEnv = null, Action<string>? onMigrated = null)
    {
        getEnv ??= Environment.GetEnvironmentVariable;
        var path = Path.Combine(appDataDir, FileName);
        var settings = LoadOrCreateFile(path, onMigrated);
        return Validate(ApplyEnvironment(settings, getEnv), path);
    }

    /// <summary>
    /// Upgrades settings read from a file of an older <paramref name="fromVersion"/> (0 when the
    /// file has no <c>settingsVersion</c>). Earlier builds wrote every default into the file, so
    /// values there that equal an old default were never chosen by the user:
    /// <list type="bullet">
    /// <item>before 2: <c>"httpHost": "127.0.0.1"</c> becomes <c>0.0.0.0</c> (this PC and the LAN);</item>
    /// <item>before 3: <c>"httpPort": 3000</c> (busy with web dev servers) becomes <see cref="AppSettings.DefaultHttpPort"/>.</item>
    /// </list>
    /// Values written after a file has the current version are respected.
    /// </summary>
    internal static AppSettings Migrate(AppSettings settings, int fromVersion) => settings with
    {
        HttpHost = fromVersion < 2 && settings.HttpHost?.Trim() == "127.0.0.1" ? "0.0.0.0" : settings.HttpHost!,
        HttpPort = fromVersion < 3 && settings.HttpPort == AppSettings.OldHttpPort ? AppSettings.DefaultHttpPort : settings.HttpPort,
        SettingsVersion = AppSettings.CurrentVersion,
    };

    /// <summary>The file's <c>settingsVersion</c>, or 0 when it has none.</summary>
    private static int ReadVersion(string json)
    {
        try
        {
            var node = System.Text.Json.Nodes.JsonNode.Parse(json, null, new JsonDocumentOptions
            {
                CommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            });
            return node is System.Text.Json.Nodes.JsonObject obj && obj["settingsVersion"] is { } v && v.GetValueKind() == JsonValueKind.Number
                ? v.GetValue<int>()
                : 0;
        }
        catch (Exception ex) when (ex is JsonException or FormatException or InvalidOperationException)
        {
            return 0;
        }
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
            ProtoSources = settings.ProtoSources ?? defaults.ProtoSources,
        };

        void Check(bool ok, string name, object value, string expected)
        {
            if (!ok) throw new InvalidOperationException($"Invalid {name} {value} in {path} (expected {expected}).");
        }
        Check(settings.HttpPort is >= 1 and <= 65535, "httpPort", settings.HttpPort, "1-65535");
        Check(settings.EventsBuffer >= 0, "eventsBuffer", settings.EventsBuffer, "0 or more");
        Check(settings.ProtoCacheBuilds >= 1, "protoCacheBuilds", settings.ProtoCacheBuilds, "1 or more");
        foreach (var (channel, mode) in settings.ProtoSources)
        {
            Check(Protos.ProtoSourceModes.TryParse(mode, out _), $"protoSources.{channel}", mode ?? "null", string.Join(", ", Protos.ProtoSourceModes.Names));
        }
        return settings;
    }

    internal static AppSettings LoadOrCreateFile(string path, Action<string>? onMigrated)
    {
        if (File.Exists(path))
        {
            try
            {
                var text = File.ReadAllText(path);
                var settings = JsonSerializer.Deserialize<AppSettings>(text, JsonOptions) ?? new AppSettings();
                var version = ReadVersion(text);
                if (version >= AppSettings.CurrentVersion) return settings;

                var migrated = Migrate(settings, version);
                var changes = new List<string>();
                if (migrated.HttpHost != settings.HttpHost) changes.Add($"httpHost {settings.HttpHost} → {migrated.HttpHost} (this PC and the LAN)");
                if (migrated.HttpPort != settings.HttpPort) changes.Add($"httpPort {settings.HttpPort} → {migrated.HttpPort}");
                // Only rewritten when something changed, so a hand-written file keeps its comments.
                if (changes.Count > 0)
                {
                    TryWrite(path, migrated);
                    onMigrated?.Invoke($"{path}: replaced old defaults: {string.Join(", ", changes)}");
                }
                return migrated;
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
        TryWrite(path, defaults);
        return defaults;
    }

    /// <summary>Not fatal when it fails: the app runs on what it read.</summary>
    private static void TryWrite(string path, AppSettings settings)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            AtomicFile.WriteAllText(path, JsonSerializer.Serialize(settings, JsonOptions));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
        }
    }

    /// <summary>The settings (by their JSON name) that an environment variable overrides, and that variable.</summary>
    public static readonly IReadOnlyDictionary<string, string> EnvironmentVariables = new Dictionary<string, string>
    {
        ["grpcAddress"] = "GRPC_ADDRESS",
        ["channel"] = "GAME_CHANNEL",
        ["gameDir"] = "GAME_DIR",
        ["httpHost"] = "HTTP_HOST",
        ["httpPort"] = "HTTP_PORT",
        ["eventsBuffer"] = "EVENTS_BUFFER",
        ["webDir"] = "WEB_DIR",
        ["checkForUpdates"] = "CHECK_FOR_UPDATES",
    };

    /// <summary>The settings an environment variable currently overrides: setting name → variable.</summary>
    public static IReadOnlyDictionary<string, string> Overridden(Func<string, string?> getEnv) =>
        EnvironmentVariables.Where(kv => !string.IsNullOrEmpty(getEnv(kv.Value))).ToDictionary(kv => kv.Key, kv => kv.Value);

    /// <summary>Writes the settings file (atomically). Throws on IO errors, unlike the loader's own writes.</summary>
    internal static void Write(string path, AppSettings settings)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        AtomicFile.WriteAllText(path, JsonSerializer.Serialize(settings, JsonOptions));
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
