using System.Runtime.Versioning;
using Microsoft.Win32;
using ScDataTunnel.App;

namespace ScDataTunnel.Tests;

[SupportedOSPlatform("windows")]
public sealed class AutostartTests : IDisposable
{
    private readonly string _base = $@"Software\sc-data-tunnel-tests\{Guid.NewGuid():N}";

    private WindowsRunKeyAutostart Create(string exe = @"C:\Apps\sc-data-tunnel.exe") => new(exe, "sc-data-tunnel", _base);

    public void Dispose() => Registry.CurrentUser.DeleteSubKeyTree(_base, throwOnMissingSubKey: false);

    [Fact]
    public void Enable_and_disable()
    {
        var autostart = Create();
        Assert.False(autostart.IsEnabled);

        autostart.SetEnabled(true);
        Assert.True(autostart.IsEnabled);
        using (var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run"))
        {
            Assert.Equal("\"C:\\Apps\\sc-data-tunnel.exe\"", run!.GetValue("sc-data-tunnel"));
        }

        autostart.SetEnabled(false);
        Assert.False(autostart.IsEnabled);
    }

    [Fact]
    public void Respects_task_manager_disabling_and_clears_it_on_enable()
    {
        var autostart = Create();
        autostart.SetEnabled(true);
        using (var approved = Registry.CurrentUser.CreateSubKey(_base + @"\Explorer\StartupApproved\Run"))
        {
            approved.SetValue("sc-data-tunnel", new byte[] { 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, RegistryValueKind.Binary);
        }
        Assert.False(autostart.IsEnabled);

        autostart.SetEnabled(true);
        Assert.True(autostart.IsEnabled);
    }

    [Fact]
    public void Refresh_points_an_enabled_entry_at_the_current_exe()
    {
        Create(@"C:\Old\sc-data-tunnel.exe").SetEnabled(true);
        var current = Create();
        current.Refresh();
        using var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
        Assert.Equal(current.Command, run!.GetValue("sc-data-tunnel"));

        // Refresh never enables a disabled entry.
        current.SetEnabled(false);
        current.Refresh();
        Assert.False(current.IsEnabled);
    }
}
