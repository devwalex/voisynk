import AppKit
import ApplicationServices
import VoisynkMacCore

/// Ask each Chromium browser that comes to the front for its focused element, once per running copy, so it builds the
/// Accessibility tree before the first reading. Nothing is read or set. Runs until its input closes (Voisynk quitting).
@MainActor
func runWakeBrowsers() throws -> Never {
    signal(SIGPIPE, SIG_IGN)
    let list = WakeBox()

    let wake: @MainActor @Sendable (NSRunningApplication) -> Void = { app in
        // Without Accessibility there's nothing to ask: the browser isn't marked, so the next time it's tried again.
        guard AXIsProcessTrusted(),
            list.value.shouldWake(bundle: app.bundleIdentifier, pid: app.processIdentifier)
        else { return }
        let started = Date()
        let element = AXUIElementCreateApplication(app.processIdentifier)
        _ = focusedElement(of: element)  // the ask that makes Chromium build its tree; nothing is read
        _ = elementAttribute(element, "AXFocusedWindow")
        print(#"{"woke":"\#(app.bundleIdentifier ?? "")","seconds":\#(String(format: "%.2f", Date().timeIntervalSince(started)))}"#)
        fflush(stdout)
    }

    if let front = NSWorkspace.shared.frontmostApplication { wake(front) }
    // No queue: AppKit posts workspace notifications on the main thread, and the block runs where it's posted.
    let observer = NSWorkspace.shared.notificationCenter.addObserver(
        forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: nil
    ) { note in
        guard let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        let pid = app.processIdentifier
        MainActor.assumeIsolated {
            if let app = NSRunningApplication(processIdentifier: pid) { wake(app) }
        }
    }
    // Input closing (Voisynk gone) ends it.
    let reader = Thread {
        while readLine() != nil {}
        exit(0)
    }
    reader.start()
    withExtendedLifetime(observer) { () -> Never in
        while true { RunLoop.main.run(until: .distantFuture) }
    }
}

/// The browsers already asked, kept where the notification's closure and the first ask both reach it.
@MainActor
private final class WakeBox {
    var value = WakeList()
}
