//! The two global shortcuts: registered at launch, paused while Settings or setup records a new one, and which couldn't
//! be registered because another app has their keys (the menu, Settings and setup say so).

use std::collections::{BTreeMap, BTreeSet};

use crate::settings::{Action, Shortcuts};

/// Registers and unregisters global shortcuts: the global-shortcut plugin, or the tests' own.
pub trait Keys {
    fn register(&self, keys: &str) -> Result<(), String>;
    fn unregister(&self, keys: &str);
}

/// The shortcuts registered, with their keys, and those that couldn't be.
#[derive(Debug, Default)]
pub struct Registry {
    registered: BTreeMap<Action, String>,
    unavailable: BTreeSet<Action>,
}

impl Registry {
    /// Register every shortcut that isn't (at launch, and when Settings stops recording one); one that can't be is
    /// unavailable. The log's lines for those that just became unavailable: one already unavailable is tried again,
    /// but said once.
    pub fn register_all(&mut self, shortcuts: &Shortcuts, keys: &impl Keys) -> Vec<String> {
        let mut lines = Vec::new();
        for action in Action::BOTH {
            let wanted = shortcuts.keys(action);
            if self.registered.get(&action).map(String::as_str) == Some(wanted) {
                continue;
            }
            if let Some(old) = self.registered.remove(&action) {
                keys.unregister(&old);
            }
            match keys.register(wanted) {
                Ok(()) => {
                    self.registered.insert(action, wanted.to_string());
                    self.unavailable.remove(&action);
                }
                Err(err) => {
                    if self.unavailable.insert(action) {
                        lines.push(format!("Couldn't register the shortcut {wanted}: {err}"));
                    }
                }
            }
        }
        lines
    }

    /// Unregister both, so that Settings or setup can record them as keys (register_all brings them back).
    pub fn pause(&mut self, keys: &impl Keys) {
        for (_, old) in std::mem::take(&mut self.registered) {
            keys.unregister(&old);
        }
    }

    /// Change `action`'s shortcut to `new`: registered, it replaces the old one, which is unregistered, and isn't
    /// unavailable any more. Otherwise everything stays as it was, and the error says why.
    pub fn change(&mut self, action: Action, new: &str, keys: &impl Keys) -> Result<(), String> {
        keys.register(new)?;
        if let Some(old) = self.registered.insert(action, new.to_string()) {
            keys.unregister(&old);
        }
        self.unavailable.remove(&action);
        Ok(())
    }

    pub fn unavailable(&self) -> Vec<Action> {
        self.unavailable.iter().copied().collect()
    }
}

/// The menu item for `action`: its name and its shortcut, or the name saying the shortcut is unavailable, without one.
pub fn menu_item(action: Action, shortcuts: &Shortcuts, unavailable: &[Action]) -> (String, Option<String>) {
    let name = match action {
        Action::ReadSelection => "Read selection",
        Action::PickFromScreen => "Pick from screen",
    };
    if unavailable.contains(&action) {
        (format!("{name} — shortcut unavailable"), None)
    } else {
        (name.to_string(), Some(shortcuts.keys(action).to_string()))
    }
}

/// "Alt+Shift+Space" → "⌥⇧Space": a shortcut as the windows show it (accelerator.ts shortcutLabel).
pub fn label(keys: &str) -> String {
    let mut parts: Vec<&str> = keys.split('+').collect();
    let key = parts.pop().unwrap_or_default();
    let modifiers: String = parts
        .iter()
        .map(|part| match *part {
            "Control" => "⌃",
            "Alt" => "⌥",
            "Shift" => "⇧",
            "Command" | "CommandOrControl" => "⌘",
            other => other,
        })
        .collect();
    format!("{modifiers}{}", key_name(key))
}

