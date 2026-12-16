/// The page a reading's element belongs to, from its roles, itself first, then each ancestor: the nearest web area (a
/// browser tab's page, or a frame in it), else the element itself.
public func pageIndex(roles: [String]) -> Int {
    roles.firstIndex(of: "AXWebArea") ?? 0
}

/// Whether what the app has at the spoken word belongs to the reading's `page`: the page is among the element there
/// and its ancestors (`hitChain`, itself first). On another tab the element there is another page's.
public func isOnPage<Element>(_ page: Element, hitChain: [Element], same: (Element, Element) -> Bool) -> Bool {
    hitChain.contains { same($0, page) }
}
