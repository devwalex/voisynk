import AppKit

/// The C key's position on QWERTY, posted when the keyboard layout can't say which key types "c".
public let qwertyC: UInt16 = 8

/// The key that types "c" with ⌘ held, from what each key types with ⌘ held: on Dvorak it's another key, and
/// layouts such as "Dvorak – QWERTY ⌘" switch to QWERTY under ⌘. The lowest such key, or QWERTY's C when none does.
public func copyKey(typing typed: [UInt16: String]) -> UInt16 {
    typed.filter { $0.value == "c" }.keys.min() ?? qwertyC
}

/// Code editors that copy the whole current line when nothing is selected: VS Code, VS Code Insiders, Cursor and
/// VSCodium by their bundle identifiers, and every JetBrains IDE.
public func copiesTheLineWithoutASelection(_ bundleID: String?) -> Bool {
    guard let bundleID else { return false }
    let editors: Set<String> = [
        "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.todesktop.230313mzl4w4u92", "com.vscodium",
    ]
    return editors.contains(bundleID) || bundleID.hasPrefix("com.jetbrains.")
}

/// Whether to copy the selection. `selected` is Accessibility's selected text, nil when it didn't answer. Not in a
/// code editor whose Accessibility reports an empty selection, as its copy would be the whole line; when
/// Accessibility didn't answer there, it copies, as the selection can't be known otherwise.
public func shouldCopy(app bundleID: String?, selected: String?) -> Bool {
    !(selected == "" && copiesTheLineWithoutASelection(bundleID))
}

/// How long to wait for the app's copy. Short when Accessibility saw nothing selected (the copy may never come);
/// otherwise long, also when Accessibility didn't answer: a copy landing after the wait would replace the person's
/// clipboard for good, as nothing would put it back.
public func copyWait(selected: String?) -> TimeInterval {
    selected == "" ? 0.5 : 1.5
}

/// How a password manager marks a copied password (nspasteboard.org).
public let concealedType = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
/// How a clipboard-history app is told not to record an entry (nspasteboard.org).
public let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")

/// What to put back on the clipboard after the copy: what was there, marked temporary so a clipboard-history app
/// doesn't record it again as a new entry. Nothing when it held a password: a password manager clears it only if
/// nothing touched the clipboard since, so putting it back would keep it there.
public func putBack(_ saved: PasteboardSnapshot) -> PasteboardSnapshot {
    if saved.contains(where: { item in item.contains { $0.0 == concealedType } }) { return [] }
    return saved.map { item in item.contains { $0.0 == transientType } ? item : item + [(transientType, Data())] }
}