/// A key as shown on screen: "BracketLeft" → "[", "ArrowUp" → "↑", "Numpad5" → "Keypad 5" (accelerator.ts keyName).
fn key_name(key: &str) -> String {
    let name = match key {
        "Backquote" => "`",
        "Minus" => "-",
        "Equal" => "=",
        "BracketLeft" => "[",
        "BracketRight" => "]",
        "Backslash" => "\\",
        "Semicolon" => ";",
        "Quote" => "'",
        "Comma" => ",",
        "Period" => ".",
        "Slash" => "/",
        "ArrowUp" => "↑",
        "ArrowDown" => "↓",
        "ArrowLeft" => "←",
        "ArrowRight" => "→",
        "Enter" => "↩",
        "Tab" => "⇥",
        "Backspace" => "⌫",
        "Delete" => "⌦",
        "Home" => "↖",
        "End" => "↘",
        "PageUp" => "⇞",
        "PageDown" => "⇟",
        "NumpadAdd" => "Keypad +",
        "NumpadSubtract" => "Keypad -",
        "NumpadMultiply" => "Keypad *",
        "NumpadDivide" => "Keypad /",
        "NumpadDecimal" => "Keypad .",
        "NumpadEnter" => "Keypad ↩",
        "NumpadEqual" => "Keypad =",
        "NumLock" => "Clear",
        other => match other.strip_prefix("Numpad") {
            Some(digit) if digit.len() == 1 && digit.chars().all(|c| c.is_ascii_digit()) => return format!("Keypad {digit}"),
            _ => other,
        },
    };
    name.to_string()
}

