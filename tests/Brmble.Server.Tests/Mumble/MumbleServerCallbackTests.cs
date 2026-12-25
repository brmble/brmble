using System.Text.Json;
using Brmble.Server.Auth;
using Brmble.Server.Events;
using Brmble.Server.Games;
using Brmble.Server.Games.Duels;
using Brmble.Server.Games.Spectators;
using Brmble.Server.LiveKit;
using Brmble.Server.Mumble;
using Microsoft.Extensions.DependencyInjection;
using Brmble.Server.Paint;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Moq;

namespace Brmble.Server.Tests.Mumble;

[TestClass]
public class MumbleServerCallbackTests
{
    private static MumbleServerCallback CreateCallback(
        IEnumerable<IMumbleEventHandler> handlers,
        ISessionMappingService? mapping = null,
        IBrmbleEventBus? bus = null,
        IChannelMembershipService? channelMembership = null,
        ScreenShareTracker? screenShareTracker = null,
        ILiveKitParticipantRemover? liveKitParticipantRemover = null,
        IReadOnlyList<TimeSpan>? liveKitRevocationRetryDelays = null,
        LiveKitParticipantTracker? liveKitParticipantTracker = null,
        ILogger<MumbleServerCallback>? logger = null,
        IDuelOrchestrator? orchestrator = null,
        Mock<IPaintParticipationLifecycle>? paintParticipation = null,
        ISpectatorLifecycle? spectators = null)
    {
        if (mapping is null)
        {
            var defaultMapping = new Mock<ISessionMappingService>();
            defaultMapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
            mapping = defaultMapping.Object;
        }

        ILiveKitParticipantRemover remover;
        if (liveKitParticipantRemover is not null)
        {
            remover = liveKitParticipantRemover;
        }
        else
        {
            var defaultRemover = new Mock<ILiveKitParticipantRemover>();
            defaultRemover.Setup(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>())).ReturnsAsync(true);
            remover = defaultRemover.Object;
        }
        var revocationScheduler = new LiveKitParticipantRevocationScheduler(
            remover,
            NullLogger<LiveKitParticipantRevocationScheduler>.Instance,
            liveKitRevocationRetryDelays ?? []);

