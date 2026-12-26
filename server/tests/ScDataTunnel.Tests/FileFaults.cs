using System.Runtime.Versioning;
using System.Security.AccessControl;
using System.Security.Principal;

namespace ScDataTunnel.Tests;

/// <summary>Ways a file can refuse to be read or written, for as long as the returned object lives.</summary>
internal static class FileFaults
{
    /// <summary>Another program has the file open: an <see cref="IOException"/> for everyone else.</summary>
    public static IDisposable Lock(string path) => new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None);

    /// <summary>This user may not read the file: an <see cref="UnauthorizedAccessException"/>.</summary>
    [SupportedOSPlatform("windows")]
    public static IDisposable DenyRead(string path) => new DeniedRead(new FileInfo(path));

    [SupportedOSPlatform("windows")]
    private sealed class DeniedRead : IDisposable
    {
        private readonly FileInfo _file;
        private readonly FileSystemAccessRule _rule = new(WindowsIdentity.GetCurrent().User!, FileSystemRights.ReadData, AccessControlType.Deny);

        public DeniedRead(FileInfo file)
        {
            _file = file;
            var acl = file.GetAccessControl();
            acl.AddAccessRule(_rule);
            file.SetAccessControl(acl);
        }

        public void Dispose()
        {
            var acl = _file.GetAccessControl();
            acl.RemoveAccessRule(_rule);
            _file.SetAccessControl(acl);
        }
    }
}
