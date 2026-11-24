namespace ScDataTunnel.Core.Game;

/// <summary>Finds game installs and the running game. Platform-specific (Windows now, Wine prefixes later).</summary>
public interface IGameLocator
{
    /// <summary>Running <c>StarCitizen.exe</c> processes.</summary>
    IReadOnlyList<RunningGame> FindRunning();

    /// <summary>Installed channels. <paramref name="extraRoots"/> are <c>StarCitizen</c> folders known from elsewhere (e.g. a running exe).</summary>
    IReadOnlyList<GameInstall> FindInstalls(IEnumerable<string> extraRoots);

    /// <summary>The header of the install's current <c>Game.log</c>, or null when missing or unreadable.</summary>
    GameLogHeader? ReadSessionLog(GameInstall install);
}