/// What Settings says when another app has `keys`: in plain words, with the shortcut as the windows show it.
pub fn taken_by_another_app(keys: &str) -> String {
    format!("{} is used by another app. Choose another shortcut.", label(keys))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn labels_a_shortcut_as_the_windows_do() {
        assert_eq!(label("Alt+Space"), "⌥Space");
        assert_eq!(label("Control+Alt+Shift+Command+R"), "⌃⌥⇧⌘R");
        assert_eq!(label("F5"), "F5");
    }

    #[test]
    fn labels_keys_as_symbols_never_as_code_names() {
        assert_eq!(label("Alt+BracketLeft"), "⌥[");
        assert_eq!(label("Control+Alt+ArrowUp"), "⌃⌥↑");
        assert_eq!(label("Alt+Numpad5"), "⌥Keypad 5");
        assert_eq!(label("Alt+NumpadEnter"), "⌥Keypad ↩");
        assert_eq!(label("Alt+Backslash"), "⌥\\");
        assert_eq!(label("Alt+NumLock"), "⌥Clear");
        assert_eq!(label("Alt+Insert"), "⌥Insert");
        assert_eq!(label("Alt+R"), "⌥R");
    }

    #[test]
    fn a_shortcut_another_app_has_is_refused_in_plain_words() {
        let said = taken_by_another_app("Control+Alt+R");
        assert_eq!(said, "⌃⌥R is used by another app. Choose another shortcut.");
        assert!(!said.contains('+'));
    }

    /// Global shortcuts as the tests see them: the keys registered, in order, and the keys another app has.
    #[derive(Default)]
    struct FakeKeys {
        registered: RefCell<Vec<String>>,
        taken: RefCell<Vec<String>>,
    }

    impl FakeKeys {
        fn take(&self, keys: &str) {
            self.taken.borrow_mut().push(keys.into());
        }

        fn free(&self, keys: &str) {
            self.taken.borrow_mut().retain(|taken| taken != keys);
        }

        fn registered(&self) -> Vec<String> {
            let mut registered = self.registered.borrow().clone();
            registered.sort();
            registered
        }
    }

    impl Keys for FakeKeys {
        fn register(&self, keys: &str) -> Result<(), String> {
            if self.taken.borrow().iter().any(|taken| taken == keys) {
                return Err(format!("{keys} is taken"));
            }
            // As the global-shortcut plugin does: a key registered twice is refused.
            if self.registered.borrow().iter().any(|registered| registered == keys) {
                return Err(format!("{keys} is registered already"));
            }
            self.registered.borrow_mut().push(keys.into());
            Ok(())
        }

        fn unregister(&self, keys: &str) {
            self.registered.borrow_mut().retain(|registered| registered != keys);
        }
    }

    fn shortcuts() -> Shortcuts {
        Shortcuts::default()
    }

    #[test]
    fn both_shortcuts_are_registered_at_launch() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
        assert!(registry.unavailable().is_empty());
    }

    #[test]
    fn a_shortcut_another_app_has_is_unavailable_and_the_log_says_why() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        keys.take("Alt+Space");
        assert_eq!(registry.register_all(&shortcuts(), &keys), ["Couldn't register the shortcut Alt+Space: Alt+Space is taken"]);
        assert_eq!(registry.unavailable(), [Action::ReadSelection]);
        assert_eq!(keys.registered(), ["Alt+Shift+Space"]);
    }

    #[test]
    fn an_unavailable_shortcut_is_tried_again_and_logged_once() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        keys.take("Alt+Space");
        registry.register_all(&shortcuts(), &keys);
        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
        assert_eq!(registry.unavailable(), [Action::ReadSelection]);
        // The other app let it go: it's registered the next time.
        keys.free("Alt+Space");
        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
        assert!(registry.unavailable().is_empty());
        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
    }

    #[test]
    fn paused_shortcuts_are_unregistered_until_they_resume() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        registry.register_all(&shortcuts(), &keys);
        registry.pause(&keys);
        assert!(keys.registered().is_empty());
        assert!(registry.unavailable().is_empty());
        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
        // Resumed twice (the recording ended, then the window hid): nothing is registered twice.
        assert!(registry.register_all(&shortcuts(), &keys).is_empty());
        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
    }

    #[test]
    fn a_shortcut_another_app_took_while_paused_is_unavailable_when_they_resume() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        registry.register_all(&shortcuts(), &keys);
        registry.pause(&keys);
        keys.take("Alt+Shift+Space");
        assert_eq!(registry.register_all(&shortcuts(), &keys).len(), 1);
        assert_eq!(registry.unavailable(), [Action::PickFromScreen]);
    }

    #[test]
    fn choosing_a_shortcut_that_registers_makes_it_available() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        keys.take("Alt+Space");
        registry.register_all(&shortcuts(), &keys);
        assert_eq!(registry.change(Action::ReadSelection, "Alt+R", &keys), Ok(()));
        assert!(registry.unavailable().is_empty());
        assert_eq!(keys.registered(), ["Alt+R", "Alt+Shift+Space"]);
    }

    #[test]
    fn a_new_shortcut_replaces_the_old_one() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        registry.register_all(&shortcuts(), &keys);
        assert_eq!(registry.change(Action::PickFromScreen, "Alt+P", &keys), Ok(()));
        assert_eq!(keys.registered(), ["Alt+P", "Alt+Space"]);
    }

    #[test]
    fn a_change_that_fails_leaves_the_shortcut_as_it_was() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        keys.take("Alt+T");
        registry.register_all(&shortcuts(), &keys);
        assert_eq!(registry.change(Action::ReadSelection, "Alt+T", &keys), Err("Alt+T is taken".into()));
        assert_eq!(keys.registered(), ["Alt+Shift+Space", "Alt+Space"]);
        assert!(registry.unavailable().is_empty());
    }

    #[test]
    fn an_unavailable_shortcut_stays_so_when_its_change_fails() {
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        keys.take("Alt+Shift+Space");
        keys.take("Alt+T");
        registry.register_all(&shortcuts(), &keys);
        assert!(registry.change(Action::PickFromScreen, "Alt+T", &keys).is_err());
        assert_eq!(registry.unavailable(), [Action::PickFromScreen]);
    }

    #[test]
    fn a_shortcut_changed_while_paused_is_registered_once_when_they_resume() {
        // Settings saves the recorded keys just before it resumes the shortcuts.
        let (keys, mut registry) = (FakeKeys::default(), Registry::default());
        registry.register_all(&shortcuts(), &keys);
        registry.pause(&keys);
        assert_eq!(registry.change(Action::ReadSelection, "Alt+R", &keys), Ok(()));
        let changed = Shortcuts { read_selection: "Alt+R".into(), ..shortcuts() };
        assert!(registry.register_all(&changed, &keys).is_empty());
        assert_eq!(keys.registered(), ["Alt+R", "Alt+Shift+Space"]);
        assert!(registry.unavailable().is_empty());
    }

    #[test]
    fn the_menu_says_when_a_shortcut_is_unavailable() {
        let keys = shortcuts();
        assert_eq!(menu_item(Action::ReadSelection, &keys, &[]), ("Read selection".to_string(), Some("Alt+Space".to_string())));
        assert_eq!(menu_item(Action::PickFromScreen, &keys, &[]), ("Pick from screen".to_string(), Some("Alt+Shift+Space".to_string())));
        let unavailable = [Action::ReadSelection];
        assert_eq!(menu_item(Action::ReadSelection, &keys, &unavailable), ("Read selection — shortcut unavailable".to_string(), None));
        assert_eq!(menu_item(Action::PickFromScreen, &keys, &unavailable), ("Pick from screen".to_string(), Some("Alt+Shift+Space".to_string())));
        assert_eq!(menu_item(Action::PickFromScreen, &keys, &Action::BOTH), ("Pick from screen — shortcut unavailable".to_string(), None));
    }
}
