using System.Runtime.Versioning;
using Microsoft.Win32;
using ScDataTunnel.App;

namespace ScDataTunnel.Tests;

[SupportedOSPlatform("windows")]
public sealed class AutostartTests : IDisposable
{
    private readonly string _base = $@"Software\starmfd-tests\{Guid.NewGuid():N}";

    private WindowsRunKeyAutostart Create(string exe = @"C:\Apps\StarMFD.exe") => new(exe, "StarMFD", _base);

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
            Assert.Equal("\"C:\\Apps\\StarMFD.exe\" --autostart", run!.GetValue("StarMFD"));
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
            approved.SetValue("StarMFD", new byte[] { 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, RegistryValueKind.Binary);
        }
        Assert.False(autostart.IsEnabled);

        autostart.SetEnabled(true);
        Assert.True(autostart.IsEnabled);
    }

    [Fact]
    public void Refresh_points_an_enabled_entry_at_the_current_exe()
    {
        Create(@"C:\Old\StarMFD.exe").SetEnabled(true);
        var current = Create();
        current.Refresh();
        using var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
        Assert.Equal(current.Command, run!.GetValue("StarMFD"));

        // Refresh never enables a disabled entry.
        current.SetEnabled(false);
        current.Refresh();
        Assert.False(current.IsEnabled);
    }


    [Fact]
    public void Refresh_adds_the_autostart_flag_to_an_entry_for_this_exe()
    {
        var installed = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"), "StarMFD.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(installed)!);
        File.WriteAllBytes(installed, []);
        try
        {
            using (var run = Registry.CurrentUser.CreateSubKey(_base + @"\Run"))
            {
                // As written before the flag.
                run.SetValue("StarMFD", $"\"{installed}\"", RegistryValueKind.String);
            }
            var autostart = Create(installed);
            autostart.Refresh();
            using var after = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
            Assert.Equal($"\"{installed}\" --autostart", after!.GetValue("StarMFD"));
            Assert.Equal(installed, WindowsRunKeyAutostart.ExeOf(autostart.Command));
        }
        finally
        {
            File.Delete(installed);
        }
    }
    [Fact]
    public void Refresh_leaves_an_entry_for_another_exe_that_still_exists()
    {
        var installed = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"), "star mfd.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(installed)!);
        File.WriteAllBytes(installed, []);
        try
        {
            Create(installed).SetEnabled(true);
            Create(@"C:\dev\bin\Debug\StarMFD.exe").Refresh();
            using var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
            Assert.Equal($"\"{installed}\" --autostart", run!.GetValue("StarMFD"));
        }
        finally
        {
            File.Delete(installed);
        }
    }
}
