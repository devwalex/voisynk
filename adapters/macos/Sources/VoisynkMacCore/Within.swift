import Foundation

/// Runs `work` on a thread of its own and waits for it at most `seconds`: its result, or nil if it hasn't finished. A
/// `work` that never returns is left running (Vision's perform can't be interrupted); a one-shot helper exits after
/// answering, which ends it.
public func within<T>(_ seconds: TimeInterval, _ work: @escaping @Sendable () throws -> T) -> Result<T, Error>? {
    let box = ResultBox<T>()
    let done = DispatchSemaphore(value: 0)
    let thread = Thread {
        box.set(Result { try work() })
        done.signal()
    }
    // Vision's own work runs on deeper stacks than a bare thread gets by default.
    thread.stackSize = 8 << 20
    thread.start()
    guard done.wait(timeout: .now() + seconds) == .success else { return nil }
    return box.value
}

/// Where the worker thread leaves its answer for the waiting caller. The lock makes the one write and the later read
/// safe, which the compiler can't see, hence `@unchecked`.
private final class ResultBox<T>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Result<T, Error>?

    func set(_ result: Result<T, Error>) {
        lock.lock()
        stored = result
        lock.unlock()
    }

    var value: Result<T, Error>? {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }
}
