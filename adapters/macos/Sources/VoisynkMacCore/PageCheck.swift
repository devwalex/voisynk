/// The page a reading's element belongs to, from its roles, itself first, then each ancestor: the nearest web area (a
/// browser tab's page, or a frame in it), else the element itself. The session checks the page only when it's a web
/// area: outside browsers, some native apps answer "what's here" with a sibling view, which would hide the highlight.
public func pageIndex(roles: [String]) -> Int {
    roles.firstIndex(of: "AXWebArea") ?? 0
}

/// Whether what the app has at the spoken word belongs to the reading's `page`: the page is among the element there
/// and its ancestors (`hitChain`, itself first), or that element is among the page's ancestors (`pageChain`, the page
/// first), as when the app answers with a container (a group, a scroll area, the window). On another tab the element
/// there is inside another page, which is neither.
public func isOnPage<Element>(_ page: Element, pageChain: [Element], hitChain: [Element],
                              same: (Element, Element) -> Bool) -> Bool {
    hitChain.contains { same($0, page) } || pageChain.contains { ancestor in same(ancestor, hitChain[0]) }
}

/// What an app answers when asked for an element's parent.
public enum ParentAnswer<Element> {
    case parent(Element)
    /// No parent: the element is the top (the app).
    case top
    /// An error other than "no parent" (the app didn't answer in time, couldn't complete): nothing is known.
    case noAnswer
}

/// An element and its ancestors, itself first, and whether the chain is whole: it reached the top, or the element
/// `stopsAt` says is far enough (included). Not whole when an ask got no answer, or the chain was cut at `limit` (a
/// page's tree is deep, but not that deep).
public func climb<Element>(from element: Element, limit: Int = 80, stopsAt: (Element) -> Bool = { _ in false },
                           parent: (Element) -> ParentAnswer<Element>) -> (chain: [Element], complete: Bool) {
    var chain = [element]
    while true {
        let last = chain[chain.count - 1]
        if stopsAt(last) { return (chain, true) }
        guard chain.count < limit else { return (chain, false) }
        switch parent(last) {
        case let .parent(next): chain.append(next)
        case .top: return (chain, true)
        case .noAnswer: return (chain, false)
        }
    }
}
