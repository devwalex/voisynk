//! The user's settings, kept in the app's settings file (tauri-plugin-store) under one key.

use serde::{Deserialize, Serialize};

use crate::placement::PanelPosition;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcuts {
    pub read_selection: String,
    pub pick_from_screen: String,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self { read_selection: "Alt+Space".into(), pick_from_screen: "Alt+Shift+Space".into() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub voice: String,
    pub speed: f64,
    pub shortcuts: Shortcuts,
    /// "auto", "cpu" or "mps": the engine's --device.
    pub device: String,
    pub launch_at_login: bool,
    /// Start reading picked text right away.
    pub autoplay: bool,
    pub panel_position: PanelPosition,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            voice: "af_heart".into(),
            speed: 1.0,
            shortcuts: Shortcuts::default(),
            device: "auto".into(),
            launch_at_login: false,
            autoplay: true,
            panel_position: PanelPosition::Text,
        }
    }
}

/// The key in the settings file.
pub const KEY: &str = "settings";
/// The settings file, in the app's data folder.
pub const FILE: &str = "settings.json";

/// Settings from a stored value: missing fields (or an unreadable value) take their defaults.
pub fn from_stored(value: Option<serde_json::Value>) -> Settings {
    value.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn has_the_documented_defaults() {
        let settings = Settings::default();
        assert_eq!(settings.voice, "af_heart");
        assert_eq!(settings.speed, 1.0);
        assert_eq!(settings.shortcuts.read_selection, "Alt+Space");
        assert_eq!(settings.shortcuts.pick_from_screen, "Alt+Shift+Space");
        assert_eq!(settings.device, "auto");
        assert!(!settings.launch_at_login);
        assert!(settings.autoplay);
        assert_eq!(settings.panel_position, PanelPosition::Text);
    }

    #[test]
    fn fills_missing_fields_with_defaults() {
        let settings = from_stored(Some(json!({ "voice": "bf_emma", "shortcuts": { "readSelection": "Alt+R" } })));
        assert_eq!(settings.voice, "bf_emma");
        assert_eq!(settings.shortcuts.read_selection, "Alt+R");
        assert_eq!(settings.shortcuts.pick_from_screen, "Alt+Shift+Space");
        assert_eq!(settings.speed, 1.0);
    }

    #[test]
    fn falls_back_to_defaults_for_nothing_or_garbage() {
        assert_eq!(from_stored(None), Settings::default());
        assert_eq!(from_stored(Some(json!("nonsense"))), Settings::default());
    }
}
