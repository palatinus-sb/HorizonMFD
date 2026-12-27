using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using HorizonMFD.Core.Protos;

namespace HorizonMFD.Core.Settings;

/// <summary>The settings the settings page edits. The rest of the file is kept as it is.</summary>
public sealed record SettingsEdit(
    string GrpcAddress,
    string Channel,
    string? GameDir,
    string HttpHost,
    int HttpPort,
    bool BringGameToFront,
    bool CheckForUpdates,
    bool SendWhenNotFocused = false,
    IReadOnlyDictionary<string, string>? ProtoSources = null,
    bool NotifyOnStart = true,
    bool BlockSystemKeys = true,
    string? UpdateChannel = null)
{
    public static SettingsEdit From(AppSettings s) =>
        new(s.GrpcAddress, s.Channel, s.GameDir, s.HttpHost, s.HttpPort, s.BringGameToFront, s.CheckForUpdates, s.SendWhenNotFocused, s.ProtoSources, s.NotifyOnStart, s.BlockSystemKeys, s.UpdateChannel);
}

/// <param name="Errors">Setting name → what is wrong; null when saved.</param>
/// <param name="RestartRequired">Settings that differ from what the running app uses and only apply after a restart.</param>
/// <param name="Warnings">Saved, but worth a look (e.g. a game folder that doesn't exist).</param>
public sealed record SettingsSaveResult(
    IReadOnlyDictionary<string, string>? Errors,
    IReadOnlyList<string> RestartRequired,
    IReadOnlyList<string> Warnings);

/// <param name="RestartRequired">As in <see cref="SettingsSaveResult"/>.</param>
/// <param name="SecurityChanges">Settings the backup changed that decide who can reach the app and where key presses go.</param>
public sealed record SettingsRestoreResult(IReadOnlyList<string> RestartRequired, IReadOnlyList<string> SecurityChanges);

/// <summary>
/// <c>settings.json</c> for the settings page: reads the file's own values (without environment
/// overrides), saves edits, and tells which ones need a restart. The running app keeps what it read at
/// startup (<see cref="Running"/>), except the settings in <see cref="LiveSettings"/>, which follow
/// <see cref="Current"/>.
/// </summary>
public sealed partial class SettingsStore
{
    /// <summary>
    /// Applied as soon as they are saved (notifyOnStart: read at each launch, so nothing to restart);
    /// everything else waits for a restart.
    /// </summary>
    public static readonly IReadOnlySet<string> LiveSettings = new HashSet<string>
    {
        "bringGameToFront", "sendWhenNotFocused", "blockSystemKeys", "notifyOnStart", "checkForUpdates", "updateChannel",
    };

    private readonly Func<string, string?> _getEnv;
    private readonly Lock _gate = new();
    private AppSettings _current;

    /// <param name="running">The settings the app started with (environment applied).</param>
    public SettingsStore(string appDataDir, AppSettings running, Func<string, string?>? getEnv = null)
    {
        FilePath = Path.Combine(appDataDir, SettingsLoader.FileName);
        Running = running;
        _current = running;
        _getEnv = getEnv ?? Environment.GetEnvironmentVariable;
    }

    public string FilePath { get; }

    /// <summary>Raised after settings are saved, so live settings show in <c>/status</c> at once.</summary>
    public event Action? Saved;

    /// <summary>What the app started with.</summary>
    public AppSettings Running { get; }

    /// <summary>The last saved settings with the environment applied: what a restart would use.</summary>
    public AppSettings Current => Volatile.Read(ref _current);

    /// <summary>Setting name → the environment variable overriding it.</summary>
    public IReadOnlyDictionary<string, string> EnvironmentOverrides => SettingsLoader.Overridden(_getEnv);

    /// <summary>Saved settings that wait for a restart.</summary>
    public IReadOnlyList<string> RestartPending => RestartFields(Running, Current);

    /// <summary>The file's values, without environment overrides (defaults when there is no file).</summary>
    /// <exception cref="InvalidOperationException">The file can't be read or parsed.</exception>
    public AppSettings ReadFile()
    {
        lock (_gate)
        {
            return ReadFileLocked();
        }
    }

    private AppSettings ReadFileLocked() =>
        File.Exists(FilePath) ? SettingsLoader.Validate(SettingsLoader.LoadOrCreateFile(FilePath, null), FilePath) : new AppSettings();

