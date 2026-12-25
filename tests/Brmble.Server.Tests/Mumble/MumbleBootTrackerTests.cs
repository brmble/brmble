using Brmble.Server.Mumble;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Brmble.Server.Tests.Mumble;

[TestClass]
public class MumbleBootTrackerTests
{
    private static TimeSpan At(double seconds) => TimeSpan.FromSeconds(seconds);

    [TestMethod]
    public void FirstReading_IsNotARestart()
        => Assert.IsFalse(new MumbleBootTracker().IsRestart(At(100), At(100), 5));

    [TestMethod]
    public void UptimeKeepingPace_IsNotARestart()
    {
        var tracker = new MumbleBootTracker();
        tracker.IsRestart(At(100), At(100), 50);

        Assert.IsFalse(tracker.IsRestart(At(115), At(115), 65));
        Assert.IsFalse(tracker.IsRestart(At(130.9), At(130.9), 80));
    }

    [TestMethod]
    public void UptimeReset_IsARestartReportedOnce()
    {
        var tracker = new MumbleBootTracker();
        tracker.IsRestart(At(100), At(100), 5000);

        Assert.IsTrue(tracker.IsRestart(At(115), At(115), 3));
        Assert.IsFalse(tracker.IsRestart(At(130), At(130), 18));
    }

    [TestMethod]
    public void RestartWithHigherUptimeThanLastReading_IsARestart()
    {
        var tracker = new MumbleBootTracker();
        tracker.IsRestart(At(100), At(100), 2);

        Assert.IsTrue(tracker.IsRestart(At(115), At(115), 9));
    }

    [TestMethod]
    public void SlowResponse_IsNotARestart()
    {
        var tracker = new MumbleBootTracker();
        tracker.IsRestart(At(100), At(100), 50);

        // Mumble read its uptime right away, but the answer took nine seconds to arrive.
        Assert.IsFalse(tracker.IsRestart(At(115), At(124), 65));
    }
}
