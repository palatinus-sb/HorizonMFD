using System.Runtime.Versioning;
using Microsoft.Win32;
using HorizonMFD.App;

namespace HorizonMFD.Tests;

[SupportedOSPlatform("windows")]
public sealed class AutostartTests : IDisposable
{
    private readonly string _base = $@"Software\horizonmfd-tests\{Guid.NewGuid():N}";

    private WindowsRunKeyAutostart Create(string exe = @"C:\Apps\HorizonMFD.exe") => new(exe, "HorizonMFD", _base);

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
            Assert.Equal("\"C:\\Apps\\HorizonMFD.exe\" --autostart", run!.GetValue("HorizonMFD"));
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
            approved.SetValue("HorizonMFD", new byte[] { 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, RegistryValueKind.Binary);
        }
        Assert.False(autostart.IsEnabled);

        autostart.SetEnabled(true);
        Assert.True(autostart.IsEnabled);
    }

    [Fact]
    public void Refresh_points_an_enabled_entry_at_the_current_exe()
    {
        Create(@"C:\Old\HorizonMFD.exe").SetEnabled(true);
        var current = Create();
        current.Refresh();
        using var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
        Assert.Equal(current.Command, run!.GetValue("HorizonMFD"));

        // Refresh never enables a disabled entry.
        current.SetEnabled(false);
        current.Refresh();
        Assert.False(current.IsEnabled);
    }


    [Fact]
    public void Refresh_adds_the_autostart_flag_to_an_entry_for_this_exe()
    {
        var installed = Path.Combine(Path.GetTempPath(), "horizonmfd-tests", Guid.NewGuid().ToString("N"), "HorizonMFD.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(installed)!);
        File.WriteAllBytes(installed, []);
        try
        {
            using (var run = Registry.CurrentUser.CreateSubKey(_base + @"\Run"))
            {
                // As written before the flag.
                run.SetValue("HorizonMFD", $"\"{installed}\"", RegistryValueKind.String);
            }
            var autostart = Create(installed);
            autostart.Refresh();
            using var after = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
            Assert.Equal($"\"{installed}\" --autostart", after!.GetValue("HorizonMFD"));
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
        var installed = Path.Combine(Path.GetTempPath(), "horizonmfd-tests", Guid.NewGuid().ToString("N"), "star mfd.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(installed)!);
        File.WriteAllBytes(installed, []);
        try
        {
            Create(installed).SetEnabled(true);
            Create(@"C:\dev\bin\Debug\HorizonMFD.exe").Refresh();
            using var run = Registry.CurrentUser.OpenSubKey(_base + @"\Run");
            Assert.Equal($"\"{installed}\" --autostart", run!.GetValue("HorizonMFD"));
        }
        finally
        {
            File.Delete(installed);
        }
    }
}
