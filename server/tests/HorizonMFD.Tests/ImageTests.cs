using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using HorizonMFD.Core.Http;
using HorizonMFD.Core.Layouts;

namespace HorizonMFD.Tests;

internal static class SampleImages
{
    public static readonly byte[] Png = [0x89, (byte)'P', (byte)'N', (byte)'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 1, 2, 3];
    public static readonly byte[] OtherPng = [0x89, (byte)'P', (byte)'N', (byte)'G', 0x0D, 0x0A, 0x1A, 0x0A, 9, 9, 9];
    public static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16];
    public static readonly byte[] Gif = "GIF89a\u0001\u0000"u8.ToArray();
    public static readonly byte[] Webp = "RIFF\u0010\u0000\u0000\u0000WEBPVP8 "u8.ToArray();
    public static readonly byte[] Svg = "<?xml version=\"1.0\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1 1\"/>"u8.ToArray();
}

public sealed class ImageStoreTests
{
    private readonly ImageStore _store = new(TempDir.Create());

    [Fact]
    public void Detects_the_type_from_the_bytes()
    {
        Assert.Equal("png", ImageStore.DetectType(SampleImages.Png));
        Assert.Equal("jpg", ImageStore.DetectType(SampleImages.Jpeg));
        Assert.Equal("gif", ImageStore.DetectType(SampleImages.Gif));
        Assert.Equal("webp", ImageStore.DetectType(SampleImages.Webp));
        Assert.Equal("svg", ImageStore.DetectType(SampleImages.Svg));
        Assert.Null(ImageStore.DetectType("<html><body>hi</body></html>"u8));
        Assert.Null(ImageStore.DetectType("just text"u8));
        Assert.Null(ImageStore.DetectType([]));
    }

    [Theory]
    [InlineData("Landing Gear.PNG", "landing-gear")]
    [InlineData("../../evil.png", "evil")]
    [InlineData("C:\\icons\\Quantum_Drive (2).svg", "quantum-drive-2")]
    [InlineData("ÄÖÜ.png", "image")]
    [InlineData(null, "image")]
    [InlineData("CON.png", "con-image")]
    [InlineData("com1.png", "com1-image")]
    [InlineData("com10.png", "com10")]
    [InlineData("console.png", "console")]
    public void Makes_safe_names(string? fileName, string stem) => Assert.Equal(stem, ImageStore.StemOf(fileName));

    [Theory]
    [InlineData("gear.png", true)]
    [InlineData("../gear.png", false)]
    [InlineData("gear.png\n", false)]
    public void Accepts_only_its_own_names(string name, bool valid) => Assert.Equal(valid, ImageStore.IsValidName(name));

    [Fact]
    public void Names_by_the_detected_type_and_numbers_clashes()
    {
        var first = _store.Add("gear.jpg", SampleImages.Png).Saved!;
        Assert.Equal("gear.png", first.Name);
        Assert.Equal("/images/gear.png", first.Url);

        // The same bytes again: the same image.
        Assert.Equal("gear.png", _store.Add("gear.png", SampleImages.Png).Saved!.Name);
        // Other bytes under a taken name: a new one.
        Assert.Equal("gear-2.png", _store.Add("gear.png", SampleImages.OtherPng).Saved!.Name);

        Assert.Equal(["gear-2.png", "gear.png"], _store.List().Select(i => i.Name));
        var image = _store.Get("gear.png")!;
        Assert.Equal("image/png", image.ContentType);
        Assert.Equal(SampleImages.Png, image.Bytes);
    }

    [Fact]
    public void Refuses_what_is_not_an_image_or_too_large()
    {
        Assert.NotNull(_store.Add("page.png", "<html></html>"u8.ToArray()).Error);
        var large = new byte[ImageStore.MaxBytes + 1];
        SampleImages.Png.CopyTo(large, 0);
        Assert.True(_store.Add("big.png", large).TooLarge);
        Assert.Empty(_store.List());
    }

