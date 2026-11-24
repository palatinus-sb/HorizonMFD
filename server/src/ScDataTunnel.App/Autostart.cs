using System.Runtime.Versioning;
using Microsoft.Win32;

namespace ScDataTunnel.App;

/// <summary>Start with the OS. Windows: HKCU Run key. Linux (XDG autostart) comes later.</summary>
public interface IAutostart
{
    bool IsSupported { get; }

    bool IsEnabled { get; }

    void SetEnabled(bool enabled);

    /// <summary>When enabled but pointing at another exe (moved, updated), point it at this one.</summary>
    void Refresh();
}

public sealed class NoAutostart : IAutostart
{
    public bool IsSupported => false;
    public bool IsEnabled => false;
    public void SetEnabled(bool enabled) { }
    public void Refresh() { }
}

/// <summary>
/// <c>HKCU\Software\Microsoft\Windows\CurrentVersion\Run\sc-data-tunnel</c>, no admin needed.
/// Task Manager's Startup apps toggle lives in <c>…\Explorer\StartupApproved\Run</c>; the registry
/// is the source of truth, so a toggle there is respected.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsRunKeyAutostart(string exePath, string valueName = "sc-data-tunnel", string? baseKey = null) : IAutostart
{
    private const string DefaultBase = @"Software\Microsoft\Windows\CurrentVersion";

    private readonly string _runKey = (baseKey ?? DefaultBase) + @"\Run";
    private readonly string _approvedKey = (baseKey ?? DefaultBase) + @"\Explorer\StartupApproved\Run";

    public bool IsSupported => true;

    public string Command => $"\"{exePath}\"";

    public bool IsEnabled
    {
        get
        {
            using var run = Registry.CurrentUser.OpenSubKey(_runKey);
            if (run?.GetValue(valueName) is not string) return false;
            using var approved = Registry.CurrentUser.OpenSubKey(_approvedKey);
            // First byte: even = enabled (02, 06), odd = disabled in Task Manager (03, 07).
            return approved?.GetValue(valueName) is not byte[] { Length: > 0 } state || (state[0] & 1) == 0;
        }
    }

    public void SetEnabled(bool enabled)
    {
        if (enabled)
        {
            using var run = Registry.CurrentUser.CreateSubKey(_runKey);
            run.SetValue(valueName, Command, RegistryValueKind.String);
        }
        else
        {
            using var run = Registry.CurrentUser.OpenSubKey(_runKey, writable: true);
            run?.DeleteValue(valueName, throwOnMissingValue: false);
        }
        // Clearing the entry makes Windows treat it as enabled again (or forgets it when disabled).
        using var approved = Registry.CurrentUser.OpenSubKey(_approvedKey, writable: true);
        approved?.DeleteValue(valueName, throwOnMissingValue: false);
    }

    public void Refresh()
    {
        using var run = Registry.CurrentUser.OpenSubKey(_runKey, writable: true);
        if (run?.GetValue(valueName) is string current && !string.Equals(current, Command, StringComparison.OrdinalIgnoreCase))
        {
            run.SetValue(valueName, Command, RegistryValueKind.String);
        }
    }
}
