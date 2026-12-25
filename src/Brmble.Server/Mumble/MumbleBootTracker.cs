namespace Brmble.Server.Mumble;

/// <summary>
/// Detects a Mumble server restart from successive uptime readings.
/// </summary>
/// <remarks>
/// Comparing raw uptimes is not enough: a server that restarted right after a low reading can
/// already report a higher one at the next poll. Each reading is therefore turned into the range
/// of instants at which the server can have booted. Uptime is reported in whole seconds and the
/// call takes time, so the boot instant is only known as a range; a restart is reported only when
/// the new range lies entirely after the previous one, which keeps a slow response from being
/// mistaken for a restart.
/// </remarks>
internal sealed class MumbleBootTracker
{
    private static readonly TimeSpan UptimeResolution = TimeSpan.FromSeconds(1);

    // Absorbs drift between Mumble's clock and ours between two polls.
    private static readonly TimeSpan DriftTolerance = TimeSpan.FromSeconds(1);

    private TimeSpan? _latestPossibleBoot;

    /// <param name="requestedAt">Monotonic time just before the uptime was requested.</param>
    /// <param name="receivedAt">Monotonic time just after the uptime was received.</param>
    /// <param name="uptimeSeconds">The uptime Mumble reported.</param>
    /// <returns>True when the server booted after the previous reading's boot.</returns>
    public bool IsRestart(TimeSpan requestedAt, TimeSpan receivedAt, int uptimeSeconds)
    {
        var uptime = TimeSpan.FromSeconds(uptimeSeconds);
        var earliestBoot = requestedAt - uptime - UptimeResolution;
        var latestBoot = receivedAt - uptime;

        var restarted = _latestPossibleBoot is { } previous && earliestBoot > previous + DriftTolerance;
        _latestPossibleBoot = latestBoot;
        return restarted;
    }
}
