using ScDataTunnel.Core.Input;

namespace ScDataTunnel.Tests;

public class InputSinkTests
{
    private sealed class RecordingSink : InputSinkBase
    {
        public List<string> Events { get; } = [];

        protected override void Send(ScanCode key, bool up) => Events.Add($"{key}{(up ? "↑" : "↓")}");
    }

    private static readonly ScanCode LCtrl = new(0x1D);
    private static readonly ScanCode RAlt = new(0x38, Extended: true);
    private static readonly ScanCode N = new(0x31);

    [Fact]
    public void Tracks_held_keys_and_ignores_repeated_presses()
    {
        var sink = new RecordingSink();
        sink.KeyDown(LCtrl);
        sink.KeyDown(N);
        sink.KeyDown(N);
        Assert.Equal([LCtrl, N], sink.Held);

        sink.KeyUp(N);
        Assert.Equal([LCtrl], sink.Held);
        Assert.Equal(["1D↓", "31↓", "31↑"], sink.Events);
    }

    [Fact]
    public void Key_up_is_sent_even_when_not_held()
    {
        var sink = new RecordingSink();
        sink.KeyUp(N);
        Assert.Equal(["31↑"], sink.Events);
        Assert.Empty(sink.Held);
    }

    [Fact]
    public void Release_all_lifts_keys_in_reverse_order()
    {
        var sink = new RecordingSink();
        sink.KeyDown(LCtrl);
        sink.KeyDown(RAlt);
        sink.KeyDown(N);
        sink.Events.Clear();

        sink.ReleaseAll();
        Assert.Equal(["31↑", "E0 38↑", "1D↑"], sink.Events);
        Assert.Empty(sink.Held);

        sink.ReleaseAll();
        Assert.Equal(3, sink.Events.Count);
    }

    [Fact]
    public void Input_struct_matches_the_win32_size() =>
        Assert.Equal(Environment.Is64BitProcess ? 40 : 28, WindowsSendInputSink.InputSize);

    [Fact]
    public void The_fallback_sink_reports_unsupported()
    {
        var sink = new NoInputSink();
        sink.KeyDown(N);
        Assert.False(sink.IsSupported);
        Assert.Equal([N], sink.Held);
        sink.ReleaseAll();
        Assert.Empty(sink.Held);
    }
}
