using System.Buffers.Text;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using HorizonMFD.Core.Settings;

namespace HorizonMFD.Core.Pairing;

/// <summary>A device paired over the LAN. Only the SHA-256 hash of its token is kept.</summary>
/// <param name="Screen">The screen the device last reported, for layouts that fit it. Null until it reports one.</param>
/// <param name="AnyKey">Whether it may send any key, for scripts using its token. Otherwise only what the buttons of saved layouts do.</param>
public sealed record PairedDevice(
    string Id, string Name, string TokenHash, DateTimeOffset PairedAt, DateTimeOffset LastSeen, DeviceScreen? Screen = null, bool AnyKey = false);

/// <summary>
/// A device's physical screen in CSS pixels, short side first (<see cref="Width"/> ≤ <see cref="Height"/>),
/// so rotating the device or going fullscreen doesn't change it. A layout picks its own orientation.
/// </summary>
public sealed record DeviceScreen(int Width, int Height, double PixelRatio, DateTimeOffset ReportedAt)
{
    /// <summary>The same values, ignoring when they were reported.</summary>
    public bool SameAs(DeviceScreen? other) => other is not null && this with { ReportedAt = other.ReportedAt } == other;

    /// <summary>The same screen with the short side first.</summary>
    public DeviceScreen Normalized() => Width <= Height ? this : this with { Width = Height, Height = Width };
}

/// <summary>
/// A screen as a browser measured it (<c>screen.width/height</c>, <c>devicePixelRatio</c>), from the
/// viewer hub or with the pairing claim. Either orientation; it is stored normalized.
/// </summary>
public sealed record ScreenReport(int ScreenWidth, int ScreenHeight, double PixelRatio)
{
    public const int MinPx = 100;
    public const int MaxPx = 10_000;
    public const double MinPixelRatio = 0.5;
    public const double MaxPixelRatio = 8;

    /// <summary>Why the report can't be stored, or null when it's fine.</summary>
    public static string? Invalid(ScreenReport? report)
    {
        if (report is null) return "Missing screen";
        if (report.ScreenWidth is < MinPx or > MaxPx || report.ScreenHeight is < MinPx or > MaxPx)
        {
            return $"Screen sizes must be {MinPx}–{MaxPx} px";
        }
        if (!double.IsFinite(report.PixelRatio) || report.PixelRatio is < MinPixelRatio or > MaxPixelRatio)
        {
            return $"Pixel ratio must be {MinPixelRatio}–{MaxPixelRatio}";
        }
        return null;
    }

    public DeviceScreen ToScreen(DateTimeOffset at) =>
        new DeviceScreen(ScreenWidth, ScreenHeight, Math.Round(PixelRatio, 3), at).Normalized();
}

/// <summary>The one-time code shown on the PC while a device is being paired.</summary>
public sealed record PairingCode(string Code, DateTimeOffset ExpiresAt);

/// <summary>The outcome of <see cref="DeviceStore.Claim"/>: a device and its token, or an error.</summary>
public sealed record PairingResult(PairedDevice? Device, string? Token, string? Error)
{
    public bool Ok => Device is not null;
}

/// <summary>
/// Paired devices, in <c>devices.json</c> in the app data folder. A device pairs by
/// entering the one-time code the PC shows, and gets a long-lived random token in return. The file
/// only holds token hashes, so reading it does not let anyone in.
/// </summary>
public sealed class DeviceStore : IDisposable
{
    public const string FileName = "devices.json";
    public const int CodeDigits = 6;

    /// <summary>Wrong codes one address may enter before it is refused until the next code.</summary>
    public const int MaxAttemptsPerAddress = 5;

    /// <summary>
    /// Wrong codes from all addresses together that throw the code away: a device can change its
    /// address (IPv6), so the count per address alone doesn't stop guessing.
    /// </summary>
    public const int MaxAttempts = 25;

