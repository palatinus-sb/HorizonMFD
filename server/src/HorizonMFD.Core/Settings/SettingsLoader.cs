using System.Text.Json;
using System.Text.Json.Serialization;

namespace HorizonMFD.Core.Settings;

/// <summary>
/// Loads <see cref="AppSettings"/> from <c>settings.json</c> in the app data folder, creating it with
/// defaults when missing. Environment variables (<see cref="EnvironmentVariables"/>) override the
/// file, for development.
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
            // Not a JsonNode: that throws for a property written twice, where the settings take the last one.
            using var doc = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                CommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            });
            return doc.RootElement.ValueKind == JsonValueKind.Object
                && doc.RootElement.TryGetProperty("settingsVersion", out var v)
                && v.ValueKind == JsonValueKind.Number
                && v.TryGetInt32(out var version)
                ? version
                : 0;
        }
        catch (JsonException)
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
            UpdateChannel = Or(settings.UpdateChannel, defaults.UpdateChannel),
        };

        void Check(bool ok, string name, object value, string expected)
        {
            if (!ok) throw new InvalidOperationException($"Invalid {name} {value} in {path} (expected {expected}).");
        }
        Check(IsGameAddress(settings.GrpcAddress), "grpcAddress", settings.GrpcAddress, "auto, host:port or an http(s) address");
        Check(settings.HttpPort is >= 1 and <= 65535, "httpPort", settings.HttpPort, "1-65535");
        Check(UpdateChannels.Parse(settings.UpdateChannel) is not null, "updateChannel", settings.UpdateChannel, string.Join(", ", UpdateChannels.Names));
        Check(settings.EventsBuffer >= 0, "eventsBuffer", settings.EventsBuffer, "0 or more");
        foreach (var (channel, mode) in settings.ProtoSources)
        {
            Check(Protos.ProtoSourceModes.TryParse(mode, out _), $"protoSources.{channel}", mode ?? "null", string.Join(", ", Protos.ProtoSourceModes.Names));
        }
        return settings with { UpdateChannel = UpdateChannels.Parse(settings.UpdateChannel)! };
    }

    /// <summary>An address <see cref="Grpc.TelemetryClient"/> can connect to: <c>auto</c>, <c>host:port</c> or an http(s) URL.</summary>
    internal static bool IsGameAddress(string value)
    {
        if (value.Equals(AppSettings.Auto, StringComparison.OrdinalIgnoreCase)) return true;
        var isUrl = value.Contains("://", StringComparison.Ordinal);
        return (isUrl || SettingsStore.IsHostAndPort(value))
            && Uri.TryCreate(isUrl ? value : "http://" + value, UriKind.Absolute, out var uri)
            && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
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

    /// <summary>
    /// The settings (by their JSON name) that an environment variable overrides, and that variable.
    /// Prefixed, so a generic <c>HTTP_PORT</c> set for another program changes nothing here.
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> EnvironmentVariables = new Dictionary<string, string>
    {
        ["grpcAddress"] = "HORIZONMFD_GRPC_ADDRESS",
        ["channel"] = "HORIZONMFD_GAME_CHANNEL",
        ["gameDir"] = "HORIZONMFD_GAME_DIR",
        ["httpHost"] = "HORIZONMFD_HTTP_HOST",
        ["httpPort"] = "HORIZONMFD_HTTP_PORT",
        ["eventsBuffer"] = "HORIZONMFD_EVENTS_BUFFER",
        ["webDir"] = "HORIZONMFD_WEB_DIR",
        ["checkForUpdates"] = "HORIZONMFD_CHECK_FOR_UPDATES",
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
        string? Text(string setting) => NonEmpty(getEnv(EnvironmentVariables[setting]));
        int? Int(string setting) => IntFromEnv(getEnv, EnvironmentVariables[setting]);
        bool? Bool(string setting) => BoolFromEnv(getEnv, EnvironmentVariables[setting]);
        return settings with
        {
            GrpcAddress = Text("grpcAddress") ?? settings.GrpcAddress,
            Channel = Text("channel") ?? settings.Channel,
            GameDir = Text("gameDir") ?? settings.GameDir,
            HttpHost = Text("httpHost") ?? settings.HttpHost,
            HttpPort = Int("httpPort") ?? settings.HttpPort,
            EventsBuffer = Int("eventsBuffer") ?? settings.EventsBuffer,
            WebDir = Text("webDir") ?? settings.WebDir,
            CheckForUpdates = Bool("checkForUpdates") ?? settings.CheckForUpdates,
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
