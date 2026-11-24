using System.Runtime.InteropServices;
using Microsoft.Extensions.Logging;

namespace ScDataTunnel.Core.Input;

/// <summary>
/// Sends scan codes with Win32 <c>SendInput</c> (<c>KEYEVENTF_SCANCODE</c>): Star Citizen reads raw
/// input and ignores virtual-key events. Input goes to the foreground window; the focus guard
/// (docs/PLAN.md 2.7) is the caller's job.
/// </summary>
public sealed partial class WindowsSendInputSink(ILogger<WindowsSendInputSink>? logger = null) : InputSinkBase
{
    private const uint InputKeyboard = 1;
    private const uint KeyEventFExtendedKey = 0x0001;
    private const uint KeyEventFKeyUp = 0x0002;
    private const uint KeyEventFScanCode = 0x0008;

    public override bool IsSupported => OperatingSystem.IsWindows();

    /// <summary>Size of INPUT as passed to SendInput: 40 bytes on x64, 28 on x86.</summary>
    internal static int InputSize => Marshal.SizeOf<Input>();

    protected override void Send(ScanCode key, bool up)
    {
        if (!IsSupported) return;
        var flags = KeyEventFScanCode;
        if (key.Extended) flags |= KeyEventFExtendedKey;
        if (up) flags |= KeyEventFKeyUp;

        var input = new Input
        {
            Type = InputKeyboard,
            Union = new InputUnion { Keyboard = new KeyboardInput { Scan = key.Code, Flags = flags } },
        };
        uint sent;
        unsafe
        {
            sent = SendInput(1, &input, sizeof(Input));
        }
        if (sent != 1)
        {
            // Blocked by UIPI (the game runs elevated) or by another app's input lock.
            logger?.LogWarning("[input] SendInput dropped {Key} {Direction} (error {Error})",
                key, up ? "up" : "down", Marshal.GetLastPInvokeError());
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput
    {
        public ushort Vk;
        public ushort Scan;
        public uint Flags;
        public uint Time;
        public nint ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public InputUnion Union;
    }

    /// <summary>Includes MOUSEINPUT, the largest member, so cbSize matches what Windows expects.</summary>
    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public KeyboardInput Keyboard;
        [FieldOffset(0)] public MouseInputPadding Mouse;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInputPadding
    {
        public int Dx;
        public int Dy;
        public uint MouseData;
        public uint Flags;
        public uint Time;
        public nint ExtraInfo;
    }

    [LibraryImport("user32.dll", SetLastError = true)]
    private static unsafe partial uint SendInput(uint count, Input* inputs, int size);
}