        var effectiveBus = bus ?? new Mock<IBrmbleEventBus>().Object;
        return new MumbleServerCallback(
            handlers,
            mapping,
            effectiveBus,
            new MappingEventPublisher(mapping, effectiveBus),
            channelMembership ?? new Mock<IChannelMembershipService>().Object,
            screenShareTracker ?? new ScreenShareTracker(),
            revocationScheduler,
            liveKitParticipantTracker ?? new LiveKitParticipantTracker(),
            orchestrator ?? new Mock<IDuelOrchestrator>().Object,
            paintParticipation?.Object ?? new Mock<IPaintParticipationLifecycle>().Object,
            spectators ?? Mock.Of<ISpectatorLifecycle>(),
            logger ?? NullLogger<MumbleServerCallback>.Instance);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_NotifiesOrchestratorBeforeDestructiveCleanup()
    {
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            [42] = new("@alice:test", "Alice", 100, "bee")
        });
        var order = new List<string>();
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandlePresenceLostAsync(100, 42, DuelCancelReason.Disconnected))
            .Callback(() => order.Add("orchestrator")).Returns(Task.CompletedTask);
        mapping.Setup(x => x.RemoveSession(42)).Callback(() => order.Add("mapping"));
        var callback = CreateCallback([], mapping: mapping.Object, orchestrator: orchestrator.Object);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        CollectionAssert.AreEqual(new[] { "orchestrator", "mapping" }, order);
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_NotifiesOrchestratorBeforeMembershipUpdate()
    {
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            [42] = new("@alice:test", "Alice", 100, "bee")
        });
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(m => m.TryGetChannel(42, out It.Ref<int>.IsAny)).Returns(true);
        var order = new List<string>();
        membership.Setup(m => m.Update(42, 10)).Callback(() => order.Add("membership"));
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandlePresenceLostAsync(100, 42, DuelCancelReason.LeftChannel))
            .Callback(() => order.Add("orchestrator")).Returns(Task.CompletedTask);
        var callback = CreateCallback([], mapping: mapping.Object,
            channelMembership: membership.Object, orchestrator: orchestrator.Object);

        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 10);

        CollectionAssert.AreEqual(new[] { "orchestrator", "membership" }, order);
    }

    [TestMethod]
    public async Task DispatchChannelRemoved_NotifiesOrchestratorBeforeHandlers()
    {
        var order = new List<string>();
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(x => x.OnChannelRemoved(It.IsAny<MumbleChannel>()))
            .Callback(() => order.Add("handler")).Returns(Task.CompletedTask);
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandleChannelRemovedAsync(10))
            .Callback(() => order.Add("orchestrator")).Returns(Task.CompletedTask);
        var callback = CreateCallback([handler.Object], orchestrator: orchestrator.Object);

        await callback.DispatchChannelRemoved(new MumbleChannel(10, "General"));

        CollectionAssert.AreEqual(new[] { "orchestrator", "handler" }, order);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_OrchestratorFailureStillCleansUp()
    {
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(x => x.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            [42] = new("@alice:test", "Alice", 100, "bee")
        });
        var membership = new Mock<IChannelMembershipService>();
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandlePresenceLostAsync(100, 42, DuelCancelReason.Disconnected))
            .ThrowsAsync(new InvalidOperationException("duel failed"));
        var callback = CreateCallback([], mapping: mapping.Object,
            channelMembership: membership.Object, orchestrator: orchestrator.Object);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        mapping.Verify(x => x.RemoveSession(42), Times.Once);
        membership.Verify(x => x.Remove(42), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_OrchestratorFailureStillUpdatesMembership()
    {
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(x => x.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            [42] = new("@alice:test", "Alice", 100, "bee")
        });
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(x => x.TryGetChannel(42, out It.Ref<int>.IsAny)).Returns(true);
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandlePresenceLostAsync(100, 42, DuelCancelReason.LeftChannel))
            .ThrowsAsync(new InvalidOperationException("duel failed"));
        var callback = CreateCallback([], mapping: mapping.Object,
            channelMembership: membership.Object, orchestrator: orchestrator.Object);

        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 10);

        membership.Verify(x => x.Update(42, 10), Times.Once);
    }

    [TestMethod]
    public async Task DispatchChannelRemoved_OrchestratorFailureStillCallsHandlers()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(x => x.OnChannelRemoved(It.IsAny<MumbleChannel>())).Returns(Task.CompletedTask);
        var orchestrator = new Mock<IDuelOrchestrator>();
        orchestrator.Setup(x => x.HandleChannelRemovedAsync(10))
            .ThrowsAsync(new InvalidOperationException("duel failed"));
        var callback = CreateCallback([handler.Object], orchestrator: orchestrator.Object);

        await callback.DispatchChannelRemoved(new MumbleChannel(10, "General"));

        handler.Verify(x => x.OnChannelRemoved(It.IsAny<MumbleChannel>()), Times.Once);
    }

    [TestMethod]
    public void Construction_WithoutRegisteredDuelOrchestrator_FailsLoudly()
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton(new Mock<ISessionMappingService>().Object);
        services.AddSingleton(new Mock<IBrmbleEventBus>().Object);
        services.AddSingleton(new Mock<IChannelMembershipService>().Object);
        services.AddSingleton(new ScreenShareTracker());
        services.AddSingleton(new Mock<ILiveKitParticipantRevocationScheduler>().Object);
        services.AddSingleton(new LiveKitParticipantTracker());
        services.AddSingleton<MumbleServerCallback>();
        // Deliberately no IDuelOrchestrator registration.
        using var provider = services.BuildServiceProvider();

        Assert.ThrowsException<InvalidOperationException>(
            () => provider.GetRequiredService<MumbleServerCallback>());
    }

    [TestMethod]
    public async Task DispatchTextMessage_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var h2 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object, h2.Object]);
        var user = new MumbleUser("Alice", "abc", 1);

        await callback.DispatchTextMessage(user, "hello", 42);

        h1.Verify(h => h.OnUserTextMessage(user, "hello", 42), Times.Once);
        h2.Verify(h => h.OnUserTextMessage(user, "hello", 42), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserConnected_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object]);
        var user = new MumbleUser("Bob", "xyz", 2);

        await callback.DispatchUserConnected(user);

        h1.Verify(h => h.OnUserConnected(user), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object]);
        var user = new MumbleUser("Bob", "xyz", 2);

        await callback.DispatchUserDisconnected(user);

        h1.Verify(h => h.OnUserDisconnected(user), Times.Once);
    }

    [TestMethod]
    public async Task DispatchChannelCreated_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object]);
        var channel = new MumbleChannel(10, "General");

        await callback.DispatchChannelCreated(channel);

        h1.Verify(h => h.OnChannelCreated(channel), Times.Once);
    }

    [TestMethod]
    public async Task DispatchChannelRemoved_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object]);
        var channel = new MumbleChannel(10, "General");

        await callback.DispatchChannelRemoved(channel);

        h1.Verify(h => h.OnChannelRemoved(channel), Times.Once);
    }

    [TestMethod]
    public async Task DispatchChannelRenamed_CallsAllHandlers()
    {
        var h1 = new Mock<IMumbleEventHandler>();
        var callback = CreateCallback([h1.Object]);
        var channel = new MumbleChannel(10, "Renamed");

        await callback.DispatchChannelRenamed(channel);

        h1.Verify(h => h.OnChannelRenamed(channel), Times.Once);
    }

    [TestMethod]
    public async Task DispatchTextMessage_NoHandlers_DoesNotThrow()
    {
        var callback = CreateCallback([]);
        await callback.DispatchTextMessage(new MumbleUser("X", "x", 1), "hi", 1);
    }

    [TestMethod]
    public async Task SafeDispatch_HandlerThrows_CatchesAndLogsError()
    {
        var thrownException = new InvalidOperationException("handler failed");
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserTextMessage(It.IsAny<MumbleUser>(), It.IsAny<string>(), It.IsAny<int>()))
            .ThrowsAsync(thrownException);

        var logger = new Mock<ILogger<MumbleServerCallback>>();
        var callback = CreateCallback([handler.Object], logger: logger.Object);

        // userTextMessage dispatches via SafeDispatch — should not throw
        var iceUser = new MumbleServer.User(new byte[] { 127, 0, 0, 1 }) { name = "Alice", session = 1 };
        var iceMsg = new MumbleServer.TextMessage([], [42], [], "boom");

        callback.userTextMessage(iceUser, iceMsg, null!);

        // SafeDispatch runs via Task.Run, give it time to complete
        await Task.Delay(200);

        logger.Verify(
            l => l.Log(
                LogLevel.Error,
                It.IsAny<EventId>(),
                It.Is<It.IsAnyType>((v, _) => v.ToString()!.Contains("userTextMessage")),
                thrownException,
                It.IsAny<Func<It.IsAnyType, Exception?, string>>()),
            Times.Once);
    }

    // --- New tests for session mapping and event bus ---

    [TestMethod]
    public async Task DispatchUserConnected_SetsNameForSession()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserConnected(It.IsAny<MumbleUser>())).Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        var callback = CreateCallback([handler.Object], mapping: mapping.Object);

        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42));

        mapping.Verify(m => m.SetNameForSession("Alice", 42), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_RemovesSessionAndBroadcasts()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserDisconnected(It.IsAny<MumbleUser>())).Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
        var bus = new Mock<IBrmbleEventBus>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>())).Returns(Task.CompletedTask);
        var callback = CreateCallback([handler.Object], mapping: mapping.Object, bus: bus.Object);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "", 42));

        mapping.Verify(m => m.RemoveSession(42), Times.Once);
        bus.Verify(b => b.BroadcastAsync(It.IsAny<object>()), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_UpdatesChannelMembership()
    {
        var handler = new Mock<IMumbleEventHandler>();
        var channelMembership = new Mock<IChannelMembershipService>();
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
        var callback = CreateCallback([handler.Object], mapping: mapping.Object, channelMembership: channelMembership.Object);

        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 5);

        channelMembership.Verify(cm => cm.Update(42, 5), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserConnected_WithInitialChannel_UpdatesChannelMembership()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserConnected(It.IsAny<MumbleUser>())).Returns(Task.CompletedTask);
        var channelMembership = new Mock<IChannelMembershipService>();
        var callback = CreateCallback([handler.Object], channelMembership: channelMembership.Object);

        await callback.DispatchUserConnected(new MumbleUser("Alice", "abc", 42), initialChannelId: 5);

        channelMembership.Verify(cm => cm.Update(42, 5), Times.Once);
    }

    [TestMethod]
    public async Task ReconcileUsers_ReplaysConnectedUsersWithChannels()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserConnected(It.IsAny<MumbleUser>())).Returns(Task.CompletedTask);
        var channelMembership = new Mock<IChannelMembershipService>();
        var callback = CreateCallback([handler.Object], channelMembership: channelMembership.Object);

        await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), new Dictionary<int, MumbleServer.User>
        {
            { 42, new MumbleServer.User([]) { name = "Alice", session = 42, channel = 5 } },
            { 43, new MumbleServer.User([]) { name = "Bob", session = 43, channel = 6 } }
        });

        handler.Verify(h => h.OnUserConnected(new MumbleUser("Alice", string.Empty, 42)), Times.Once);
        handler.Verify(h => h.OnUserConnected(new MumbleUser("Bob", string.Empty, 43)), Times.Once);
        channelMembership.Verify(cm => cm.Update(42, 5), Times.Once);
        channelMembership.Verify(cm => cm.Update(43, 6), Times.Once);
    }

    private static Dictionary<int, MumbleServer.User> MumbleUsers(params (int Session, string Name, int Channel)[] users)
        => users.ToDictionary(
            u => u.Session,
            u => new MumbleServer.User([]) { name = u.Name, session = u.Session, channel = u.Channel });

    private static Mock<IMumbleEventHandler> RecordingHandler(List<string> events)
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserConnected(It.IsAny<MumbleUser>()))
            .Callback((MumbleUser u) => events.Add($"+{u.Name}")).Returns(Task.CompletedTask);
        handler.Setup(h => h.OnUserDisconnected(It.IsAny<MumbleUser>()))
            .Callback((MumbleUser u) => events.Add($"-{u.Name}")).Returns(Task.CompletedTask);
        return handler;
    }

    [TestMethod]
    public async Task ReconcileUsers_UnchangedUsers_DispatchesNothing()
    {
        var events = new List<string>();
        var spectators = new Mock<ISpectatorLifecycle>();
        var callback = CreateCallback([RecordingHandler(events).Object],
            channelMembership: new ChannelMembershipService(), spectators: spectators.Object);
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);
        events.Clear();

        await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), MumbleUsers((42, "Alice", 5)));

        Assert.AreEqual(0, events.Count);
        spectators.VerifyNoOtherCalls();
    }

    [TestMethod]
    public async Task ReconcileUsers_MissedDisconnect_RemovesUser()
    {
        var events = new List<string>();
        var channels = new ChannelMembershipService();
        var callback = CreateCallback([RecordingHandler(events).Object], channelMembership: channels);
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);
        events.Clear();

        await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), MumbleUsers());

        CollectionAssert.AreEqual(new[] { "-Alice" }, events);
        Assert.IsFalse(channels.TryGetChannel(42, out _));
    }

    [TestMethod]
    public async Task ReconcileUsers_RecycledSessionId_RemovesOldUserBeforeAddingNew()
    {
        var events = new List<string>();
        var callback = CreateCallback([RecordingHandler(events).Object],
            channelMembership: new ChannelMembershipService());
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);
        events.Clear();

        await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), MumbleUsers((42, "Bob", 5)));

        CollectionAssert.AreEqual(new[] { "-Alice", "+Bob" }, events);
    }

    [TestMethod]
    public async Task ReconcileUsers_MissedChannelMove_UpdatesChannel()
    {
        var channels = new ChannelMembershipService();
        var callback = CreateCallback([], channelMembership: channels);
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);

        await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), MumbleUsers((42, "Alice", 6)));

        Assert.IsTrue(channels.TryGetChannel(42, out var channel));
        Assert.AreEqual(6, channel);
    }

    [TestMethod]
    public async Task ReconcileUsers_UserConnectedAfterCapture_IsKept()
    {
        var events = new List<string>();
        var callback = CreateCallback([RecordingHandler(events).Object],
            channelMembership: new ChannelMembershipService());
        var before = callback.CaptureKnownSessions();
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);
        events.Clear();

        await callback.ReconcileUsersAsync(before, MumbleUsers());

        Assert.AreEqual(0, events.Count);
    }

    [TestMethod]
    public async Task ReconcileUsers_UserMovedAfterCapture_KeepsNewerChannel()
    {
        var channels = new ChannelMembershipService();
        var callback = CreateCallback([], channelMembership: channels);
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 42), 5);
        var before = callback.CaptureKnownSessions();
        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "", 42), 6);

        // A list from before the move, but after an earlier one we had not seen either.
        await callback.ReconcileUsersAsync(before, MumbleUsers((42, "Alice", 4)));

        Assert.IsTrue(channels.TryGetChannel(42, out var channel));
        Assert.AreEqual(6, channel);
    }

    [TestMethod]
    public async Task ReconcileUsers_CertificateLookupFailedEarlier_IdentifiesUserOnceItSucceeds()
    {
        var hashes = new List<string>();
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserConnected(It.IsAny<MumbleUser>()))
            .Callback((MumbleUser u) => hashes.Add(u.CertHash)).Returns(Task.CompletedTask);
        var callback = CreateCallback([handler.Object], channelMembership: new ChannelMembershipService());
        var proxy = new Mock<MumbleServer.ServerPrx>();
        proxy.SetupSequence(p => p.getCertificateListAsync(42, It.IsAny<Dictionary<string, string>?>(),
                It.IsAny<IProgress<bool>?>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("transient"))
            .ReturnsAsync([[1, 2, 3]]);
        callback.SetServerProxy(proxy.Object);
        var users = MumbleUsers((42, "Alice", 5));

        for (var poll = 0; poll < 3; poll++)
            await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), users);

        CollectionAssert.AreEqual(new[] { "", CertificateHasher.HashDer([1, 2, 3]) }, hashes);
    }

    [TestMethod]
    public async Task ReconcileUsers_ConnectHandlerFailedEarlier_IsRetriedUntilItSucceeds()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.SetupSequence(h => h.OnUserConnected(It.IsAny<MumbleUser>()))
            .ThrowsAsync(new InvalidOperationException("transient"))
            .Returns(Task.CompletedTask);
        var callback = CreateCallback([handler.Object], channelMembership: new ChannelMembershipService());
        var users = MumbleUsers((42, "Alice", 5));

        for (var poll = 0; poll < 3; poll++)
            await callback.ReconcileUsersAsync(callback.CaptureKnownSessions(), users);

        handler.Verify(h => h.OnUserConnected(It.IsAny<MumbleUser>()), Times.Exactly(2));
    }

    [TestMethod]
    public async Task DiscardAllSessions_AlsoReleasesIdsOfSessionsThatEndedBeforeTheRestart()
    {
        var tracker = new LiveKitParticipantTracker();
        var callback = CreateCallback([], channelMembership: new ChannelMembershipService(),
            liveKitParticipantTracker: tracker);
        var alice = new MumbleUser("Alice", "", 1);
        await callback.DispatchUserConnected(alice, 5);
        await callback.DispatchUserDisconnected(alice);

        await callback.DiscardAllSessionsAsync();

        Assert.IsTrue(tracker.TryUpsert(new LiveKitParticipantRecord(
            "channel-5", "@bob:test", 2, 1, LiveKitAccessMode.Publish, DateTimeOffset.UtcNow.AddMinutes(5))));
    }

    [TestMethod]
    [DataRow(true, DisplayName = "connected before the capture")]
    [DataRow(false, DisplayName = "connected after the capture")]
    public async Task ReconcileUsers_UserDisconnectedAfterCapture_IsNotAddedBack(bool connectedBeforeCapture)
    {
        var events = new List<string>();
        var channels = new ChannelMembershipService();
        var callback = CreateCallback([RecordingHandler(events).Object], channelMembership: channels);
        var alice = new MumbleUser("Alice", "", 42);
        if (connectedBeforeCapture)
            await callback.DispatchUserConnected(alice, 5);
        var before = callback.CaptureKnownSessions();
        if (!connectedBeforeCapture)
            await callback.DispatchUserConnected(alice, 5);
        await callback.DispatchUserDisconnected(alice);
        events.Clear();

        // The list was made while she was still connected.
        await callback.ReconcileUsersAsync(before, MumbleUsers((42, "Alice", 5)));

        Assert.AreEqual(0, events.Count);
        Assert.IsFalse(channels.TryGetChannel(42, out _));
    }

    [TestMethod]
    public async Task DiscardAllSessions_LetsTheReissuedSessionIdGetATokenAgain()
    {
        var tracker = new LiveKitParticipantTracker();
        var channels = new ChannelMembershipService();
        var callback = CreateCallback([], channelMembership: channels, liveKitParticipantTracker: tracker);
        await callback.DispatchUserConnected(new MumbleUser("Alice", "", 1), 5);

        await callback.DiscardAllSessionsAsync();

        Assert.IsFalse(channels.TryGetChannel(1, out _));
        Assert.AreEqual(0, callback.CaptureKnownSessions().Count);
        Assert.IsTrue(tracker.TryUpsert(new LiveKitParticipantRecord(
            "channel-5", "@bob:test", 2, 1, LiveKitAccessMode.Publish, DateTimeOffset.UtcNow.AddMinutes(5))));
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_StopsShareWhenUserChangesChannel()
    {
        var bus = new Mock<IBrmbleEventBus>();
        object? capturedMessage = null;
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>()))
            .Callback<object>(msg => capturedMessage = msg)
            .Returns(Task.CompletedTask);
        var channelMembership = new Mock<IChannelMembershipService>();
        var tracker = new ScreenShareTracker();
        tracker.Start("channel-5", "Alice", 100L);

        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@100:x", "Alice", 100L, "bee") }
        });

        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object,
            channelMembership: channelMembership.Object, screenShareTracker: tracker);

        // User moves from channel 5 to channel 10
        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 10);

        // Share in channel-5 should be stopped
        Assert.IsNull(tracker.GetActive("channel-5"));
        bus.Verify(b => b.BroadcastAsync(It.IsAny<object>()), Times.Once);
        Assert.IsNotNull(capturedMessage);
        var json = JsonSerializer.Serialize(capturedMessage);
        using var doc = JsonDocument.Parse(json);
        Assert.AreEqual("screenShare.stopped", doc.RootElement.GetProperty("type").GetString());
        Assert.AreEqual("channel-5", doc.RootElement.GetProperty("roomName").GetString());
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_StopsShareAndCleansUp()
    {
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(h => h.OnUserDisconnected(It.IsAny<MumbleUser>())).Returns(Task.CompletedTask);
        var bus = new Mock<IBrmbleEventBus>();
        var capturedMessages = new List<object>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>()))
            .Callback<object>(msg => capturedMessages.Add(msg))
            .Returns(Task.CompletedTask);
        var channelMembership = new Mock<IChannelMembershipService>();
        var mapping = new Mock<ISessionMappingService>();
        var tracker = new ScreenShareTracker();
        tracker.Start("channel-5", "Alice", 100L);
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@100:x", "Alice", 100L, "bee") }
        });

        var callback = CreateCallback([handler.Object], mapping: mapping.Object, bus: bus.Object,
            channelMembership: channelMembership.Object, screenShareTracker: tracker);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        Assert.IsNull(tracker.GetActive("channel-5"));
        var stopMsg = capturedMessages
            .Select(m => JsonDocument.Parse(JsonSerializer.Serialize(m)))
            .FirstOrDefault(d => d.RootElement.GetProperty("type").GetString() == "screenShare.stopped");
        Assert.IsNotNull(stopMsg, "Expected a screenShare.stopped broadcast");
        Assert.AreEqual("channel-5", stopMsg.RootElement.GetProperty("roomName").GetString());
        channelMembership.Verify(cm => cm.Remove(42), Times.Once);
        mapping.Verify(m => m.RemoveSession(42), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_RevokesViewerOnlyParticipantWithoutShareStopped()
    {
        var bus = new Mock<IBrmbleEventBus>();
        var capturedMessages = new List<object>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>()))
            .Callback<object>(msg => capturedMessages.Add(msg))
            .Returns(Task.CompletedTask);

        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@alice:test", "Alice", 100L, "bee") }
        });

        var participantTracker = new LiveKitParticipantTracker();
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-5", "@alice:test", 100L, 42, LiveKitAccessMode.Subscribe, DateTimeOffset.UtcNow.AddMinutes(5)));

        var remover = new Mock<ILiveKitParticipantRemover>();
        remover.Setup(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>())).ReturnsAsync(true);

        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object, liveKitParticipantRemover: remover.Object, liveKitParticipantTracker: participantTracker);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        remover.Verify(r => r.RemoveParticipant("channel-5", "@alice:test"), Times.Once);
        Assert.AreEqual(0, participantTracker.GetSnapshot().Count);
        Assert.IsFalse(capturedMessages.Any(m => JsonSerializer.Serialize(m).Contains("screenShare.stopped")));
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_RetriesRevokedParticipantRemoval()
    {
        var bus = new Mock<IBrmbleEventBus>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>())).Returns(Task.CompletedTask);

        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@alice:test", "Alice", 100L, "bee") }
        });

        var participantTracker = new LiveKitParticipantTracker();
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-5", "@alice:test", 100L, 42, LiveKitAccessMode.Subscribe, DateTimeOffset.UtcNow.AddMinutes(5)));

        var remover = new Mock<ILiveKitParticipantRemover>();
        remover.SetupSequence(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>()))
            .ReturnsAsync(false)
            .ReturnsAsync(true);

        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object, liveKitParticipantRemover: remover.Object, liveKitRevocationRetryDelays: [TimeSpan.Zero], liveKitParticipantTracker: participantTracker);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        remover.Verify(r => r.RemoveParticipant("channel-5", "@alice:test"), Times.Exactly(2));
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_RevokesPublisherAndViewerRecords()
    {
        var bus = new Mock<IBrmbleEventBus>();
        var capturedMessages = new List<object>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>()))
            .Callback<object>(msg => capturedMessages.Add(msg))
            .Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@alice:test", "Alice", 100L, "bee") }
        });

        var tracker = new ScreenShareTracker();
        tracker.Start("channel-5", "Alice", 100L, "@alice:test");
        var participantTracker = new LiveKitParticipantTracker();
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-5", "@alice:test", 100L, 42, LiveKitAccessMode.Publish, DateTimeOffset.UtcNow.AddMinutes(5)));
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-9", "@alice:test", 100L, 42, LiveKitAccessMode.Subscribe, DateTimeOffset.UtcNow.AddMinutes(5)));

        var remover = new Mock<ILiveKitParticipantRemover>();
        remover.Setup(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>())).ReturnsAsync(true);
        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object, screenShareTracker: tracker, liveKitParticipantRemover: remover.Object, liveKitParticipantTracker: participantTracker);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        remover.Verify(r => r.RemoveParticipant("channel-5", "@alice:test"), Times.Once);
        remover.Verify(r => r.RemoveParticipant("channel-9", "@alice:test"), Times.Once);
        Assert.IsNull(tracker.GetActive("channel-5"));
        Assert.AreEqual(0, participantTracker.GetSnapshot().Count);
        Assert.IsTrue(capturedMessages.Any(m => JsonSerializer.Serialize(m).Contains("screenShare.stopped")));
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_RemovesAuthStateBeforeRevokingParticipants()
    {
        var order = new List<string>();
        var bus = new Mock<IBrmbleEventBus>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>())).Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@alice:test", "Alice", 100L, "bee") }
        });
        mapping.Setup(m => m.RemoveSession(42)).Callback(() => order.Add("remove-session"));
        var channelMembership = new Mock<IChannelMembershipService>();
        channelMembership.Setup(cm => cm.Remove(42)).Callback(() => order.Add("remove-channel"));
        var participantTracker = new LiveKitParticipantTracker();
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-5", "@alice:test", 100L, 42, LiveKitAccessMode.Subscribe, DateTimeOffset.UtcNow.AddMinutes(5)));

        var remover = new Mock<ILiveKitParticipantRemover>();
        remover.Setup(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>()))
            .Callback(() => order.Add("remove-participant"))
            .ReturnsAsync(true);
        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object, channelMembership: channelMembership.Object, liveKitParticipantRemover: remover.Object, liveKitParticipantTracker: participantTracker);

        await callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));

        CollectionAssert.AreEqual(new[] { "remove-session", "remove-channel", "remove-participant" }, order);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_DispatchesPaintWithoutBlockingPresenceRemoval()
    {
        var order = new List<string>();
        var paintObserved = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var paint = new Mock<IPaintParticipationLifecycle>();
        paint.Setup(service => service.HandleSessionDisconnectedAsync(42))
            .Callback(() => { order.Add("paint"); paintObserved.SetResult(); })
            .Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(service => service.GetSnapshot()).Returns(
            new Dictionary<int, SessionMapping>
            {
                [42] = new SessionMapping(
                    "@alice:test",
                    "Alice",
                    100L,
                    "bee"),
            });
        mapping.Setup(service => service.RemoveSession(42))
            .Callback(() => order.Add("mapping"));
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(service => service.Remove(42))
            .Callback(() => order.Add("channel"));
        var bus = new Mock<IBrmbleEventBus>();
        bus.Setup(service => service.BroadcastAsync(It.IsAny<object>()))
            .Returns(Task.CompletedTask);
        var callback = CreateCallback(
            [],
            mapping: mapping.Object,
            bus: bus.Object,
            channelMembership: membership.Object,
            paintParticipation: paint);

        await callback.DispatchUserDisconnected(
            new MumbleUser("Alice", "abc", 42));
        await paintObserved.Task.WaitAsync(TimeSpan.FromSeconds(1));

        CollectionAssert.Contains(order, "paint");
        CollectionAssert.Contains(order, "mapping");
        CollectionAssert.Contains(order, "channel");
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_DoesNotWaitForPaintParticipationFanOut()
    {
        var pendingPaint = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var paint = new Mock<IPaintParticipationLifecycle>();
        paint.Setup(service => service.HandleSessionDisconnectedAsync(42)).Returns(pendingPaint.Task);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(service => service.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            [42] = new SessionMapping("@alice:test", "Alice", 100L, "bee"),
        });
        mapping.Setup(service => service.RemoveSession(42));
        var callback = CreateCallback([], mapping: mapping.Object, paintParticipation: paint);

        var dispatch = callback.DispatchUserDisconnected(new MumbleUser("Alice", "abc", 42));
        Assert.AreSame(dispatch, await Task.WhenAny(dispatch, Task.Delay(TimeSpan.FromSeconds(1))));
        mapping.Verify(service => service.RemoveSession(42), Times.Once);

        pendingPaint.SetResult();
        await dispatch;
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_RevokesPaintOnlyForRealChannelChange()
    {
        // Paint participation is dispatched fire-and-forget (DispatchPaintParticipation wraps it
        // in Task.Run), so it has not necessarily run by the time DispatchUserStateChanged
        // returns. Signal from the stub and wait for it rather than racing the scheduler — the
        // sibling fan-out test does the same thing for the same reason.
        var paintCalled = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var paint = new Mock<IPaintParticipationLifecycle>();
        paint.Setup(service =>
                service.HandleSessionChannelChangedAsync(42, 5, 10))
            .Returns(() =>
            {
                paintCalled.TrySetResult();
                return Task.CompletedTask;
            });
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(service => service.TryGetChannel(42, out It.Ref<int>.IsAny))
            .Returns((int _, out int channelId) =>
            {
                channelId = 5;
                return true;
            });
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(service => service.GetSnapshot())
            .Returns(new Dictionary<int, SessionMapping>());
        var callback = CreateCallback(
            [],
            mapping: mapping.Object,
            channelMembership: membership.Object,
            paintParticipation: paint);

        await callback.DispatchUserStateChanged(
            new MumbleUser("Alice", "abc", 42),
            10);

        Assert.AreSame(paintCalled.Task,
            await Task.WhenAny(paintCalled.Task, Task.Delay(TimeSpan.FromSeconds(5))),
            "paint participation was never dispatched");
        paint.Verify(service =>
            service.HandleSessionChannelChangedAsync(42, 5, 10),
            Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_DoesNotWaitForPaintParticipationFanOut()
    {
        var pendingPaint = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var paint = new Mock<IPaintParticipationLifecycle>();
        paint.Setup(service => service.HandleSessionChannelChangedAsync(42, 5, 10)).Returns(pendingPaint.Task);
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(service => service.TryGetChannel(42, out It.Ref<int>.IsAny))
            .Returns((int _, out int channelId) => { channelId = 5; return true; });
        membership.Setup(service => service.Update(42, 10));
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(service => service.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
        var callback = CreateCallback([], mapping: mapping.Object, channelMembership: membership.Object, paintParticipation: paint);

        var dispatch = callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 10);
        Assert.AreSame(dispatch, await Task.WhenAny(dispatch, Task.Delay(TimeSpan.FromSeconds(1))));
        membership.Verify(service => service.Update(42, 10), Times.Once);

        pendingPaint.SetResult();
        await dispatch;
    }

    [TestMethod]
    public async Task DispatchUserConnected_DoesNotActivatePaint()
    {
        var paint = new Mock<IPaintParticipationLifecycle>();
        var callback = CreateCallback(
            [],
            paintParticipation: paint);

        await callback.DispatchUserConnected(
            new MumbleUser("Alice", "abc", 42),
            initialChannelId: 5);

        paint.VerifyNoOtherCalls();
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_RevokesOldRoomParticipantAndKeepsNewRoomParticipant()
    {
        var bus = new Mock<IBrmbleEventBus>();
        bus.Setup(b => b.BroadcastAsync(It.IsAny<object>())).Returns(Task.CompletedTask);
        var channelMembership = new Mock<IChannelMembershipService>();
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>
        {
            { 42, new SessionMapping("@alice:test", "Alice", 100L, "bee") }
        });

        var screenShareTracker = new ScreenShareTracker();
        screenShareTracker.Start("channel-5", "Alice", 100L, "@alice:test");
        var participantTracker = new LiveKitParticipantTracker();
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-5", "@alice:test", 100L, 42, LiveKitAccessMode.Publish, DateTimeOffset.UtcNow.AddMinutes(5)));
        participantTracker.Upsert(new LiveKitParticipantRecord("channel-10", "@alice:test", 100L, 42, LiveKitAccessMode.Subscribe, DateTimeOffset.UtcNow.AddMinutes(5)));

        var remover = new Mock<ILiveKitParticipantRemover>();
        remover.Setup(r => r.RemoveParticipant(It.IsAny<string>(), It.IsAny<string>())).ReturnsAsync(true);
        var callback = CreateCallback([], mapping: mapping.Object, bus: bus.Object, channelMembership: channelMembership.Object, screenShareTracker: screenShareTracker, liveKitParticipantRemover: remover.Object, liveKitParticipantTracker: participantTracker);

        await callback.DispatchUserStateChanged(new MumbleUser("Alice", "abc", 42), 10);

        remover.Verify(r => r.RemoveParticipant("channel-5", "@alice:test"), Times.Once);
        remover.Verify(r => r.RemoveParticipant("channel-10", "@alice:test"), Times.Never);
        Assert.IsNull(screenShareTracker.GetActive("channel-5"));
        Assert.AreEqual("channel-10", participantTracker.GetSnapshot().Single().RoomName);
    }

    // --- Spectator lifecycle invalidation ---

    [TestMethod]
    public async Task DispatchUserStateChanged_DropsSpectatorSubscriptionBeforeMembershipUpdate()
    {
        // Pins the spec-mandated order. It does NOT pin a correctness property: the lifecycle
        // never reads membership — this test's own mock is proof — so inverting the order
        // would still drop the subscription, and would in fact close a race. See the
        // authoritative note at the call site in MumbleServerCallback.DispatchUserStateChanged
        // before changing either the order or this test.
        var order = new List<string>();
        var spectators = new Mock<ISpectatorLifecycle>();
        spectators.Setup(x => x.HandleChannelChangedAsync(It.IsAny<long>(), It.IsAny<int>()))
            .Callback(() => order.Add("spectators")).Returns(Task.CompletedTask);
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(x => x.Update(It.IsAny<int>(), It.IsAny<int>()))
            .Callback(() => order.Add("membership"));
        var callback = CreateCallback([], channelMembership: membership.Object, spectators: spectators.Object);

        await callback.DispatchUserStateChanged(new MumbleUser("Qy", "abc", 30), 8);

        spectators.Verify(x => x.HandleChannelChangedAsync(30, 8), Times.Once);
        CollectionAssert.AreEqual(new[] { "spectators", "membership" }, order);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_DropsSpectatorSubscriptionBeforeDestructiveCleanup()
    {
        var order = new List<string>();
        var spectators = new Mock<ISpectatorLifecycle>();
        spectators.Setup(x => x.HandlePresenceLostAsync(30, SpectatorCloseReason.Disconnected))
            .Callback(() => order.Add("spectators")).Returns(Task.CompletedTask);
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
        mapping.Setup(m => m.RemoveSession(30)).Callback(() => order.Add("mapping"));
        var membership = new Mock<IChannelMembershipService>();
        membership.Setup(m => m.Remove(30)).Callback(() => order.Add("membership"));
        var callback = CreateCallback([], mapping: mapping.Object,
            channelMembership: membership.Object, spectators: spectators.Object);

        await callback.DispatchUserDisconnected(new MumbleUser("Qy", "abc", 30));

        spectators.Verify(x => x.HandlePresenceLostAsync(30, SpectatorCloseReason.Disconnected), Times.Once);
        CollectionAssert.AreEqual(new[] { "spectators", "mapping", "membership" }, order);
    }

    [TestMethod]
    public async Task DispatchChannelRemoved_DropsEverySpectatorInThatChannel()
    {
        var spectators = new Mock<ISpectatorLifecycle>();
        var callback = CreateCallback([], spectators: spectators.Object);

        await callback.DispatchChannelRemoved(new MumbleChannel(7, "General"));

        spectators.Verify(x => x.HandleChannelRemovedAsync(7), Times.Once);
    }

    [TestMethod]
    public async Task DispatchChannelRemoved_SpectatorLifecycleFailureDoesNotBreakDispatch()
    {
        // Spectator teardown is best-effort: a failed drop leaves a subscription that the
        // next teardown or an explicit unsubscribe clears, and must never take a Mumble
        // dispatch down with it.
        var handler = new Mock<IMumbleEventHandler>();
        handler.Setup(x => x.OnChannelRemoved(It.IsAny<MumbleChannel>())).Returns(Task.CompletedTask);
        var spectators = new Mock<ISpectatorLifecycle>();
        spectators.Setup(x => x.HandleChannelRemovedAsync(It.IsAny<int>()))
            .ThrowsAsync(new InvalidOperationException("boom"));
        var callback = CreateCallback([handler.Object], spectators: spectators.Object);

        await callback.DispatchChannelRemoved(new MumbleChannel(7, "General"));

        handler.Verify(x => x.OnChannelRemoved(It.IsAny<MumbleChannel>()), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserStateChanged_SpectatorLifecycleFailureStillUpdatesMembership()
    {
        var membership = new Mock<IChannelMembershipService>();
        var spectators = new Mock<ISpectatorLifecycle>();
        spectators.Setup(x => x.HandleChannelChangedAsync(It.IsAny<long>(), It.IsAny<int>()))
            .ThrowsAsync(new InvalidOperationException("boom"));
        var callback = CreateCallback([], channelMembership: membership.Object, spectators: spectators.Object);

        await callback.DispatchUserStateChanged(new MumbleUser("Qy", "abc", 30), 8);

        membership.Verify(x => x.Update(30, 8), Times.Once);
    }

    [TestMethod]
    public async Task DispatchUserDisconnected_SpectatorLifecycleFailureStillCleansUp()
    {
        var mapping = new Mock<ISessionMappingService>();
        mapping.Setup(m => m.GetSnapshot()).Returns(new Dictionary<int, SessionMapping>());
        var membership = new Mock<IChannelMembershipService>();
        var spectators = new Mock<ISpectatorLifecycle>();
        spectators.Setup(x => x.HandlePresenceLostAsync(It.IsAny<long>(), It.IsAny<SpectatorCloseReason>()))
            .ThrowsAsync(new InvalidOperationException("boom"));
        var callback = CreateCallback([], mapping: mapping.Object,
            channelMembership: membership.Object, spectators: spectators.Object);

        await callback.DispatchUserDisconnected(new MumbleUser("Qy", "abc", 30));

        mapping.Verify(m => m.RemoveSession(30), Times.Once);
        membership.Verify(m => m.Remove(30), Times.Once);
    }
}
