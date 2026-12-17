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
