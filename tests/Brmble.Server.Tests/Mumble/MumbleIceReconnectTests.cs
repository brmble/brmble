using System.Collections.Concurrent;
using Brmble.Server.Auth;
using Brmble.Server.Data;
using Brmble.Server.Events;
using Brmble.Server.LiveKit;
using Brmble.Server.Matrix;
using Brmble.Server.Mumble;
using Brmble.Server.Paint;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Moq;

namespace Brmble.Server.Tests.Mumble;

/// <summary>
/// Runs the service over real Ice connections against a stand-in for Mumble that can be stopped
/// and started again on the same port.
/// </summary>
[TestClass]
public class MumbleIceReconnectTests
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(20);

    [TestMethod]
    public async Task MumbleRestarts_CallbackIsRegisteredAgainAndSessionsAreReplaced()
    {
        using var mumble = new FakeMumble();
        mumble.Users[7] = User("Alice", 7, channel: 1);
        mumble.Uptime = 1000;
        mumble.Start();
        var fixture = new Fixture(mumble.Port);
        await fixture.Service.StartAsync(CancellationToken.None);
        try
        {
            Assert.IsTrue(fixture.Sessions.TryGetSessionId("Alice", out _), "precondition: initial sync");

            mumble.Stop();
            mumble.Users.Clear();
            mumble.Users[3] = User("Bob", 3, channel: 2);
            mumble.Uptime = 0;
            mumble.Start();

            await WaitUntil(() => fixture.Sessions.TryGetSessionId("Bob", out _), "Bob is mapped");
            Assert.IsFalse(fixture.Sessions.TryGetSessionId("Alice", out _), "session of the old run is gone");
            Assert.IsTrue(fixture.Channels.TryGetChannel(3, out var channel));
            Assert.AreEqual(2, channel);

            // The registration itself works, not just the poll: only a callback carries this user.
            await mumble.RaiseUserConnected(User("Carol", 4, channel: 2));
            await WaitUntil(() => fixture.Sessions.TryGetSessionId("Carol", out _), "Carol arrives by callback");
        }
        finally
        {
            await fixture.Service.StopAsync(CancellationToken.None);
        }
    }

    /// <summary>
    /// After a restart the same user can come back on the same session id, which looks unchanged
    /// in the user list although everything tied to the old session is void.
    /// </summary>
    [TestMethod]
    public async Task MumbleRestarts_SameUserOnSameSessionId_OldSessionIsStillEnded()
    {
        using var mumble = new FakeMumble { Uptime = 1000 };
        mumble.Users[1] = User("Alice", 1, channel: 1);
        mumble.Start();
        var fixture = new Fixture(mumble.Port);
        await fixture.Service.StartAsync(CancellationToken.None);
        try
        {
            mumble.Uptime = 0;

            await WaitUntil(() => fixture.EndedSessions.Contains(1), "the old session is ended");
            await WaitUntil(() => fixture.Sessions.TryGetSessionId("Alice", out _), "Alice is mapped again");
        }
        finally
        {
            await fixture.Service.StopAsync(CancellationToken.None);
        }
    }

    [TestMethod]
    public async Task MumbleUnavailableAtStartup_ConnectsOnceItIsUp()
    {
        using var mumble = new FakeMumble();
        mumble.Users[7] = User("Alice", 7, channel: 1);
        mumble.Start();
        mumble.Stop();
        var fixture = new Fixture(mumble.Port);
        await fixture.Service.StartAsync(CancellationToken.None);
        try
        {
            Assert.IsFalse(fixture.Sessions.TryGetSessionId("Alice", out _), "precondition: not connected");

            mumble.Start();

            await WaitUntil(() => fixture.Sessions.TryGetSessionId("Alice", out _), "Alice is mapped");
        }
        finally
        {
            await fixture.Service.StopAsync(CancellationToken.None);
        }
    }

    [TestMethod]
    public async Task MumbleDropsCallbackWithoutRestarting_CallbackIsRegisteredAgain()
    {
        using var mumble = new FakeMumble { Uptime = 1000 };
        mumble.Start();
        var fixture = new Fixture(mumble.Port);
        await fixture.Service.StartAsync(CancellationToken.None);
        try
        {
            Assert.IsNotNull(mumble.Callback, "precondition: registered");

            mumble.Callback = null;

            await WaitUntil(() => mumble.Callback is not null, "callback is registered again");
        }
        finally
        {
            await fixture.Service.StopAsync(CancellationToken.None);
        }
    }

    [TestMethod]
    public async Task StopAsync_EndsPolling()
    {
        using var mumble = new FakeMumble { Uptime = 1000 };
        mumble.Start();
        var fixture = new Fixture(mumble.Port);
        await fixture.Service.StartAsync(CancellationToken.None);

        await fixture.Service.StopAsync(CancellationToken.None);
        mumble.Callback = null;
        await Task.Delay(300);

        Assert.IsNull(mumble.Callback);
    }

    private static MumbleServer.User User(string name, int session, int channel)
        => new([]) { name = name, session = session, channel = channel, userid = -1, comment = "", identity = "",
            context = "", os = "", osversion = "", release = "" };

    private static async Task WaitUntil(Func<bool> condition, string description)
    {
        var deadline = DateTime.UtcNow + Timeout;
        while (!condition())
        {
            if (DateTime.UtcNow > deadline)
                Assert.Fail($"Timed out waiting until: {description}");
            await Task.Delay(20);
        }
    }

    private sealed class Fixture
    {
        public SessionMappingService Sessions { get; } = new();
        public ChannelMembershipService Channels { get; } = new();
        public ConcurrentQueue<long> EndedSessions { get; } = new();
        public MumbleIceService Service { get; }

        public Fixture(int port)
        {
            var bus = Mock.Of<IBrmbleEventBus>();
            var spectators = new Mock<Brmble.Server.Games.Spectators.ISpectatorLifecycle>();
            spectators.Setup(s => s.HandlePresenceLostAsync(
                    It.IsAny<long>(), It.IsAny<Brmble.Server.Games.Spectators.SpectatorCloseReason>()))
                .Callback((long session, Brmble.Server.Games.Spectators.SpectatorCloseReason _) =>
                    EndedSessions.Enqueue(session))
                .Returns(Task.CompletedTask);
            var callback = new MumbleServerCallback(
                [],
                Sessions,
                bus,
                new MappingEventPublisher(Sessions, bus),
                Channels,
                new ScreenShareTracker(),
                Mock.Of<ILiveKitParticipantRevocationScheduler>(),
                new LiveKitParticipantTracker(),
                Mock.Of<Brmble.Server.Games.Duels.IDuelOrchestrator>(),
                Mock.Of<IPaintParticipationLifecycle>(),
                spectators.Object,
                NullLogger<MumbleServerCallback>.Instance);

            var database = new Database("Data Source=:memory:");
            database.Initialize();
            var matrix = new MatrixService(
                new ChannelRepository(database), Mock.Of<IMatrixAppService>(),
                Mock.Of<IActiveBrmbleSessions>(), NullLogger<MatrixService>.Instance);

            Service = new MumbleIceService(
                callback,
                new MumbleRegistrationService(NullLogger<MumbleRegistrationService>.Instance),
                new MumbleAclIceClient(),
                matrix,
                Options.Create(new IceSettings { Host = "127.0.0.1", Port = port, CallbackHost = "127.0.0.1" }),
                new MumbleIceCommunicatorFactory(),
                NullLogger<MumbleIceService>.Instance)
            {
                PollInterval = TimeSpan.FromMilliseconds(50)
            };
        }
    }

    private sealed class FakeMumble : IDisposable
    {
        private Ice.Communicator? _communicator;

        public int Port { get; private set; }
        public volatile int Uptime;
        public ConcurrentDictionary<int, MumbleServer.User> Users { get; } = new();
        public volatile MumbleServer.ServerCallbackPrx? Callback;

        public void Start()
        {
            _communicator = new MumbleIceCommunicatorFactory().Create();
            var adapter = _communicator.createObjectAdapterWithEndpoints("Fake", $"tcp -h 127.0.0.1 -p {Port}");

            var servant = new Mock<MumbleServer.ServerDisp_> { CallBase = true };
            servant.Setup(s => s.getUptimeAsync(It.IsAny<Ice.Current>())).ReturnsAsync(() => Uptime);
            servant.Setup(s => s.getChannelsAsync(It.IsAny<Ice.Current>()))
                .ReturnsAsync(() => new Dictionary<int, MumbleServer.Channel>());
            servant.Setup(s => s.getUsersAsync(It.IsAny<Ice.Current>()))
                .ReturnsAsync(() => new Dictionary<int, MumbleServer.User>(Users));
            servant.Setup(s => s.getCertificateListAsync(It.IsAny<int>(), It.IsAny<Ice.Current>()))
                .ReturnsAsync(() => []);
            servant.Setup(s => s.getStateAsync(It.IsAny<int>(), It.IsAny<Ice.Current>()))
                .Returns((int session, Ice.Current _) => Task.FromResult(Users[session]));
            servant.Setup(s => s.addCallbackAsync(It.IsAny<MumbleServer.ServerCallbackPrx?>(), It.IsAny<Ice.Current>()))
                .Returns((MumbleServer.ServerCallbackPrx? callback, Ice.Current _) =>
                {
                    Callback = callback;
                    return Task.CompletedTask;
                });

            adapter.add(servant.Object, new Ice.Identity("1", "s"));
            adapter.activate();
            Port = ((Ice.TCPEndpointInfo)adapter.getEndpoints()[0].getInfo()!).port;
        }

        public void Stop()
        {
            _communicator?.destroy();
            _communicator = null;
            Callback = null;
        }

        /// <summary>Also lists the user, or the next poll would rightly remove it again.</summary>
        public async Task RaiseUserConnected(MumbleServer.User user)
        {
            await WaitUntil(() => Callback is not null, "a callback is registered");
            Users[user.session] = user;
            await Callback!.userConnectedAsync(user);
        }

        public void Dispose() => Stop();
    }
}
