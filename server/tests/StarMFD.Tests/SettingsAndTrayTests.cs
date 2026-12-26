using StarMFD.App;
using StarMFD.App.Tray;
using StarMFD.Core;
using StarMFD.Core.Settings;
using StarMFD.Core.Setup;
using StarMFD.Core.Store;

namespace StarMFD.Tests;

public class SettingsTests
{
    private static readonly Func<string, string?> NoEnv = _ => null;

    [Fact]
    public void Creates_the_file_with_defaults_and_reads_it_back()
    {
        var dir = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));
        try
        {
            var first = SettingsLoader.Load(dir, NoEnv);
            Assert.Equal(new AppSettings(), first);
            var json = File.ReadAllText(Path.Combine(dir, SettingsLoader.FileName));
            Assert.Contains("\"grpcAddress\": \"auto\"", json);
            Assert.Contains("\"gameDir\": null", json);

            File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "httpPort": 4000, /* comment */ }""");
            Assert.Equal(4000, SettingsLoader.Load(dir, NoEnv).HttpPort);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Moves_the_folder_from_before_the_rename_once()
    {
        var parent = NewDir();
        try
        {
            Directory.CreateDirectory(Path.Combine(parent, "sc-data-tunnel", "layouts"));
            var moved = AppPaths.MoveFolder(parent).ToList();
            Assert.Single(moved);
            Assert.True(Directory.Exists(Path.Combine(parent, AppPaths.AppName, "layouts")));
            Assert.False(Directory.Exists(Path.Combine(parent, "sc-data-tunnel")));

            // Once StarMFD has its own folder, an old one appearing again is left alone.
            Directory.CreateDirectory(Path.Combine(parent, "sc-data-tunnel"));
            Assert.Empty(AppPaths.MoveFolder(parent));
            Assert.True(Directory.Exists(Path.Combine(parent, "sc-data-tunnel")));
        }
        finally
        {
            Directory.Delete(parent, recursive: true);
        }
    }

    private static string NewDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    [Fact]
    public void New_files_are_written_with_the_current_version()
    {
        var dir = NewDir();
        SettingsLoader.Load(dir, NoEnv);
        Assert.Contains($"\"settingsVersion\": {AppSettings.CurrentVersion}", File.ReadAllText(Path.Combine(dir, SettingsLoader.FileName)));
    }

    [Fact]
    public void An_old_file_with_the_old_loopback_default_moves_to_the_lan_once()
    {
        var dir = NewDir();
        var path = Path.Combine(dir, SettingsLoader.FileName);
        File.WriteAllText(path, """{ "grpcAddress": "127.0.0.1:2942", "httpHost": "127.0.0.1", "httpPort": 3000 }""");
        var messages = new List<string>();

        var settings = SettingsLoader.Load(dir, NoEnv, messages.Add);
        Assert.Equal("0.0.0.0", settings.HttpHost);
        Assert.Equal(AppSettings.DefaultHttpPort, settings.HttpPort);
        Assert.Equal("127.0.0.1:2942", settings.GrpcAddress);
        Assert.Single(messages);
        var json = File.ReadAllText(path);
        Assert.Contains("\"httpHost\": \"0.0.0.0\"", json);
        Assert.Contains($"\"httpPort\": {AppSettings.DefaultHttpPort}", json);
        Assert.Contains($"\"settingsVersion\": {AppSettings.CurrentVersion}", json);

        // From now on a loopback host and port 3000 are choices, and stay.
        File.WriteAllText(path, json.Replace("\"0.0.0.0\"", "\"127.0.0.1\"").Replace($"{AppSettings.DefaultHttpPort}", "3000"));
        var again = SettingsLoader.Load(dir, NoEnv, messages.Add);
        Assert.Equal(("127.0.0.1", 3000), (again.HttpHost, again.HttpPort));
        Assert.Single(messages);
    }

    [Fact]
    public void A_version_2_file_keeps_its_host_but_moves_off_port_3000()
    {
        var dir = NewDir();
        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), """{ "settingsVersion": 2, "httpHost": "127.0.0.1", "httpPort": 3000 }""");
        var settings = SettingsLoader.Load(dir, NoEnv);
        Assert.Equal(("127.0.0.1", AppSettings.DefaultHttpPort), (settings.HttpHost, settings.HttpPort));
    }

    [Fact]
    public void An_old_file_with_another_host_is_left_alone()
    {
        var dir = NewDir();
        var path = Path.Combine(dir, SettingsLoader.FileName);
        const string text = """{ "httpHost": "192.168.1.10", /* mine */ }""";
        File.WriteAllText(path, text);
        Assert.Equal("192.168.1.10", SettingsLoader.Load(dir, NoEnv).HttpHost);
        Assert.Equal(text, File.ReadAllText(path));
    }

    [Fact]
    public void Environment_variables_override_the_file()
    {
        var env = new Dictionary<string, string?> { ["STARMFD_GRPC_ADDRESS"] = "127.0.0.1:50051", ["STARMFD_HTTP_PORT"] = "8080", ["STARMFD_HTTP_HOST"] = "" };
        var settings = SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault);
        Assert.Equal("127.0.0.1:50051", settings.GrpcAddress);
        Assert.Equal(8080, settings.HttpPort);
        Assert.Equal("0.0.0.0", settings.HttpHost);
    }

    [Fact]
    public void Null_or_blank_strings_in_the_file_fall_back_to_the_defaults()
    {
        var dir = Path.Combine(Path.GetTempPath(), "starmfd-tests", Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName),
                """{ "webDir": null, "channel": " ", "httpHost": null, "grpcAddress": "", "gameDir": "" }""");
            Assert.Equal(new AppSettings(), SettingsLoader.Load(dir, NoEnv));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Theory]
    [InlineData("httpPort", 0)]
    [InlineData("httpPort", 70000)]
    [InlineData("eventsBuffer", -1)]
    public void Out_of_range_numbers_in_the_file_are_rejected(string name, int value)
    {
        var settings = name switch
        {
            "httpPort" => new AppSettings { HttpPort = value },
            _ => new AppSettings { EventsBuffer = value },
        };
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.Validate(settings, "settings.json"));
        Assert.Contains(name, ex.Message);
    }

    [Fact]
    public void Invalid_numbers_are_rejected()
    {
        var env = new Dictionary<string, string?> { ["STARMFD_EVENTS_BUFFER"] = "-1" };
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault));
        Assert.Contains("STARMFD_EVENTS_BUFFER", ex.Message);
    }

    [Theory]
    [InlineData("false", false)]
    [InlineData("0", false)]
    [InlineData(" TRUE ", true)]
    [InlineData("", true)]
    public void Update_checks_can_be_turned_off_from_the_environment(string value, bool expected)
    {
        var env = new Dictionary<string, string?> { ["STARMFD_CHECK_FOR_UPDATES"] = value };
        Assert.Equal(expected, SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault).CheckForUpdates);
        Assert.Throws<InvalidOperationException>(() =>
            SettingsLoader.ApplyEnvironment(new AppSettings(), new Dictionary<string, string?> { ["STARMFD_CHECK_FOR_UPDATES"] = "maybe" }.GetValueOrDefault));
    }

    [Theory]
    [InlineData("not an address")]
    [InlineData("127.0.0.1")]
    [InlineData("127.0.0.1:99999")]
    [InlineData("::1:2942")]
    [InlineData("http://")]
    [InlineData("ftp://127.0.0.1:21")]
    public void A_bad_game_address_is_named_instead_of_failing_later(string address)
    {
        var ex = Assert.Throws<InvalidOperationException>(() => SettingsLoader.Validate(new AppSettings { GrpcAddress = address }, "settings.json"));
        Assert.Contains("grpcAddress", ex.Message);
    }

    [Theory]
    [InlineData("auto")]
    [InlineData("AUTO")]
    [InlineData("127.0.0.1:2942")]
    [InlineData("gaming-pc:2942")]
    [InlineData("[::1]:2942")]
    [InlineData("http://127.0.0.1:2942")]
    [InlineData("https://gaming-pc")]
    public void Good_game_addresses_are_accepted(string address) =>
        Assert.Equal(address, SettingsLoader.Validate(new AppSettings { GrpcAddress = address }, "settings.json").GrpcAddress);

    [Fact]
    public void Generic_variable_names_are_not_ours()
    {
        var env = new Dictionary<string, string?> { ["HTTP_PORT"] = "8080", ["HTTP_HOST"] = "10.0.0.1", ["EVENTS_BUFFER"] = "-1", ["CHECK_FOR_UPDATES"] = "maybe" };
        Assert.Equal(new AppSettings().HttpPort, SettingsLoader.ApplyEnvironment(new AppSettings(), env.GetValueOrDefault).HttpPort);
    }

    [Fact]
    public void A_version_written_twice_does_not_rerun_the_upgrades()
    {
        var dir = NewDir();
        File.WriteAllText(Path.Combine(dir, SettingsLoader.FileName), $$"""{ "httpHost": "127.0.0.1", "settingsVersion": 1, "settingsVersion": {{AppSettings.CurrentVersion}} }""");
        // An upgrade would open it to the network.
        Assert.Equal("127.0.0.1", SettingsLoader.Load(dir, NoEnv).HttpHost);
    }
}

public class TrayStatusTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 24, 12, 0, 0, TimeSpan.Zero);

    private static TelemetryStatus Status(bool connected, DateTimeOffset? lastFrame = null, string? error = null) => new()
    {
        Connected = connected,
        GrpcAddress = "127.0.0.1:2942",
        LastFrameAt = lastFrame,
        LastError = error,
        ProtoSource = "bundled",
    };

    [Fact]
    public void Maps_status_to_icon_state()
    {
        Assert.Equal(TrayState.Green, TrayStatus.From(Status(true, Now.AddSeconds(-1)), Now));
        Assert.Equal(TrayState.Amber, TrayStatus.From(Status(true, Now.AddSeconds(-6)), Now));
        // A setup problem only matters while not connected.
        Assert.Equal(TrayState.Green, TrayStatus.From(Status(true, Now), Now, "GRPC_CLIENT_SERVER_ENABLED is set"));
    }

    [Fact]
    public void Not_connected_is_amber_while_all_is_set_and_the_game_is_closed()
    {
        var closed = Status(false, Now);
        Assert.Equal(TrayState.Amber, TrayStatus.From(closed, Now));
        Assert.Equal(TrayState.Red, TrayStatus.From(closed, Now, "GRPC_CLIENT_SERVER_ENABLED is set"));

        var running = closed with { Game = new StarMFD.Core.Game.GameStatus { Running = true } };
        Assert.Equal(TrayState.Red, TrayStatus.From(running, Now));
        Assert.Equal(TrayState.Red, TrayStatus.From(running, Now, "GRPC_CLIENT_SERVER_ENABLED is set"));
    }

    [Fact]
    public void Tooltip_includes_the_error_and_fits_the_windows_limit()
    {
        var tooltip = TrayStatus.Tooltip(TrayState.Red, Status(false, error: "Unavailable: " + new string('x', 200)));
        Assert.StartsWith("StarMFD: waiting for the game\n127.0.0.1:2942\nUnavailable", tooltip);
        Assert.True(tooltip.Length <= 127);
    }

    [Fact]
    public void Tooltip_names_the_failing_setup_check_instead_of_the_error()
    {
        var tooltip = TrayStatus.Tooltip(TrayState.Red, Status(false, error: "Unavailable"), "GRPC_CLIENT_SERVER_ENABLED is set");
        Assert.EndsWith("\nSetup: ✗ GRPC_CLIENT_SERVER_ENABLED is set", tooltip);
        Assert.DoesNotContain("Unavailable", tooltip);
    }

    [Fact]
    public void App_state_round_trips_and_tolerates_a_broken_file()
    {
        var dir = TempDir.Create();
        Assert.False(AppState.Load(dir).SetupShown);
        Assert.True(new AppState { SetupShown = true }.TrySave(dir));
        Assert.True(AppState.Load(dir).SetupShown);

        File.WriteAllText(Path.Combine(dir, AppState.FileName), "{ not json");
        Assert.False(AppState.Load(dir).SetupShown);
    }

    [Fact]
    public void Tooltip_shows_the_build_and_warns_about_bundled_protos()
    {
        var status = Status(true, Now) with
        {
            Game = new StarMFD.Core.Game.GameStatus
            {
                Running = true, Channel = "LIVE", Branch = "sc-alpha-4.10.0", Changelist = "13220821",
            },
        };
        var tooltip = TrayStatus.Tooltip(TrayState.Green, status);
        Assert.Equal(
            "StarMFD: receiving telemetry\nLIVE 4.10.0 (13220821) · 127.0.0.1:2942\nUsing bundled protos (may not match this build)",
            tooltip);
    }

    [Fact]
    public void Headline_and_status_line_describe_the_state()
    {
        Assert.Equal("Receiving telemetry", TrayStatus.Headline(TrayState.Green, Status(true, Now)));
        Assert.Equal("Connected, no recent frames", TrayStatus.Headline(TrayState.Amber, Status(true)));
        Assert.Equal("Waiting for the game", TrayStatus.Headline(TrayState.Red, Status(false)));
        Assert.Equal("Waiting for the game", TrayStatus.Headline(TrayState.Amber, Status(false)));
        var running = Status(false) with { Game = new StarMFD.Core.Game.GameStatus { Running = true, Channel = "LIVE", Branch = "sc-alpha-4.10.0", Changelist = "13220821" } };
        Assert.Equal("Game running, not connected", TrayStatus.Headline(TrayState.Red, running));

        Assert.Equal("Game running, not connected · LIVE 4.10.0 (13220821)", TrayStatus.StatusLine(TrayState.Red, running));
        Assert.Equal("Waiting for the game", TrayStatus.StatusLine(TrayState.Red, Status(false)));
    }

    [Fact]
    public void Open_goes_to_setup_only_while_a_check_fails()
    {
        static SetupReport Report(params string[] statuses) =>
            new(statuses.Select((s, i) => new SetupCheck($"c{i}", s, "t", "d", [])).ToArray(), null, true);

        Assert.Equal("/", TrayStatus.OpenTarget(null));
        Assert.Equal("/setup", TrayStatus.OpenTarget(Report(CheckStatus.Ok, CheckStatus.Failed, CheckStatus.Skipped)));
        Assert.Equal("/", TrayStatus.OpenTarget(Report(CheckStatus.Ok, CheckStatus.Waiting, CheckStatus.Skipped)));
    }
}

public class TrayMenuTests
{
    private static readonly TrayMenuActions NoActions = new(
        () => { }, () => { }, () => { }, () => { }, () => { }, () => { }, () => { }, () => { }, () => { }, () => { });

    private static TrayMenuState State(bool? autostart = false, string? updates = null, ReadyUpdate? ready = null, bool canRestart = true) =>
        new("0.1.0", "Waiting for the game", autostart, updates, ready, canRestart);

    private static string[] Texts(IReadOnlyList<TrayMenuItem> items) => items.Select(i => i.IsSeparator ? "-" : i.Text).ToArray();

    [Fact]
    public void Lists_the_items_in_order_with_exit_last()
    {
        var items = TrayMenu.Build(State(), NoActions);
        Assert.Equal(
            ["StarMFD 0.1.0", "Waiting for the game", "-", "Open StarMFD", "Open editor", "Pair a device…", "Settings…",
             "-", "Open log folder", "Start with Windows", "-", "Restart StarMFD", "Exit"],
            Texts(items));
        Assert.False(items[0].Enabled);
        Assert.False(items[1].Enabled);
        Assert.True(items.Single(i => i.Text == "Open StarMFD").IsDefault);
        Assert.Single(items, i => i.IsDefault);
    }

    [Fact]
    public void Optional_items_follow_the_state()
    {
        var dev = Texts(TrayMenu.Build(State(autostart: null, canRestart: false), NoActions));
        Assert.DoesNotContain("Start with Windows", dev);
        Assert.DoesNotContain("Restart StarMFD", dev);
        Assert.DoesNotContain("Check for updates", dev);

        var items = TrayMenu.Build(State(autostart: true, updates: "Check for updates", ready: new("0.2.0", Older: false)), NoActions);
        Assert.True(items.Single(i => i.Text == "Start with Windows").Checked);
        var texts = Texts(items);
        Assert.Contains("Check for updates", texts);
        Assert.Contains("Restart to update to 0.2.0", texts);
        Assert.Equal("Exit", texts[^1]);

        var older = Texts(TrayMenu.Build(State(updates: "Check for updates", ready: new("0.0.9", Older: true)), NoActions));
        Assert.Contains("Restart to go back to 0.0.9", older);
    }

    [Fact]
    public void Items_run_their_action()
    {
        var log = new List<string>();
        var actions = NoActions with { Exit = () => log.Add("exit"), Open = () => log.Add("open"), OpenEditor = () => log.Add("editor"), OpenSettings = () => log.Add("settings") };
        var items = TrayMenu.Build(State(), actions);
        items.Single(i => i.Text == "Open StarMFD").OnClick!();
        items.Single(i => i.Text == "Open editor").OnClick!();
        items.Single(i => i.Text == "Settings…").OnClick!();
        items.Single(i => i.Text == "Exit").OnClick!();
        Assert.Equal(["open", "editor", "settings", "exit"], log);
    }
}

public class Win32TrayTests
{
    [Fact]
    public void Shows_and_removes_the_icon()
    {
        if (!OperatingSystem.IsWindows())
        {
            Assert.Skip("Windows only");
            return;
        }
        var icon = Path.Combine(AppContext.BaseDirectory, "Assets", "tray-red.ico");
        Assert.True(File.Exists(icon), $"{icon} is copied next to the app");

        using var tray = new Win32Tray();
        tray.SetTooltip("StarMFD test");
        Assert.False(tray.IsIconShown); // nothing to show without an icon
        tray.SetIcon(icon);
        Assert.True(tray.IsIconShown);
        tray.SetTooltip("StarMFD test, updated");
        Assert.True(tray.IsIconShown);
        tray.Dispose();
        Assert.False(tray.IsIconShown);
    }
}