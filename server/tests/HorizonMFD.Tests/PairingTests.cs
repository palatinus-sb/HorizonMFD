using System.Net;
using HorizonMFD.Core.Pairing;
using HorizonMFD.Core.Settings;

namespace HorizonMFD.Tests;

public class LanAddressesTests
{
    private static NetworkAddress Addr(string ip, bool gateway = false) => new(IPAddress.Parse(ip), gateway);

    private static readonly NetworkAddress[] Adapters =
    [
        Addr("172.20.16.1"),                // WSL / Hyper-V switch, no gateway
        Addr("192.168.1.10", gateway: true), // Wi-Fi
        Addr("169.254.10.20"),              // link-local
        Addr("fe80::1"),                    // IPv6
        Addr("127.0.0.1"),
        Addr("192.168.1.10", gateway: true),
    ];

    [Fact]
    public void Any_address_lists_ipv4_adapters_with_a_gateway_first()
    {
        Assert.Equal(["192.168.1.10", "172.20.16.1"], LanAddresses.Hosts("0.0.0.0", Adapters));
        Assert.Equal(["192.168.1.10", "172.20.16.1"], LanAddresses.Hosts("[::]", Adapters));
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("localhost")]
    [InlineData("::1")]
    [InlineData("[::1]")]
    public void Loopback_means_lan_is_off(string host)
    {
        Assert.Empty(LanAddresses.Hosts(host, Adapters));
        var lan = new LanAddresses(new AppSettings { HttpHost = host }, () => Adapters);
        Assert.False(lan.Enabled);
        Assert.Empty(lan.Urls());
    }

    [Fact]
    public void A_specific_address_is_the_only_one()
    {
        var lan = new LanAddresses(new AppSettings { HttpHost = "192.168.1.10", HttpPort = 3001 }, () => Adapters);
        Assert.True(lan.Enabled);
        Assert.Equal(["http://192.168.1.10:3001"], lan.Urls());
    }
}

/// <summary>A clock the test moves by hand.</summary>
internal sealed class ManualTime(DateTimeOffset start) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = start;

    public override DateTimeOffset GetUtcNow() => Now;

    public void Advance(TimeSpan by) => Now += by;
}

public class DeviceStoreTests
{
    private readonly string _dir = TempDir.Create();
    private readonly ManualTime _time = new(new DateTimeOffset(2026, 11, 25, 12, 0, 0, TimeSpan.Zero));

    private DeviceStore NewStore() => new(_dir, _time);

    [Fact]
    public void The_right_code_pairs_a_device_and_its_token_authenticates()
    {
        var store = NewStore();
        var code = store.StartPairing();
        Assert.Matches("^[0-9]{6}$", code.Code);
        Assert.Equal(_time.Now + DeviceStore.CodeLifetime, code.ExpiresAt);

        var result = store.Claim(code.Code, "  Pilot's phone  ");
        Assert.True(result.Ok);
        Assert.Equal("Pilot's phone", result.Device!.Name);
        Assert.Equal(result.Device, store.Authenticate(result.Token));
        Assert.Null(store.Authenticate("not-a-token"));
        Assert.Null(store.Authenticate(null));
    }

    [Fact]
    public void Spaces_and_dashes_in_the_code_are_ignored()
    {
        var store = NewStore();
        var code = store.StartPairing().Code;
        Assert.True(store.Claim($"{code[..3]} - {code[3..]}", null).Ok);
    }

    [Fact]
    public void A_code_works_once()
    {
        var store = NewStore();
        var code = store.StartPairing().Code;
        Assert.True(store.Claim(code, "A").Ok);
        Assert.False(store.Claim(code, "B").Ok);
        Assert.Null(store.ActiveCode);
        Assert.Single(store.List());
    }

