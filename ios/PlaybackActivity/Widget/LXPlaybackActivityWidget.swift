import ActivityKit
import SwiftUI
import WidgetKit

private let playbackURL = URL(string: "lxymusic://player/open")!

private struct PlaybackIcon: View {
    let isPlaying: Bool
    var body: some View {
        Image(systemName: isPlaying ? "waveform" : "pause.fill")
            .foregroundColor(.mint)
            .accessibilityLabel(isPlaying ? "正在播放" : "已暂停")
    }
}

private struct TrackSummary: View {
    let state: LXPlaybackActivityAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(state.title).font(.headline).lineLimit(1)
            if !state.subtitle.isEmpty {
                Text(state.subtitle).font(.subheadline).foregroundColor(.secondary).lineLimit(2)
            }
        }
    }
}

@main
struct LXPlaybackActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LXPlaybackActivityAttributes.self) { context in
            HStack(spacing: 14) {
                PlaybackIcon(isPlaying: context.state.isPlaying)
                    .font(.title2).frame(width: 36)
                TrackSummary(state: context.state)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption).foregroundColor(.secondary)
            }
            .padding(16)
            .activityBackgroundTint(Color(uiColor: .secondarySystemBackground))
            .activitySystemActionForegroundColor(Color.primary)
            .widgetURL(playbackURL)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PlaybackIcon(isPlaying: context.state.isPlaying).font(.title2)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.attributes.appName).font(.caption2).foregroundColor(.secondary)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 10) {
                        TrackSummary(state: context.state)
                        Link(destination: playbackURL) {
                            Label("打开播放页", systemImage: "arrow.up.forward.app")
                                .font(.caption).foregroundColor(.mint)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 6)
                }
            } compactLeading: {
                Image(systemName: "music.note").foregroundColor(.mint)
            } compactTrailing: {
                PlaybackIcon(isPlaying: context.state.isPlaying)
            } minimal: {
                PlaybackIcon(isPlaying: context.state.isPlaying)
            }
            .keylineTint(.mint)
            .widgetURL(playbackURL)
        }
    }
}
