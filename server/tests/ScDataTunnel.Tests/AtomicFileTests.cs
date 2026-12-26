using ScDataTunnel.Core.Settings;

namespace ScDataTunnel.Tests;

public sealed class AtomicFileTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("starmfd-atomic-").FullName;

    public void Dispose() => Directory.Delete(_dir, recursive: true);

    private string[] Files => [.. Directory.EnumerateFiles(_dir).Select(f => Path.GetFileName(f)!)];

    [Fact]
    public void Replaces_the_file_and_leaves_no_temp_file()
    {
        var path = Path.Combine(_dir, "a.bin");
        AtomicFile.WriteAllBytes(path, [1, 2]);
        AtomicFile.WriteAllBytes(path, [3]);
        Assert.Equal([3], File.ReadAllBytes(path));
        Assert.Equal(["a.bin"], Files);
    }

    [Fact]
    public void A_file_that_may_not_be_replaced_stays_and_the_temp_file_goes()
    {
        var path = Path.Combine(_dir, "a.bin");
        File.WriteAllBytes(path, [1]);
        Assert.Throws<IOException>(() => AtomicFile.WriteAllBytes(path, [2], overwrite: false));
        Assert.Equal([1], File.ReadAllBytes(path));
        Assert.Equal(["a.bin"], Files);
    }

    [Fact]
    public void A_failed_write_reports_its_own_error_and_cleans_up()
    {
        var path = Path.Combine(_dir, "a.txt");
        var error = Assert.Throws<InvalidDataException>(() => AtomicFile.Write(path, temp =>
        {
            File.WriteAllText(temp, "half");
            throw new InvalidDataException("stopped");
        }));
        Assert.Equal("stopped", error.Message);
        Assert.Empty(Files);
    }

    [Fact]
    public void A_locked_file_keeps_its_contents_and_the_temp_file_goes()
    {
        var path = Path.Combine(_dir, "a.txt");
        File.WriteAllText(path, "old");
        using (FileFaults.Lock(path))
        {
            Assert.ThrowsAny<Exception>(() => AtomicFile.WriteAllText(path, "new"));
        }
        Assert.Equal("old", File.ReadAllText(path));
        Assert.Equal(["a.txt"], Files);
    }
}
