using System.Runtime.Versioning;
using Microsoft.Win32;

namespace HorizonMFD.App;

/// <summary>Start with the OS. Windows: HKCU Run key. Linux (XDG autostart) comes later.</summary>
public interface IAutostart
{
    bool IsSupported { get; }

    bool IsEnabled { get; }

    /// <summary>The flag the OS starts the app with, so it knows it started with the OS (no "started" notification).</summary>
    const string StartedWithWindowsFlag = "--autostart";

    void SetEnabled(bool enabled);

    /// <summary>
    /// When enabled but pointing at an exe that no longer exists (the app was moved), point it at
    /// this one; when pointing at this one, bring its command up to date (the autostart flag). A
    /// different exe that still exists (e.g. an installed copy while a dev build runs) is left alone.
    /// </summary>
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
/// <c>HKCU\Software\Microsoft\Windows\CurrentVersion\Run\HorizonMFD</c>, no admin needed.
/// Task Manager's Startup apps toggle lives in <c>…\Explorer\StartupApproved\Run</c>; the registry
/// is the source of truth, so a toggle there is respected.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsRunKeyAutostart(string exePath, string valueName = "HorizonMFD", string? baseKey = null) : IAutostart
{
    private const string DefaultBase = @"Software\Microsoft\Windows\CurrentVersion";

    private readonly string _runKey = (baseKey ?? DefaultBase) + @"\Run";
    private readonly string _approvedKey = (baseKey ?? DefaultBase) + @"\Explorer\StartupApproved\Run";

    public bool IsSupported => true;

    public string Command => $"\"{exePath}\" {IAutostart.StartedWithWindowsFlag}";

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

    /// <summary>
    /// An enabled entry is pointed at this exe when its own is gone (moved or reinstalled), and gets
    /// this exe's current command when it is this exe (e.g. from before the autostart flag).
    /// </summary>
    public void Refresh()
    {
        using var run = Registry.CurrentUser.OpenSubKey(_runKey, writable: true);
        if (run?.GetValue(valueName) is string current
            && !string.Equals(current, Command, StringComparison.OrdinalIgnoreCase)
            && (!File.Exists(ExeOf(current)) || string.Equals(ExeOf(current), exePath, StringComparison.OrdinalIgnoreCase)))
        {
            run.SetValue(valueName, Command, RegistryValueKind.String);
        }
    }

    /// <summary>The exe of a Run command: <c>"C:\a b\x.exe" --flag</c> → <c>C:\a b\x.exe</c>.</summary>
    internal static string ExeOf(string command)
    {
        var text = command.Trim();
        if (text.StartsWith('"'))
        {
            var end = text.IndexOf('"', 1);
            return end < 0 ? text[1..] : text[1..end];
        }
        var space = text.IndexOf(' ');
        return space < 0 ? text : text[..space];
    }
}
