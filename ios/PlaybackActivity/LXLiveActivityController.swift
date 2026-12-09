import ActivityKit
import Foundation
import MediaPlayer
import UIKit
import WidgetKit

// Called only from the main queue by NowPlayingModule; the audio engine remains the
// sole owner of AVAudioSession and MPRemoteCommandCenter.
@MainActor
@objc(LXLiveActivityController)
public final class LXLiveActivityController: NSObject {
    @objc public static let shared = LXLiveActivityController()
    private var storedSession: AnyObject?

    @available(iOS 16.2, *)
    private var session: PlaybackActivitySession {
        if let existing = storedSession as? PlaybackActivitySession { return existing }
        let created = PlaybackActivitySession()
        storedSession = created
        return created
    }

    @objc public func start() {
        if #available(iOS 16.2, *) { session.setEnabled(false) }
    }

    @objc(updateWithNowPlayingInfo:isPlaying:isStopped:)
    public func update(nowPlayingInfo: NSDictionary?, isPlaying: Bool, isStopped: Bool) {
        guard #available(iOS 16.2, *) else { return }
        let title = nowPlayingInfo?[MPMediaItemPropertyTitle] as? String ?? ""
        let subtitle = nowPlayingInfo?[MPMediaItemPropertyArtist] as? String ?? ""
        session.submit(title: title, subtitle: subtitle, isPlaying: isPlaying, isStopped: isStopped)
    }

    @objc public func beginPlaybackTransition() {
        if #available(iOS 16.2, *) { session.beginPlaybackTransition() }
    }

    @objc public func endPlaybackTransition(_ completed: Bool) {
        if #available(iOS 16.2, *) { session.endPlaybackTransition(completed) }
    }

    @objc public func clearPlayback() {
        if #available(iOS 16.2, *) { session.clearPlayback() }
    }

    @objc public func stopPlayback() {
        if #available(iOS 16.2, *) { session.stopPlayback() }
    }

    @objc public func setEnabled(_ enabled: Bool) {
        if #available(iOS 16.2, *) { session.setEnabled(enabled) }
    }

    @objc public func isPlaybackUserActivity(_ userActivity: NSUserActivity) -> Bool {
        if #available(iOS 16.2, *) { return userActivity.activityType == NSUserActivityTypeLiveActivity }
        return false
    }

    @objc public func diagnostics() -> NSDictionary {
        if #available(iOS 16.2, *) { return session.diagnostics() }
        return ["supported": false, "status": "requires-iOS-16.2"]
    }
}

@available(iOS 16.2, *)
@MainActor
private final class PlaybackActivitySession {
    typealias State = LXPlaybackActivityAttributes.ContentState
    typealias PlaybackActivity = Activity<LXPlaybackActivityAttributes>

    private var transitionDepth = 0
    private var awaitingTransitionState = false
    private var enabled = false
    private var desiredState: State?
    private var revision = 0
    private var worker: Task<Void, Never>?
    private var stateObserver: Task<Void, Never>?
    private var foregroundObserver: NSObjectProtocol?
    private var observedID: String?
    private var publishedID: String?
    private var publishedState: State?
    private var dismissedByUser = false
    private var startFailed = false
    private var status = "disabled"
    private var lastError = ""

