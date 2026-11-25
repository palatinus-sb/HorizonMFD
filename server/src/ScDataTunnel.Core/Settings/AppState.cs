using System.Text.Json;

namespace ScDataTunnel.Core.Settings;

/// <summary>
/// What the app remembers between runs that isn't a user setting, in <c>state.json</c> next to
/// <c>settings.json</c>. A missing or broken file reads as the defaults.
/// </summary>
public sealed record AppState
{
    public const string FileName = "state.json";

    /// <summary>The setup page was offered once (docs/PLAN.md 2.9: opened on first run when something is wrong).</summary>
    public bool SetupShown { get; init; }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public static AppState Load(string appDataDir)
    {
        try
        {
            var path = Path.Combine(appDataDir, FileName);
            return File.Exists(path) ? JsonSerializer.Deserialize<AppState>(File.ReadAllText(path), JsonOptions) ?? new() : new();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            return new();
        }
    }

    /// <summary>Best effort: false when it could not be written.</summary>
    public bool TrySave(string appDataDir)
    {
        try
        {
            Directory.CreateDirectory(appDataDir);
            AtomicFile.WriteAllText(Path.Combine(appDataDir, FileName), JsonSerializer.Serialize(this, JsonOptions));
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }
}
