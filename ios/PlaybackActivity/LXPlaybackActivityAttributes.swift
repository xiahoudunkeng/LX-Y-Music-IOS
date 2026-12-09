import ActivityKit
import Foundation

@available(iOS 16.2, *)
struct LXPlaybackActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let title: String
        let subtitle: String
        let isPlaying: Bool
    }

    let appName: String
}