    init() {
        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.startFailed = false
                self?.schedule()
            }
        }
    }

    func setEnabled(_ value: Bool) {
        if enabled != value {
            dismissedByUser = false
            startFailed = false
            lastError = ""
        }
        enabled = value
        schedule()
    }

    // Engine replacement briefly clears Now Playing. Keep the activity alive
    // until metadata and a stable play/pause state arrive; an explicit user stop
    // always ends it, including while a replacement is in flight.
    func beginPlaybackTransition() {
        transitionDepth += 1
        awaitingTransitionState = true
    }

    func endPlaybackTransition(_ completed: Bool) {
        transitionDepth = max(0, transitionDepth - 1)
        if !completed && transitionDepth == 0 { stopPlayback() }
    }

    func clearPlayback() {
        if transitionDepth == 0 { stopPlayback() }
    }

    func stopPlayback() {
        awaitingTransitionState = false
        desiredState = nil
        dismissedByUser = false
        startFailed = false
        schedule()
    }

    func submit(title: String, subtitle: String, isPlaying: Bool, isStopped: Bool) {
        let title = bounded(title.trimmingCharacters(in: .whitespacesAndNewlines), maxUTF8Bytes: 640)
        if isStopped || title.isEmpty {
            if transitionDepth > 0 || awaitingTransitionState {
                awaitingTransitionState = true
                return
            }
            desiredState = nil
            dismissedByUser = false
            startFailed = false
        } else {
            awaitingTransitionState = false
            // Bounded strings keep ActivityKit's content well below its 4 KB limit.
            desiredState = State(title: title, subtitle: bounded(subtitle, maxUTF8Bytes: 800), isPlaying: isPlaying)
        }
        schedule()
    }

    func diagnostics() -> NSDictionary {
        [
            "supported": true,
            "enabled": enabled,
            "systemAllowsActivities": ActivityAuthorizationInfo().areActivitiesEnabled,
            "activeCount": activeActivities.count,
            "engineTransitionDepth": transitionDepth,
            "awaitingEngineState": awaitingTransitionState,
            "status": status,
            "lastError": lastError,
        ]
    }

    // Bound UTF-8 bytes, including long emoji clusters. Even JSON escaping of
    // control characters stays under ActivityKit's 4 KB static + dynamic limit.
    private func bounded(_ value: String, maxUTF8Bytes: Int) -> String {
        let printable = value.components(separatedBy: .controlCharacters).joined()
        return String(decoding: printable.utf8.prefix(maxUTF8Bytes), as: UTF8.self)
    }

    private var activeActivities: [PlaybackActivity] {
        PlaybackActivity.activities.filter { $0.activityState == .active || $0.activityState == .stale }
    }

    private func schedule() {
        revision += 1
        guard worker == nil else { return }
        worker = Task { @MainActor [weak self] in
            guard let self else { return }
            await self.drain()
            self.worker = nil
        }
    }

    // One worker serializes request/update/end. A stop, reset, toggle or track
    // change received across an await is processed before the worker can finish.
    private func drain() async {
        while true {
            let applyingRevision = revision
            if !enabled || desiredState == nil {
                stateObserver?.cancel()
                stateObserver = nil
                observedID = nil
                for activity in activeActivities {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                publishedID = nil
                publishedState = nil
                status = enabled ? "idle" : "disabled"
            } else if let state = desiredState {
                let activities = activeActivities
                if let activity = activities.first {
                    observe(activity)
                    if publishedID != activity.id || publishedState != state {
                        await activity.update(ActivityContent(state: state, staleDate: nil))
                        publishedID = activity.id
                        publishedState = state
                    }
                    for duplicate in activities.dropFirst() {
                        await duplicate.end(nil, dismissalPolicy: .immediate)
                    }
                    status = state.isPlaying ? "active-playing" : "active-paused"
                } else if !ActivityAuthorizationInfo().areActivitiesEnabled {
                    status = "system-disabled"
                } else if dismissedByUser {
                    status = "dismissed-by-user"
                } else if !state.isPlaying {
                    status = "waiting-for-playback"
                } else if UIApplication.shared.applicationState != .active {
                    // On iOS 18, local requests are made in the foreground. A
                    // background track change updates an existing activity only.
                    status = "waiting-for-foreground"
                } else if !startFailed {
                    do {
                        let activity = try PlaybackActivity.request(
                            attributes: LXPlaybackActivityAttributes(appName: "LX-Y Music"),
                            content: ActivityContent(state: state, staleDate: nil),
                            pushType: nil
                        )
                        publishedID = activity.id
                        publishedState = state
                        observe(activity)
                        status = "active-playing"
                        lastError = ""
                    } catch {
                        startFailed = true
                        status = "request-failed"
                        lastError = error.localizedDescription
                    }
                }
            }
            if applyingRevision == revision { return }
        }
    }

    private func observe(_ activity: PlaybackActivity) {
        guard observedID != activity.id else { return }
        stateObserver?.cancel()
        observedID = activity.id
        stateObserver = Task { @MainActor [weak self] in
            for await state in activity.activityStateUpdates {
                guard !Task.isCancelled, let self, self.observedID == activity.id else { return }
                if state == .dismissed || state == .ended {
                    self.dismissedByUser = true
                    self.schedule()
                    return
                }
            }
        }
    }
}