    [Fact]
    public void Deletes_and_ignores_bad_names()
    {
        _store.Add("a.png", SampleImages.Png);
        Assert.False(_store.Delete("../a.png"));
        Assert.Null(_store.Get("..\\a.png"));
        Assert.True(_store.Delete("a.png"));
        Assert.False(_store.Delete("a.png"));
        Assert.Null(_store.Get("a.png"));
    }
}

public sealed class ImageEndpointTests : IAsyncLifetime
{
    private TestApp _t = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync() => _t = await TestApp.StartAsync(Ct);

    public ValueTask DisposeAsync() => _t.DisposeAsync();

    private Task<HttpResponseMessage> Upload(string name, byte[] bytes, bool guard = true, string? token = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"/images?name={Uri.EscapeDataString(name)}")
        {
            Content = new ByteArrayContent(bytes),
        };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        if (guard) request.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return _t.Http.SendAsync(request, Ct);
    }

    [Fact]
    public async Task Uploads_lists_serves_and_deletes()
    {
        var upload = await Upload("Gear.png", SampleImages.Png);
        Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        var saved = await upload.Content.ReadFromJsonAsync<JsonElement>(Ct);
        Assert.Equal("gear.png", saved.GetProperty("name").GetString());

        var list = await _t.Http.GetFromJsonAsync<JsonElement>("/images", Ct);
        Assert.Equal("/images/gear.png", list.GetProperty("images")[0].GetProperty("url").GetString());

        var get = await _t.Http.GetAsync("/images/gear.png", Ct);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        Assert.Equal("image/png", get.Content.Headers.ContentType!.MediaType);
        Assert.Equal("nosniff", get.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal(SampleImages.Png, await get.Content.ReadAsByteArrayAsync(Ct));

        var again = new HttpRequestMessage(HttpMethod.Get, "/images/gear.png");
        again.Headers.TryAddWithoutValidation("If-None-Match", get.Headers.ETag!.Tag);
        Assert.Equal(HttpStatusCode.NotModified, (await _t.Http.SendAsync(again, Ct)).StatusCode);

        var delete = new HttpRequestMessage(HttpMethod.Delete, "/images/gear.png");
        delete.Headers.Add(LocalWriteGuard.HeaderName, LocalWriteGuard.HeaderValue);
        Assert.Equal(HttpStatusCode.NoContent, (await _t.Http.SendAsync(delete, Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _t.Http.GetAsync("/images/gear.png", Ct)).StatusCode);
    }

    [Fact]
    public async Task Serves_svgs_inert()
    {
        await Upload("icon.svg", SampleImages.Svg);
        var get = await _t.Http.GetAsync("/images/icon.svg", Ct);
        Assert.Equal("image/svg+xml", get.Content.Headers.ContentType!.MediaType);
        Assert.Contains("sandbox", get.Headers.GetValues("Content-Security-Policy").Single());
    }

    [Fact]
    public async Task Refuses_non_images()
    {
        var response = await Upload("x.png", Encoding.UTF8.GetBytes("<script>alert(1)</script>"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(_t.Images.List());
    }

    [Fact]
    public async Task Writes_need_the_guard_and_this_pc()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await Upload("a.png", SampleImages.Png, guard: false)).StatusCode);

        var token = _t.PairDevice();
        _t.Remote = TestApp.LanClient;
        Assert.Equal(HttpStatusCode.Forbidden, (await Upload("a.png", SampleImages.Png, token: token)).StatusCode);
        Assert.Empty(_t.Images.List());

        // A paired device can still see them.
        _t.Remote = IPAddress.Loopback;
        await Upload("a.png", SampleImages.Png);
        _t.Remote = TestApp.LanClient;
        var get = new HttpRequestMessage(HttpMethod.Get, "/images/a.png");
        get.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        Assert.Equal(HttpStatusCode.OK, (await _t.Http.SendAsync(get, Ct)).StatusCode);
    }
}
