import AppKit
import os
import VoisynkMacCore

/// How long an ⌥-click waits for the session to say whether it's on a word; past that it goes on to the app.
let clickWait: TimeInterval = 0.5

/// Watches the mouse for ⌥-clicks, through an event tap on a thread of its own, so the rest of the mouse never waits
/// on the session's main thread (a hung app can hold it for a second). An ⌥-click asks `onClick`, on the main thread,
/// with its point (Accessibility's space); a click it takes never reaches the app, nor do its drags and its release.
final class ClickWatch: @unchecked Sendable {
    private let onClick: @MainActor @Sendable (CGPoint) -> Bool
    /// Set before the thread starts, then only read.
    private var tap: CFMachPort?
    /// Taking a click: its drags and its release are taken too. Only the tap's thread uses it.
    private var taking = false

    private init(onClick: @escaping @MainActor @Sendable (CGPoint) -> Bool) {
        self.onClick = onClick
    }

    /// Start watching; nil when macOS won't let the session see clicks.
    static func start(onClick: @escaping @MainActor @Sendable (CGPoint) -> Bool) -> ClickWatch? {
        let watch = ClickWatch(onClick: onClick)
        let events: [CGEventType] = [.leftMouseDown, .leftMouseDragged, .leftMouseUp]
        let mask = events.reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) }
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: mask,
            callback: { _, type, event, info in
                guard let info else { return Unmanaged.passUnretained(event) }
                let watch = Unmanaged<ClickWatch>.fromOpaque(info).takeUnretainedValue()
                return watch.passes(type, event) ? Unmanaged.passUnretained(event) : nil
            },
            userInfo: Unmanaged.passUnretained(watch).toOpaque())
        else { return nil }
        watch.tap = tap
        Thread {
            guard let tap = watch.tap else { return }
            CFRunLoopAddSource(CFRunLoopGetCurrent(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
            CFRunLoopRun()
        }.start()
        return watch
    }

    /// Whether the event goes on to the app.
    private func passes(_ type: CGEventType, _ event: CGEvent) -> Bool {
        switch type {
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        case .leftMouseDown:
            taking = isSeekClick(event.flags) && ask(at: event.location)
            return !taking
        case .leftMouseDragged:
            return !taking
        case .leftMouseUp:
            defer { taking = false }
            return !taking
        default:
            break
        }
        return true
    }

    /// `onClick`'s answer from the main thread, or false when it takes longer than `clickWait`.
    private func ask(at point: CGPoint) -> Bool {
        let answer = OSAllocatedUnfairLock(initialState: false)
        let done = DispatchSemaphore(value: 0)
        let onClick = onClick
        onMain {
            let taken = onClick(point)
            answer.withLock { $0 = taken }
            done.signal()
        }
        return done.wait(timeout: .now() + clickWait) == .success && answer.withLock { $0 }
    }

    func stop() {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
    }
}