    /// <exception cref="InvalidOperationException">The file can't be read, parsed or written.</exception>
    public SettingsSaveResult Save(SettingsEdit edit)
    {
        var errors = Check(edit, out var warnings);
        if (errors.Count > 0) return new SettingsSaveResult(errors, [], []);
        lock (_gate)
        {
            var current = ReadFileLocked();
            var file = current with
            {
                // Left out (older clients): kept as it is. Automatic is the default, so it isn't written.
                ProtoSources = edit.ProtoSources is null ? current.ProtoSources : CleanProtoSources(edit.ProtoSources),
                GrpcAddress = edit.GrpcAddress.Trim(),
                Channel = edit.Channel.Trim(),
                GameDir = string.IsNullOrWhiteSpace(edit.GameDir) ? null : edit.GameDir.Trim(),
                HttpHost = edit.HttpHost.Trim(),
                HttpPort = edit.HttpPort,
                BringGameToFront = edit.BringGameToFront,
                CheckForUpdates = edit.CheckForUpdates,
                SendWhenNotFocused = edit.SendWhenNotFocused,
                NotifyOnStart = edit.NotifyOnStart,
                BlockSystemKeys = edit.BlockSystemKeys,
                // Left out (older clients): kept as it is.
                UpdateChannel = edit.UpdateChannel is null ? current.UpdateChannel : UpdateChannels.Parse(edit.UpdateChannel)!,
                SettingsVersion = AppSettings.CurrentVersion,
            };
            try
            {
                SettingsLoader.Write(FilePath, file);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                throw new InvalidOperationException($"Could not write {FilePath}: {ex.Message}", ex);
            }
            Volatile.Write(ref _current, SettingsLoader.Validate(SettingsLoader.ApplyEnvironment(file, _getEnv), FilePath));
        }
        try
        {
            Saved?.Invoke();
        }
        catch (Exception)
        {
            // A listener failing doesn't undo the save.
        }
        return new SettingsSaveResult(null, RestartPending, warnings);
    }

    /// <summary>Checks a backup's <c>settings.json</c> before anything is restored.</summary>
    /// <exception cref="InvalidOperationException">It doesn't parse, or has invalid values.</exception>
    public static void CheckBackup(string json)
    {
        const string where = "the backup's settings.json";
        AppSettings? parsed;
        try
        {
            parsed = JsonSerializer.Deserialize<AppSettings>(json, SettingsLoader.JsonOptions);
        }
        catch (JsonException ex)
        {
            throw new InvalidOperationException($"Invalid {where}: {ex.Message}", ex);
        }
        SettingsLoader.Validate(parsed ?? throw new InvalidOperationException($"Invalid {where}: empty"), where);
    }