    [Fact]
    public void An_address_that_guesses_wrong_is_refused_while_others_can_pair()
    {
        var store = NewStore();
        var code = store.StartPairing().Code;
        var wrong = WrongFor(code);
        for (var i = 1; i < DeviceStore.MaxAttemptsPerAddress; i++)
        {
            Assert.Equal("Wrong code", store.Claim(wrong, null, Address(1)).Error);
        }
        Assert.StartsWith("Too many wrong codes from this device", store.Claim(wrong, null, Address(1)).Error);
        // Even the right code, and also as an IPv4-mapped address.
        Assert.False(store.Claim(code, null, Address(1)).Ok);
        Assert.False(store.Claim(code, null, Address(1).MapToIPv6()).Ok);
        // Nor does it use up the tries of the others.
        for (var i = 0; i < DeviceStore.MaxAttempts; i++) store.Claim(wrong, null, Address(1));

        Assert.True(store.Claim(code, null, Address(2)).Ok);
    }

    [Fact]
    public void A_refused_address_may_try_the_next_code()
    {
        var store = NewStore();
        var wrong = WrongFor(store.StartPairing().Code);
        for (var i = 0; i < DeviceStore.MaxAttemptsPerAddress; i++) store.Claim(wrong, null, Address(1));
        Assert.True(store.Claim(store.StartPairing().Code, null, Address(1)).Ok);
    }

    [Fact]
    public void Wrong_codes_from_many_addresses_throw_the_code_away()
    {
        var store = NewStore();
        var code = store.StartPairing().Code;
        var wrong = WrongFor(code);
        for (var i = 1; i < DeviceStore.MaxAttempts; i++)
        {
            Assert.Equal("Wrong code", store.Claim(wrong, null, Address(i)).Error);
        }
        Assert.StartsWith("Too many", store.Claim(wrong, null, Address(100)).Error);
        Assert.Null(store.ActiveCode);
        Assert.False(store.Claim(code, null, Address(200)).Ok);
        Assert.Empty(store.List());
    }

    private static IPAddress Address(int last) => new([192, 168, 1, (byte)last]);

    private static string WrongFor(string code) => code == "000000" ? "111111" : "000000";

    [Fact]
    public void An_expired_code_is_rejected()
    {
        var store = NewStore();
        var code = store.StartPairing().Code;
        _time.Advance(DeviceStore.CodeLifetime);
        Assert.Null(store.ActiveCode);
        Assert.StartsWith("No pairing code", store.Claim(code, null).Error);
    }

    [Fact]
    public void A_new_code_replaces_the_old_one()
    {
        var store = NewStore();
        var first = store.StartPairing().Code;
        var second = store.StartPairing().Code;
        if (first != second) Assert.False(store.Claim(first, null).Ok);
        Assert.True(store.Claim(second, null).Ok);
    }

    [Fact]
    public void Only_the_token_hash_is_saved_and_a_reload_still_authenticates()
    {
        var store = NewStore();
        var result = store.Claim(store.StartPairing().Code, "Tablet");

        var file = File.ReadAllText(Path.Combine(_dir, DeviceStore.FileName));
        Assert.DoesNotContain(result.Token!, file, StringComparison.Ordinal);
        Assert.Contains(DeviceStore.Hash(result.Token!), file, StringComparison.Ordinal);

        var reloaded = NewStore();
        Assert.Equal("Tablet", reloaded.Authenticate(result.Token)?.Name);
    }

    [Fact]
    public void Revoked_devices_no_longer_authenticate_after_a_reload_either()
    {
        var store = NewStore();
        var result = store.Claim(store.StartPairing().Code, "Phone");
        Assert.True(store.Revoke(result.Device!.Id));
        Assert.False(store.Revoke(result.Device.Id));
        Assert.Null(store.Authenticate(result.Token));
        Assert.Null(NewStore().Authenticate(result.Token));
    }

    [Fact]
    public void Last_seen_is_saved_on_dispose()
    {
        var store = NewStore();
        var result = store.Claim(store.StartPairing().Code, "Phone");
        _time.Advance(TimeSpan.FromMinutes(2));
        store.Authenticate(result.Token);
        store.Dispose();
        Assert.Equal(_time.Now, NewStore().List().Single().LastSeen);
    }