    public const int MaxNameLength = 40;
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);

    /// <summary>How often a changed "last seen" time is written, so a busy device doesn't rewrite the file on every request.</summary>
    private static readonly TimeSpan LastSeenSaveInterval = TimeSpan.FromMinutes(5);

    /// <summary>"Last seen" only needs minute precision.</summary>
    private static readonly TimeSpan LastSeenResolution = TimeSpan.FromMinutes(1);

    /// <summary>Added to the name of a file with broken content, which is kept.</summary>
    public const string UnreadableSuffix = ".unreadable";

    /// <summary>How long startup waits for a file another program (a virus scanner, a sync tool) has open.</summary>
    private const int LoadAttempts = 5;
    private static readonly TimeSpan LoadRetryDelay = TimeSpan.FromMilliseconds(100);

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private const string TooManyFromAddress = "Too many wrong codes from this device. Make a new code on the PC.";

    private readonly string _path;
    private readonly TimeProvider _time;
    private readonly ILogger<DeviceStore>? _log;
    private readonly Lock _lock = new();
    private readonly Dictionary<string, PairedDevice> _byHash = new(StringComparer.Ordinal);
    private PairingCode? _code;
    private int _failedAttempts;
    /// <summary>Wrong tries for the active code by address. At most <see cref="MaxAttempts"/> entries: each took a try.</summary>
    private readonly Dictionary<IPAddress, int> _failedByAddress = [];
    /// <summary>False while <c>devices.json</c> exists but couldn't be read: it must not be overwritten then.</summary>
    private bool _loaded;
    private bool _lastSeenDirty;
    private DateTimeOffset _lastSave;

    public DeviceStore(string appDataDir, TimeProvider? time = null, ILogger<DeviceStore>? log = null)
    {
        _path = Path.Combine(appDataDir, FileName);
        _time = time ?? TimeProvider.System;
        _log = log;
        _lastSave = _time.GetUtcNow();
        for (var attempt = 1; !TryLoad(); attempt++)
        {
            if (attempt == LoadAttempts)
            {
                _log?.LogWarning("Could not read {Path}; paired devices can't connect until it can be read", _path);
                break;
            }
            Thread.Sleep(LoadRetryDelay);
        }
    }

    /// <summary>Raised after a device pairs, changes or is revoked.</summary>
    public event Action? Changed;

    /// <summary>Raised with the device's id after it is revoked, so its open connections can be closed.</summary>
    public event Action<string>? Revoked;

    public IReadOnlyList<PairedDevice> List()
    {
        lock (_lock)
        {
            TryLoad();
            return [.. _byHash.Values.OrderBy(d => d.PairedAt)];
        }
    }

    /// <summary>The code being shown, or null when none is active.</summary>
    public PairingCode? ActiveCode
    {
        get
        {
            lock (_lock) return CurrentCode();
        }
    }

    /// <summary>A new code, replacing any earlier one.</summary>
    public PairingCode StartPairing()
    {
        lock (_lock)
        {
            var code = RandomNumberGenerator.GetInt32(0, (int)Math.Pow(10, CodeDigits)).ToString($"D{CodeDigits}", System.Globalization.CultureInfo.InvariantCulture);
            _code = new PairingCode(code, _time.GetUtcNow() + CodeLifetime);
            _failedAttempts = 0;
            _failedByAddress.Clear();
            return _code;
        }
    }

    /// <summary>
    /// Pairs a device with the active code. A code works once and can't be brute-forced: after
    /// <see cref="MaxAttemptsPerAddress"/> wrong guesses an address is refused, whatever it enters, while
    /// others can still pair, and <see cref="MaxAttempts"/> in total throw the code away.
    /// </summary>
    /// <param name="from">The address asking; every unknown one (null) counts as the same.</param>
    public PairingResult Claim(string? code, string? name, IPAddress? from = null)
    {
        var address = from is null ? IPAddress.None : from.IsIPv4MappedToIPv6 ? from.MapToIPv4() : from;
        PairedDevice device;
        string token;
        lock (_lock)
        {
            var active = CurrentCode();
            if (active is null) return new(null, null, "No pairing code is active. Start pairing on the PC first.");
            var failed = _failedByAddress.GetValueOrDefault(address);
            if (failed >= MaxAttemptsPerAddress) return new(null, null, TooManyFromAddress);

            var entered = new string((code ?? "").Where(char.IsAsciiDigit).ToArray());
            if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(entered), Encoding.ASCII.GetBytes(active.Code)))
            {
                _failedByAddress[address] = ++failed;
                if (++_failedAttempts >= MaxAttempts)
                {
                    _code = null;
                    return new(null, null, "Too many wrong codes. Start pairing again on the PC.");
                }
                return new(null, null, failed >= MaxAttemptsPerAddress ? TooManyFromAddress : "Wrong code");
            }

            _code = null;
            token = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
            var now = _time.GetUtcNow();
            device = new PairedDevice(Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8)), CleanName(name), Hash(token), now, now);
            _byHash[device.TokenHash] = device;
            SaveLocked();
        }
        _log?.LogInformation("Paired device {Name} ({Id})", device.Name, device.Id);
        Changed?.Invoke();
        return new(device, token, null);
    }

    /// <summary>The device a token belongs to, or null. Also records when the device was last seen.</summary>
    public PairedDevice? Authenticate(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        var hash = Hash(token);
        lock (_lock)
        {
            TryLoad();
            if (!_byHash.TryGetValue(hash, out var device)) return null;
            var now = _time.GetUtcNow();
            if (now - device.LastSeen >= LastSeenResolution)
            {
                device = device with { LastSeen = now };
                _byHash[hash] = device;
                _lastSeenDirty = true;
            }
            if (_lastSeenDirty && now - _lastSave >= LastSeenSaveInterval) SaveLocked();
            return device;
        }
    }

    /// <inheritdoc cref="RecordScreen(string, DeviceScreen)"/>
    public bool RecordScreen(string id, ScreenReport report) => RecordScreen(id, report.ToScreen(_time.GetUtcNow()));

    /// <summary>
    /// Records the screen a paired device reported, short side first, so either orientation gives the
    /// same record. Writes the file only when the values change. False for an unknown device.
    /// </summary>
    public bool RecordScreen(string id, DeviceScreen screen)
    {
        screen = screen.Normalized();
        return Update(id, device => screen.SameAs(device.Screen) ? device : device with { Screen = screen });
    }

    /// <summary>Whether a device may send any key (<see cref="PairedDevice.AnyKey"/>). False for an unknown one.</summary>
    public bool MaySendAnyKey(string id)
    {
        lock (_lock) return _byHash.Values.Any(d => d.Id == id && d.AnyKey);
    }

    /// <summary>Allows a device any key, or only the buttons of saved layouts again, from its next press on. False for an unknown device.</summary>
    public bool AllowAnyKey(string id, bool allowed) => Update(id, device => device with { AnyKey = allowed });

    /// <summary>Changes a device and writes the file, if anything changed. False for an unknown device.</summary>
    private bool Update(string id, Func<PairedDevice, PairedDevice> change)
    {
        lock (_lock)
        {
            var device = _byHash.Values.FirstOrDefault(d => d.Id == id);
            if (device is null) return false;
            var changed = change(device);
            if (changed == device) return true;
            _byHash[device.TokenHash] = changed;
            SaveLocked();
        }
        Changed?.Invoke();
        return true;
    }

    public bool Revoke(string id)
    {
        PairedDevice? device;
        lock (_lock)
        {
            device = _byHash.Values.FirstOrDefault(d => d.Id == id);
            if (device is null) return false;
            _byHash.Remove(device.TokenHash);
            SaveLocked();
        }
        _log?.LogInformation("Revoked device {Name} ({Id})", device.Name, device.Id);
        Revoked?.Invoke(device.Id);
        Changed?.Invoke();
        return true;
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_lastSeenDirty) SaveLocked();
        }
    }

    internal static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private PairingCode? CurrentCode()
    {
        if (_code is not null && _time.GetUtcNow() >= _code.ExpiresAt) _code = null;
        return _code;
    }

    private static string CleanName(string? name)
    {
        var text = new string((name ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (text.Length == 0) return "Device";
        return text.Length > MaxNameLength ? text[..MaxNameLength].TrimEnd() : text;
    }

    /// <summary>
    /// Reads the file, until that worked once. Devices paired in the meantime stay. False when it
    /// exists but can't be read now.
    /// </summary>
    private bool TryLoad()
    {
        if (_loaded) return true;
        try
        {
            if (File.Exists(_path))
            {
                var file = JsonSerializer.Deserialize<DevicesFile>(File.ReadAllText(_path), JsonOptions);
                foreach (var device in file?.Devices ?? [])
                {
                    if (device is { Id.Length: > 0, TokenHash.Length: > 0 }) _byHash.TryAdd(device.TokenHash, device);
                }
            }
            return _loaded = true;
        }
        catch (JsonException ex)
        {
            // Not fatal: devices pair again. Keep the broken file's content out of the log.
            _log?.LogWarning("{Path} is broken ({Error}); starting with no paired devices, and keeping it as {Name}",
                _path, ex.Message, FileName + UnreadableSuffix);
            return _loaded = TrySetAside();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _log?.LogDebug("Could not read {Path}: {Error}", _path, ex.Message);
            return false;
        }
    }

    private bool TrySetAside()
    {
        try
        {
            File.Move(_path, _path + UnreadableSuffix, overwrite: true);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private void SaveLocked()
    {
        _lastSave = _time.GetUtcNow();
        _lastSeenDirty = false;
        // Still not readable: keep it, so its devices aren't lost.
        if (!TryLoad() && !TrySetAside())
        {
            _log?.LogWarning("Could not save {Path}: it can't be read or replaced", _path);
            _lastSeenDirty = true; // Tried again later, and when the app closes.
            return;
        }
        _loaded = true;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            var file = new DevicesFile([.. _byHash.Values.OrderBy(d => d.PairedAt)]);
            AtomicFile.WriteAllText(_path, JsonSerializer.Serialize(file, JsonOptions));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _log?.LogWarning("Could not save {Path}: {Error}", _path, ex.Message);
        }
    }

    private sealed record DevicesFile(List<PairedDevice>? Devices);
}
