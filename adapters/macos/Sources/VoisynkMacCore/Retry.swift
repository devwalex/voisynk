import Foundation

// When a session whose words weren't placed at its start tries again (Chrome may build its tree only some time after
// the first ask).

/// What a session does on a tick of trying again.
public enum RetryStep: Equatable {
    /// Nothing this tick.
    case wait
    /// Try once more to place the words.
    case tryNow
    /// Give up, saying why; nothing follows.
    case stop(reason: String)
}

/// Trying again for `duration` from `start`, at most once `every` seconds, while the app stays in front. Voisynk in
/// front (its panel showing) only waits: it hands the front back. Another app in front, or the time up, stops it.
public struct RetryPlan {
    private let until: Date
    private let every: TimeInterval
    private let duration: TimeInterval
    private var last: Date
    private var stopped = false

    public init(start: Date, for duration: TimeInterval, every: TimeInterval) {
        until = start.addingTimeInterval(duration)
        self.every = every
        self.duration = duration
        last = start
    }

    /// The step for a tick at `now`. After a stop, only `.wait`.
    public mutating func next(now: Date, appInFront: Bool, voisynkInFront: Bool) -> RetryStep {
        guard !stopped, now.timeIntervalSince(last) >= every else { return .wait }
        if !appInFront, !voisynkInFront {
            stopped = true
            return .stop(reason: "the app was left; stopped trying again")
        }
        if now >= until {
            stopped = true
            return .stop(reason: "tried again for \(Int(duration)) s, still not placed")
        }
        last = now
        return appInFront ? .tryNow : .wait
    }
}
