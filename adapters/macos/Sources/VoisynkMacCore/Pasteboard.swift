import AppKit

/// Every item on a pasteboard, each as its (type, data) pairs.
public typealias PasteboardSnapshot = [[(NSPasteboard.PasteboardType, Data)]]

/// Everything on `pasteboard` now: all items, all types, the raw data of each.
public func snapshot(_ pasteboard: NSPasteboard) -> PasteboardSnapshot {
    (pasteboard.pasteboardItems ?? []).map { item in
        item.types.compactMap { type in item.data(forType: type).map { (type, $0) } }
    }
}

/// Put `saved` back on `pasteboard` exactly as it was; an empty snapshot leaves the pasteboard empty.
public func restore(_ saved: PasteboardSnapshot, to pasteboard: NSPasteboard) {
    pasteboard.clearContents()
    let restored = saved.map { pairs -> NSPasteboardItem in
        let item = NSPasteboardItem()
        for (type, data) in pairs { item.setData(data, forType: type) }
        return item
    }
    if !restored.isEmpty { pasteboard.writeObjects(restored) }
}
