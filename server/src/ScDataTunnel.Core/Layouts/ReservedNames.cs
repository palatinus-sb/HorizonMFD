namespace ScDataTunnel.Core.Layouts;

/// <summary>
/// Names that mean a device on older Windows versions, whatever extension follows (<c>con.json</c>):
/// files made here must not get one.
/// </summary>
internal static class ReservedNames
{
    /// <param name="stem">The file name without its extension.</param>
    public static bool Contains(string stem) => stem.ToLowerInvariant() switch
    {
        "con" or "prn" or "aux" or "nul" => true,
        [.. "com" or "lpt", >= '0' and <= '9'] => true,
        _ => false,
    };
}