    [Fact]
    public void A_broken_file_reads_as_no_devices()
    {
        File.WriteAllText(Path.Combine(_dir, DeviceStore.FileName), "{ not json");
        Assert.Empty(NewStore().List());
    }

    [Fact]
    public void Names_are_trimmed_and_shortened()
    {
        var store = NewStore();
        Assert.Equal("Device", store.Claim(store.StartPairing().Code, " \t ").Device!.Name);
        var longName = new string('x', 100);
        Assert.Equal(DeviceStore.MaxNameLength, store.Claim(store.StartPairing().Code, longName).Device!.Name.Length);
    }

    [Theory]
    [InlineData("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", "iPhone")]
    [InlineData("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "iPad")]
    [InlineData("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", "Android phone")]
    [InlineData("Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", "Android tablet")]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Windows PC")]
    [InlineData("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", "Mac")]
    [InlineData("Mozilla/5.0 (X11; Linux x86_64)", "Linux PC")]
    [InlineData("curl/8.5.0", "Device")]
    [InlineData(null, "Device")]
    public void Device_names_come_from_the_user_agent(string? userAgent, string expected) =>
        Assert.Equal(expected, DeviceNames.FromUserAgent(userAgent));

    [Fact]
    public async Task A_file_in_use_at_startup_does_not_cost_the_pairings()
    {
        var token = NewStore() is var first ? first.Claim(first.StartPairing().Code, "Phone").Token : null;
        var path = Path.Combine(_dir, DeviceStore.FileName);

        // Briefly, as while a virus scanner reads it.
        var held = FileFaults.Lock(path);
        var release = Task.Run(async () => { await Task.Delay(150); held.Dispose(); }, TestContext.Current.CancellationToken);
        Assert.NotNull(NewStore().Authenticate(token));
        await release;

        // Longer than the retries: read later, and a device paired meanwhile is kept as well.
        DeviceStore late;
        using (FileFaults.Lock(path)) late = NewStore();
        var second = late.Claim(late.StartPairing().Code, "Tablet").Token;
        Assert.NotNull(late.Authenticate(token));
        var reloaded = NewStore();
        Assert.NotNull(reloaded.Authenticate(token));
        Assert.NotNull(reloaded.Authenticate(second));
    }

    [Fact]
    public void A_broken_file_is_kept_next_to_the_new_one()
    {
        var path = Path.Combine(_dir, DeviceStore.FileName);
        File.WriteAllText(path, "{ broken");
        var store = NewStore();
        Assert.Empty(store.List());
        store.Claim(store.StartPairing().Code, "Phone");
        Assert.Equal("{ broken", File.ReadAllText(path + ".unreadable"));
        Assert.Single(NewStore().List());
    }
}

public class DeviceScreenTests
{
    private readonly string _dir = TempDir.Create();
    private readonly ManualTime _time = new(new DateTimeOffset(2026, 11, 25, 12, 0, 0, TimeSpan.Zero));

    [Fact]
    public void Keeps_one_screen_whatever_the_orientation_and_skips_unchanged_writes()
    {
        var store = new DeviceStore(_dir, _time);
        var device = store.Claim(store.StartPairing().Code, "Tablet").Device!;
        var path = Path.Combine(_dir, DeviceStore.FileName);

        Assert.True(store.RecordScreen(device.Id, new ScreenReport(820, 1180, 2)));
        var written = File.GetLastWriteTimeUtc(path);
        var content = File.ReadAllText(path);

        // Rotated, later: the same screen, so the file is left alone.
        _time.Advance(TimeSpan.FromMinutes(1));
        Assert.True(store.RecordScreen(device.Id, new ScreenReport(1180, 820, 2)));
        Assert.Equal(content, File.ReadAllText(path));
        Assert.Equal(written, File.GetLastWriteTimeUtc(path));

        var reloaded = Assert.Single(new DeviceStore(_dir, _time).List()).Screen!;
        Assert.Equal((820, 1180, 2.0), (reloaded.Width, reloaded.Height, reloaded.PixelRatio));
        Assert.False(store.RecordScreen("unknown", new ScreenReport(800, 600, 1)));
    }

    [Fact]
    public void Stores_the_short_side_first()
    {
        var store = new DeviceStore(_dir, _time);
        var device = store.Claim(store.StartPairing().Code, "Phone").Device!;
        store.RecordScreen(device.Id, new ScreenReport(844, 390, 3.0004));
        var screen = Assert.Single(store.List()).Screen!;
        Assert.Equal((390, 844, 3.0, _time.Now), (screen.Width, screen.Height, screen.PixelRatio, screen.ReportedAt));
    }

    [Theory]
    [InlineData(99, 800, 2.0)]
    [InlineData(400, 10_001, 2.0)]
    [InlineData(400, 800, 0.4)]
    [InlineData(400, 800, double.NaN)]
    public void Rejects_out_of_range_reports(int width, int height, double ratio) =>
        Assert.NotNull(ScreenReport.Invalid(new ScreenReport(width, height, ratio)));

    [Fact]
    public void Loads_files_without_a_screen_or_with_the_old_screens()
    {
        File.WriteAllText(Path.Combine(_dir, DeviceStore.FileName), """
            { "devices": [
              { "id": "a1", "name": "Old phone", "tokenHash": "abc", "pairedAt": "2026-11-01T10:00:00.000Z", "lastSeen": "2026-11-01T10:00:00.000Z" },
              { "id": "a2", "name": "Tablet", "tokenHash": "def", "pairedAt": "2026-11-01T10:00:00.000Z", "lastSeen": "2026-11-01T10:00:00.000Z",
                "screens": { "portrait": { "viewportWidth": 820 }, "landscape": null } }
            ] }
            """);
        var devices = new DeviceStore(_dir, _time).List();
        Assert.Equal(["Old phone", "Tablet"], devices.Select(d => d.Name).Order());
        Assert.All(devices, d => Assert.Null(d.Screen));
        Assert.All(devices, d => Assert.False(d.AnyKey));
    }
}

public sealed class DevicesListScreenTests : IAsyncLifetime
{
    private TestApp _t = null!;
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public ValueTask DisposeAsync() => _t.DisposeAsync();

    private async Task<System.Text.Json.JsonElement> DevicesList() =>
        System.Text.Json.JsonDocument.Parse(await _t.Http.GetStringAsync("/devices/list", Ct)).RootElement.GetProperty("devices");

    [Fact]
    public async Task Lists_the_reported_screen()
    {
        _t.PairDevice();
        _t.Devices.RecordScreen(Assert.Single(_t.Devices.List()).Id, new ScreenReport(390, 844, 3));

        var screen = (await DevicesList())[0].GetProperty("screen");
        Assert.Equal(390, screen.GetProperty("width").GetInt32());
        Assert.Equal(844, screen.GetProperty("height").GetInt32());
        Assert.Equal(3, screen.GetProperty("pixelRatio").GetDouble());
    }

    private async Task<HttpResponseMessage> Claim(object body)
    {
        _t.Remote = TestApp.LanClient;
        return await _t.Http.PostAsync("/pair/claim", System.Net.Http.Json.JsonContent.Create(body), Ct);
    }

    [Fact]
    public async Task Pairing_records_the_screen_it_brings()
    {
        var code = _t.Devices.StartPairing().Code;
        var res = await Claim(new { code, name = "Phone", screen = new { screenWidth = 844, screenHeight = 390, pixelRatio = 3 } });
        Assert.Equal(System.Net.HttpStatusCode.OK, res.StatusCode);
        var screen = Assert.Single(_t.Devices.List()).Screen!;
        Assert.Equal((390, 844), (screen.Width, screen.Height));
    }

    [Fact]
    public async Task A_bad_screen_does_not_stop_pairing()
    {
        var code = _t.Devices.StartPairing().Code;
        var res = await Claim(new { code, name = "Phone", screen = new { screenWidth = 5, screenHeight = 390, pixelRatio = 3 } });
        Assert.Equal(System.Net.HttpStatusCode.OK, res.StatusCode);
        Assert.Null(Assert.Single(_t.Devices.List()).Screen);
    }
}