    /// <summary>
    /// Replaces <c>settings.json</c> with a backup's (checked with <see cref="CheckBackup"/> first) and
    /// reloads it. The backup's <c>webDir</c> is left out: it names the folder the app's own pages are
    /// served from, which belongs to this install, and a backup from someone else could swap them.
    /// </summary>
    /// <exception cref="InvalidOperationException">The file can't be written or read back.</exception>
    public SettingsRestoreResult Restore(string json)
    {
        CheckBackup(json);
        IReadOnlyList<string> securityChanges;
        lock (_gate)
        {
            AppSettings before;
            try
            {
                before = ReadFileLocked();
            }
            catch (InvalidOperationException)
            {
                // A broken settings.json is a good reason to restore one.
                before = new AppSettings();
            }
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
                AtomicFile.WriteAllText(FilePath, json);
                var restored = ReadFileLocked();
                if (restored.WebDir != before.WebDir)
                {
                    restored = restored with { WebDir = before.WebDir };
                    SettingsLoader.Write(FilePath, restored);
                }
                securityChanges = SecurityChanges(before, restored);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                throw new InvalidOperationException($"Could not write {FilePath}: {ex.Message}", ex);
            }
            Volatile.Write(ref _current, SettingsLoader.Validate(SettingsLoader.ApplyEnvironment(ReadFileLocked(), _getEnv), FilePath));
        }
        try
        {
            Saved?.Invoke();
        }
        catch (Exception)
        {
            // A listener failing doesn't undo the restore.
        }
        return new SettingsRestoreResult(RestartPending, securityChanges);
    }

    private static List<string> SecurityChanges(AppSettings before, AppSettings after)
    {
        var changed = new List<string>();
        if (before.HttpHost != after.HttpHost) changed.Add("httpHost");
        if (before.SendWhenNotFocused != after.SendWhenNotFocused) changed.Add("sendWhenNotFocused");
        if (before.BlockSystemKeys != after.BlockSystemKeys) changed.Add("blockSystemKeys");
        if (before.GrpcAddress != after.GrpcAddress) changed.Add("grpcAddress");
        return changed;
    }

    /// <summary>Setting name → what is wrong with it. Empty when all is well.</summary>
    internal static Dictionary<string, string> Check(SettingsEdit edit, out List<string> warnings)
    {
        warnings = [];
        var errors = new Dictionary<string, string>();
        var grpc = edit.GrpcAddress?.Trim() ?? "";
        if (!SettingsLoader.IsGameAddress(grpc))
        {
            errors["grpcAddress"] = "Use auto, or host:port such as 127.0.0.1:2942";
        }
        var channel = edit.Channel?.Trim() ?? "";
        if (!string.Equals(channel, AppSettings.Auto, StringComparison.OrdinalIgnoreCase) && !ChannelName().IsMatch(channel))
        {
            errors["channel"] = "Use auto, or a channel folder name such as LIVE or PTU";
        }
        if (!string.IsNullOrWhiteSpace(edit.GameDir))
        {
            var dir = edit.GameDir.Trim();
            if (!Path.IsPathFullyQualified(dir)) errors["gameDir"] = "Use a full path, e.g. C:\\Program Files\\Roberts Space Industries\\StarCitizen";
            else if (!Directory.Exists(dir)) warnings.Add($"The game folder {dir} doesn't exist (yet).");
        }
        var host = edit.HttpHost?.Trim() ?? "";
        if (!string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) && !IPAddress.TryParse(host.Trim('[', ']'), out _))
        {
            errors["httpHost"] = "Use an IP address: 0.0.0.0 for this PC and the LAN, 127.0.0.1 for this PC only";
        }
        if (edit.HttpPort is < 1 or > 65535) errors["httpPort"] = "Use a port from 1 to 65535";
        if (edit.UpdateChannel is not null && UpdateChannels.Parse(edit.UpdateChannel) is null)
        {
            errors["updateChannel"] = $"Use one of {string.Join(", ", UpdateChannels.Names)}";
        }
        foreach (var (key, value) in edit.ProtoSources ?? new Dictionary<string, string>())
        {
            if (!ChannelName().IsMatch(key?.Trim() ?? ""))
            {
                errors["protoSources"] = $"\"{key}\" isn't a channel folder name such as LIVE or PTU";
                break;
            }
            if (!ProtoSourceModes.TryParse(value, out _))
            {
                errors["protoSources"] = $"Use one of {string.Join(", ", ProtoSourceModes.Names)} for {key}";
                break;
            }
        }
        return errors;
    }

    /// <summary>Trimmed, without <c>auto</c> entries, with the mode names as written in the file.</summary>
    private static ProtoSourceMap CleanProtoSources(IReadOnlyDictionary<string, string> sources)
    {
        var result = new ProtoSourceMap();
        foreach (var (key, value) in sources)
        {
            if (ProtoSourceModes.TryParse(value, out var mode) && mode != ProtoSourceMode.Auto) result[key.Trim()] = mode.Name();
        }
        return result;
    }

    /// <summary>Two <c>protoSources</c> maps naming the same mode for every channel (unset = auto).</summary>
    internal static bool SameProtoSources(IReadOnlyDictionary<string, string>? a, IReadOnlyDictionary<string, string>? b)
    {
        var channels = (a?.Keys ?? []).Concat(b?.Keys ?? []).Distinct(StringComparer.OrdinalIgnoreCase);
        return channels.All(c => ProtoSourceModes.For(a, c) == ProtoSourceModes.For(b, c));
    }

    internal static bool IsHostAndPort(string value)
    {
        var colon = value.LastIndexOf(':');
        if (colon <= 0 || colon == value.Length - 1) return false;
        var host = value[..colon];
        return !host.Any(c => char.IsWhiteSpace(c) || c == '/')
            && int.TryParse(value[(colon + 1)..], System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var port)
            && port is >= 1 and <= 65535;
    }

    [GeneratedRegex("^[A-Za-z0-9_-]{1,32}$")]
    private static partial Regex ChannelName();

    /// <summary>The edited settings that differ between two, other than the live ones.</summary>
    internal static IReadOnlyList<string> RestartFields(AppSettings running, AppSettings saved)
    {
        var a = SettingsEdit.From(running);
        var b = SettingsEdit.From(saved);
        var changed = new List<string>();
        void Compare<T>(string name, T x, T y)
        {
            if (!EqualityComparer<T>.Default.Equals(x, y) && !LiveSettings.Contains(name)) changed.Add(name);
        }
        Compare("grpcAddress", a.GrpcAddress, b.GrpcAddress);
        Compare("channel", a.Channel, b.Channel);
        Compare("gameDir", a.GameDir, b.GameDir);
        Compare("httpHost", a.HttpHost, b.HttpHost);
        Compare("httpPort", a.HttpPort, b.HttpPort);
        Compare("bringGameToFront", a.BringGameToFront, b.BringGameToFront);
        Compare("checkForUpdates", a.CheckForUpdates, b.CheckForUpdates);
        Compare("sendWhenNotFocused", a.SendWhenNotFocused, b.SendWhenNotFocused);
        Compare("notifyOnStart", a.NotifyOnStart, b.NotifyOnStart);
        Compare("blockSystemKeys", a.BlockSystemKeys, b.BlockSystemKeys);
        Compare("updateChannel", a.UpdateChannel, b.UpdateChannel);
        if (!SameProtoSources(a.ProtoSources, b.ProtoSources)) changed.Add("protoSources");
        return changed;
    }
}
