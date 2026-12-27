namespace HorizonMFD.Core.Settings;

/// <summary>The values of <see cref="AppSettings.UpdateChannel"/>: which versions the updater installs.</summary>
public static class UpdateChannels
{
    /// <summary>Follows what is installed: a pre-release gets pre-releases, a release only releases.</summary>
    public const string Auto = AppSettings.Auto;

    /// <summary>The latest release, even when that means going back from a newer pre-release.</summary>
    public const string Release = "release";

    /// <summary>The latest version of either kind.</summary>
    public const string Prerelease = "prerelease";

    public static readonly IReadOnlyList<string> Names = [Auto, Release, Prerelease];

    /// <summary>The name as written in the file (any case and surrounding spaces are fine), or null when it isn't one.</summary>
    public static string? Parse(string? value) =>
        Names.FirstOrDefault(n => string.Equals(n, value?.Trim(), StringComparison.OrdinalIgnoreCase));
}
