/// Chromium browsers, which build the Accessibility tree the highlight needs only once an app asks for it.
public let chromiumBrowsers: Set<String> = [
    "com.google.Chrome", "com.google.Chrome.beta", "com.google.Chrome.dev", "com.google.Chrome.canary",
    "org.chromium.Chromium", "com.microsoft.edgemac", "com.microsoft.edgemac.Beta", "com.microsoft.edgemac.Dev",
    "com.microsoft.edgemac.Canary", "com.brave.Browser", "company.thebrowser.Browser", "com.vivaldi.Vivaldi",
    "com.operasoftware.Opera",
]

/// Which browsers to ask early: each running copy (process) of a Chromium browser, once.
public struct WakeList {
    private var woken: Set<Int32> = []

    public init() {}

    public mutating func shouldWake(bundle: String?, pid: Int32) -> Bool {
        guard let bundle, chromiumBrowsers.contains(bundle), !woken.contains(pid) else { return false }
        woken.insert(pid)
        return true
    }
}
