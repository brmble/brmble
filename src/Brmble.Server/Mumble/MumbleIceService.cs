using Brmble.Server.Matrix;
using Microsoft.Extensions.Options;

namespace Brmble.Server.Mumble;

/// <summary>
/// Owns the Ice connection to Mumble and keeps our callback registered on it.
/// </summary>
/// <remarks>
/// Mumble keeps callback registrations in memory only, and also drops one as soon as a single
/// invocation of it fails. Neither is reported to us: the server simply stops hearing about
/// users, and every session-based check (screen share tokens, channel chat access) starts
/// answering 403. So the registration is renewed on every poll — Mumble ignores a callback it
/// already has — and our view of the connected users is reconciled against Mumble's.
/// </remarks>
public class MumbleIceService : IHostedService
{
    private static readonly TimeSpan InvocationTimeout = TimeSpan.FromSeconds(10);

    private readonly MumbleServerCallback _callback;
    private readonly MumbleRegistrationService _registrationService;
    private readonly MumbleAclIceClient _aclIceClient;
    private readonly MatrixService _matrixService;
    private readonly IceSettings _settings;
    private readonly IMumbleIceCommunicatorFactory _communicatorFactory;
    private readonly ILogger<MumbleIceService> _logger;
    private readonly MumbleBootTracker _bootTracker = new();
    private readonly CancellationTokenSource _stopping = new();
    private Ice.Communicator? _communicator;
    private MumbleServer.ServerPrx? _monitorProxy;
    private MumbleServer.ServerCallbackPrx? _callbackProxy;
    private Task _monitorLoop = Task.CompletedTask;
    private bool _connected;
    private bool _failureReported;

    public MumbleIceService(
        MumbleServerCallback callback,
        MumbleRegistrationService registrationService,
        MumbleAclIceClient aclIceClient,
        MatrixService matrixService,
        IOptions<IceSettings> settings,
        IMumbleIceCommunicatorFactory communicatorFactory,
        ILogger<MumbleIceService> logger)
    {
        _callback = callback;
        _registrationService = registrationService;
        _aclIceClient = aclIceClient;
        _matrixService = matrixService;
        _settings = settings.Value;
        _communicatorFactory = communicatorFactory;
        _logger = logger;
    }

    internal TimeSpan PollInterval { get; init; } = TimeSpan.FromSeconds(15);

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        // The first attempt is awaited so a healthy Mumble is fully synced before the server
        // starts accepting requests; a failed one is retried by the loop.
        using (var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _stopping.Token))
            await PollAsync(linked.Token);

        _monitorLoop = Task.Run(MonitorAsync, CancellationToken.None);
    }

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        await _stopping.CancelAsync();
        try
        {
            await _monitorLoop.WaitAsync(cancellationToken);
        }
        catch (OperationCanceledException)
        {
            // Shutdown deadline reached; destroying the communicator below fails any call in flight.
        }

        try
        {
            _communicator?.destroy();
            _communicator = null;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Error shutting down Ice communicator");
        }
    }

    private async Task MonitorAsync()
    {
        try
        {
            using var timer = new PeriodicTimer(PollInterval);
            while (await timer.WaitForNextTickAsync(_stopping.Token))
                await PollAsync(_stopping.Token);
        }
        catch (OperationCanceledException) when (_stopping.IsCancellationRequested)
        {
        }
    }

    private async Task PollAsync(CancellationToken cancellationToken)
    {
        try
        {
            await SynchronizeAsync(cancellationToken);
            _failureReported = false;
        }
        catch (Exception) when (cancellationToken.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            _connected = false;
            // One warning per outage; repeating it every poll would bury everything else.
            var level = _failureReported ? LogLevel.Debug : LogLevel.Warning;
            _failureReported = true;
            _logger.Log(level, ex,
                "Failed to connect to Mumble server at {Host}:{Port} — retrying every {Interval}s; " +
                "screen sharing, channel chat access and OG client message persistence are unavailable until it succeeds",
                _settings.Host, _settings.Port, PollInterval.TotalSeconds);
        }
    }

    private async Task SynchronizeAsync(CancellationToken cancellationToken)
    {
        EnsureCommunicator();
        var server = _monitorProxy!;

        var requestedAt = Now();
        var uptime = await server.getUptimeAsync(cancel: cancellationToken);
        var restarted = _bootTracker.IsRestart(requestedAt, Now(), uptime);
        if (restarted)
        {
            _logger.LogWarning("Mumble server restarted; discarding its previous sessions");
            // Before registering, so nothing from the new run can be discarded with the old one.
            await _callback.DiscardAllSessionsAsync();
        }

        var reconnecting = !_connected || restarted;
        if (reconnecting)
            await EnsureChannelRoomsAsync(server, cancellationToken);

        await server.addCallbackAsync(_callbackProxy, cancel: cancellationToken);

        // Captured before the user list is requested: see ReconcileUsersAsync.
        var known = _callback.CaptureKnownSessions();
        var users = await server.getUsersAsync(cancel: cancellationToken);
        await _callback.ReconcileUsersAsync(known, users);

        _connected = true;
        if (reconnecting)
            _logger.LogInformation("Connected to Mumble server at {Host}:{Port}", _settings.Host, _settings.Port);
    }

    /// <summary>
    /// Local setup only: nothing here contacts Mumble, so the proxies outlive its restarts and
    /// Ice re-resolves the host whenever it has to open a new connection.
    /// </summary>
    private void EnsureCommunicator()
    {
        if (_communicator is not null)
            return;

        var communicator = _communicatorFactory.Create();
        try
        {
            var context = new Dictionary<string, string> { ["secret"] = _settings.Secret };
            var proxy = (communicator.stringToProxy($"s/1 -e 1.0:tcp -h {_settings.Host} -p {_settings.Port}")
                ?? throw new InvalidOperationException("stringToProxy returned null"))
                .ice_context(context);
            var serverProxy = MumbleServer.ServerPrxHelper.uncheckedCast(proxy)!;

            // Register callback adapter so Mumble can call back into us.
            // Configurable via Ice:CallbackHost; falls back to the container's hostname so
            // Mumble can reach us across Docker networks. 127.0.0.1 only works when both
            // processes share the same network namespace.
            var callbackHost = _settings.CallbackHost ?? System.Net.Dns.GetHostName();
            var adapter = communicator.createObjectAdapterWithEndpoints(
                "MumbleCallback", $"tcp -h {callbackHost}");
            _callbackProxy = MumbleServer.ServerCallbackPrxHelper.uncheckedCast(adapter.addWithUUID(_callback));
            adapter.activate();

            _monitorProxy = MumbleServer.ServerPrxHelper.uncheckedCast(
                serverProxy.ice_invocationTimeout(InvocationTimeout));
            _callback.SetServerProxy(serverProxy);
            _registrationService.SetServerProxy(serverProxy);
            _aclIceClient.SetServerProxy(serverProxy);
            _communicator = communicator;
        }
        catch
        {
            communicator.destroy();
            throw;
        }
    }

    // Non-fatal per channel: a homeserver hiccup must not prevent callback registration.
    private async Task EnsureChannelRoomsAsync(MumbleServer.ServerPrx server, CancellationToken cancellationToken)
    {
        var channels = await server.getChannelsAsync(cancel: cancellationToken);
        foreach (var (_, ch) in channels)
        {
            try
            {
                await _matrixService.EnsureChannelRoom(new MumbleChannel(ch.id, ch.name));
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not ensure Matrix room for channel {Name}", ch.name);
            }
        }
    }

    private static TimeSpan Now() => TimeSpan.FromMilliseconds(Environment.TickCount64);
}
