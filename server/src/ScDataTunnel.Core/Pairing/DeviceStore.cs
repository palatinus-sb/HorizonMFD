using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Core.Pairing;

/// <summary>A device paired over the LAN. Only the SHA-256 hash of its token is kept.</summary>
public sealed record PairedDevice(string Id, string Name, string TokenHash, DateTimeOffset PairedAt, DateTimeOffset LastSeen);

/// <summary>The one-time code shown on the PC while a device is being paired.</summary>
public sealed record PairingCode(string Code, DateTimeOffset ExpiresAt);

/// <summary>The outcome of <see cref="DeviceStore.Claim"/>: a device and its token, or an error.</summary>
public sealed record PairingResult(PairedDevice? Device, string? Token, string? Error)
{
    public bool Ok => Device is not null;
}

/// <summary>
/// Paired devices (docs/PLAN.md 2.2), in <c>devices.json</c> in the app data folder. A device pairs by
/// entering the one-time code the PC shows, and gets a long-lived random token in return. The file
/// only holds token hashes, so reading it does not let anyone in.
/// </summary>
public sealed class DeviceStore : IDisposable
{
    public const string FileName = "devices.json";
    public const int CodeDigits = 6;
    public const int MaxAttempts = 5;
    public const int MaxNameLength = 40;
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);

    /// <summary>How often a changed "last seen" time is written, so a busy device doesn't rewrite the file on every request.</summary>
    private static readonly TimeSpan LastSeenSaveInterval = TimeSpan.FromMinutes(5);

    /// <summary>"Last seen" only needs minute precision.</summary>
    private static readonly TimeSpan LastSeenResolution = TimeSpan.FromMinutes(1);

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly string _path;
    private readonly TimeProvider _time;
    private readonly ILogger<DeviceStore>? _log;
    private readonly Lock _lock = new();
    private readonly Dictionary<string, PairedDevice> _byHash = new(StringComparer.Ordinal);
    private PairingCode? _code;
    private int _failedAttempts;
    private bool _lastSeenDirty;
    private DateTimeOffset _lastSave;

    public DeviceStore(string appDataDir, TimeProvider? time = null, ILogger<DeviceStore>? log = null)
    {
        _path = Path.Combine(appDataDir, FileName);
        _time = time ?? TimeProvider.System;
        _log = log;
        _lastSave = _time.GetUtcNow();
        foreach (var device in Load()) _byHash[device.TokenHash] = device;
    }

    /// <summary>Raised after a device pairs or is revoked.</summary>
    public event Action? Changed;

    public IReadOnlyList<PairedDevice> List()
    {
        lock (_lock) return [.. _byHash.Values.OrderBy(d => d.PairedAt)];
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
            return _code;
        }
    }

    /// <summary>
    /// Pairs a device with the active code. A code works once, and <see cref="MaxAttempts"/> wrong
    /// guesses throw it away, so it can't be brute-forced.
    /// </summary>
    public PairingResult Claim(string? code, string? name)
    {
        PairedDevice device;
        string token;
        lock (_lock)
        {
            var active = CurrentCode();
            if (active is null) return new(null, null, "No pairing code is active. Start pairing on the PC first.");

            var entered = new string((code ?? "").Where(char.IsAsciiDigit).ToArray());
            if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(entered), Encoding.ASCII.GetBytes(active.Code)))
            {
                if (++_failedAttempts >= MaxAttempts)
                {
                    _code = null;
                    return new(null, null, "Too many wrong codes. Start pairing again on the PC.");
                }
                return new(null, null, "Wrong code");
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

    private List<PairedDevice> Load()
    {
        try
        {
            if (!File.Exists(_path)) return [];
            var file = JsonSerializer.Deserialize<DevicesFile>(File.ReadAllText(_path), JsonOptions);
            return file?.Devices?.Where(d => d is { Id.Length: > 0, TokenHash.Length: > 0 }).ToList() ?? [];
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            // Not fatal: devices pair again. Keep the broken file's content out of the log.
            _log?.LogWarning("Could not read {Path} ({Error}); starting with no paired devices", _path, ex.Message);
            return [];
        }
    }

    private void SaveLocked()
    {
        _lastSave = _time.GetUtcNow();
        _lastSeenDirty = false;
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
