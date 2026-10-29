import Foundation

/// Tells the highlight session when the text is lost though its element still exists: the app not answering for
/// `limit` (it hung), or the spoken word matched but given no rectangle for `limit` (the page re-rendered, so the
/// elements found at the start no longer give positions).
public struct LossWatch {
    public let limit: TimeInterval
    private var notAnsweringSince: Date?
    private var withoutRectangleSince: Date?

    public init(limit: TimeInterval) {
        self.limit = limit
    }

    /// Note how the app answered at `now`; the reason when that makes the text lost.
    public mutating func check(answering: Bool, wordWithoutRectangle: Bool, now: Date) -> String? {
        notAnsweringSince = answering ? nil : (notAnsweringSince ?? now)
        withoutRectangleSince = wordWithoutRectangle ? (withoutRectangleSince ?? now) : nil
        if let since = notAnsweringSince, now.timeIntervalSince(since) >= limit { return "the app stopped answering" }
        if let since = withoutRectangleSince, now.timeIntervalSince(since) >= limit {
            return "the app no longer gives the word's position"
        }
        return nil
    }
}
