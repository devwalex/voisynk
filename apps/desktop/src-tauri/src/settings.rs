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

/// What a global shortcut does: one of the two, named as `Shortcuts` names its keys.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    ReadSelection,
    PickFromScreen,
}

impl Action {
    pub const BOTH: [Action; 2] = [Action::ReadSelection, Action::PickFromScreen];
}

impl Shortcuts {
    /// The keys for `action`, e.g. "Alt+Space".
    pub fn keys(&self, action: Action) -> &str {
        match action {
            Action::ReadSelection => &self.read_selection,
            Action::PickFromScreen => &self.pick_from_screen,
        }
    }

    /// Both shortcuts have the same keys: one press would answer to both.
    pub fn same_keys(&self) -> bool {
        self.read_selection == self.pick_from_screen
    }

    pub fn set(&mut self, action: Action, keys: String) {
        match action {
            Action::ReadSelection => self.read_selection = keys,
            Action::PickFromScreen => self.pick_from_screen = keys,
        }
    }
}

/// The shortcuts to keep when `next` follows `previous`, and whether `next` was refused: a change that leaves both with
/// the same keys (one press would answer to both) keeps `previous`. Settings refuses those keys while recording; this
/// is the backstop.
pub fn without_same_keys(previous: &Shortcuts, next: &Shortcuts) -> (Shortcuts, bool) {
    if next.same_keys() && next != previous {
        (previous.clone(), true)
    } else {
        (next.clone(), false)
    }
}

/// How the spoken word is drawn on the app's text.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HighlightStyle {
    Fill,
    Underline,
    Outline,
}

/// Highlighting the spoken word in place, on the text of the app a selection came from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HighlightSettings {
    pub enabled: bool,
    pub style: HighlightStyle,
    /// "#rrggbb".
    pub color: String,
    /// A faint band over the current sentence.
    pub sentence_band: bool,
}

impl Default for HighlightSettings {
    fn default() -> Self {
        // The panel's word colour (app.css --word).
        Self { enabled: true, style: HighlightStyle::Fill, color: "#ffe066".into(), sentence_band: true }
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
    pub highlight: HighlightSettings,
    /// Look for a new version at launch and every 6 hours.
    pub check_for_updates: bool,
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
            panel_position: PanelPosition::BottomRight,
            highlight: HighlightSettings::default(),
            check_for_updates: true,
        }
    }
}

/// The settings as the windows get them: with the shortcuts that couldn't be registered, as another app has their
/// keys. Those aren't saved: settings a window sends back are read without them.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Shown {
    #[serde(flatten)]
    pub settings: Settings,
    pub unavailable: Vec<Action>,
}

/// The key in the settings file.
pub const KEY: &str = "settings";
/// The settings file, in the app's data folder.
pub const FILE: &str = "settings.json";

/// Settings from a stored value: missing fields (or an unreadable value) take their defaults.
pub fn from_stored(value: Option<serde_json::Value>) -> Settings {
    value.and_then(|v| serde_json::from_value::<Settings>(v).ok()).unwrap_or_default().checked()
}

/// Setup's key in the settings file, beside KEY: "started" from the first launch until Finish or Done, then "finished".
pub const SETUP_KEY: &str = "setup";

/// Whether setup shows at this launch, from the stored setup key and whether the voice was never installed
/// (`first_run`), and what to write to the key first (None: nothing). A missing key is written once: "started" on a
/// first launch; "finished" for someone who used Voisynk before setup existed.
pub fn setup_at_launch(stored: Option<&serde_json::Value>, first_run: bool) -> (bool, Option<&'static str>) {
    match stored.and_then(|value| value.as_str()) {
        Some("finished") => (false, None),
        Some(_) => (true, None),
        None if first_run => (true, Some("started")),
        None => (false, Some("finished")),
    }
}

/// Whether `color` is "#" and six ASCII hex digits, the form the macOS helper takes.
fn is_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}

impl Settings {
    /// These settings with any value the app can't use put back to its default: a highlight colour that isn't
    /// #rrggbb would make every highlight fail to start.
    pub fn checked(mut self) -> Settings {
        if !is_color(&self.highlight.color) {
            self.highlight.color = HighlightSettings::default().color;
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn knows_when_both_shortcuts_have_the_same_keys() {
        let mut shortcuts = Settings::default().shortcuts;
        assert!(!shortcuts.same_keys());
        shortcuts.set(Action::ReadSelection, "Alt+Shift+Space".into());
        assert!(shortcuts.same_keys());
    }

    fn keys(read_selection: &str, pick_from_screen: &str) -> Shortcuts {
        Shortcuts { read_selection: read_selection.into(), pick_from_screen: pick_from_screen.into() }
    }

    #[test]
    fn a_shortcut_given_the_others_keys_is_refused() {
        let previous = keys("Alt+Space", "Alt+Shift+Space");
        let next = keys("Alt+Shift+Space", "Alt+Shift+Space");
        assert_eq!(without_same_keys(&previous, &next), (previous, true));
    }

    #[test]
    fn both_given_the_same_new_keys_are_refused() {
        let previous = keys("Alt+Space", "Alt+Shift+Space");
        let next = keys("Alt+R", "Alt+R");
        assert_eq!(without_same_keys(&previous, &next), (previous, true));
    }

    #[test]
    fn a_change_to_the_same_keys_is_refused_even_when_they_already_were() {
        // A settings file edited by hand can hold the same keys for both: a change keeping them so is still refused.
        let previous = keys("Alt+Space", "Alt+Space");
        let next = keys("Alt+R", "Alt+R");
        assert_eq!(without_same_keys(&previous, &next), (previous, true));
    }

    #[test]
    fn swapping_the_two_shortcuts_is_kept() {
        let previous = keys("Alt+Space", "Alt+Shift+Space");
        let next = keys("Alt+Shift+Space", "Alt+Space");
        assert_eq!(without_same_keys(&previous, &next), (next, false));
    }

    #[test]
    fn same_keys_left_unchanged_are_kept() {
        // Another setting changed (autoplay, say): the shortcuts as they are aren't a change to refuse.
        let previous = keys("Alt+Space", "Alt+Space");
        assert_eq!(without_same_keys(&previous, &previous.clone()), (previous, false));
    }

    #[test]
    fn an_ordinary_change_is_kept() {
        let previous = keys("Alt+Space", "Alt+Shift+Space");
        let next = keys("Alt+R", "Alt+Shift+Space");
        assert_eq!(without_same_keys(&previous, &next), (next, false));
    }

    #[test]
    fn next_to_the_text_loads_as_the_bottom_right_keeping_the_rest() {
        // "Next to the text" ("text", and "pointer" before the UI pass) was removed before launch: a settings file that
        // has it still loads, and only it changes.
        for removed in ["text", "pointer"] {
            let settings = from_stored(Some(json!({ "panelPosition": removed, "autoplay": false })));
            assert_eq!(settings.panel_position, PanelPosition::BottomRight);
            assert!(!settings.autoplay);
        }
    }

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
        assert_eq!(settings.panel_position, PanelPosition::BottomRight);
        assert_eq!(
            settings.highlight,
            HighlightSettings { enabled: true, style: HighlightStyle::Fill, color: "#ffe066".into(), sentence_band: true }
        );
        assert!(settings.check_for_updates);
    }

    #[test]
    fn a_colour_that_is_not_rrggbb_falls_back_to_the_default() {
        for bad in ["yellow", "#fff", "#ffe06g", "#ＦＦ0000"] {
            let settings = from_stored(Some(json!({ "highlight": { "color": bad } })));
            assert_eq!(settings.highlight.color, "#ffe066", "{bad}");
        }
        let mut settings = Settings::default();
        settings.highlight.color = "red".into();
        assert_eq!(settings.checked().highlight.color, "#ffe066");
    }

    #[test]
    fn reads_the_highlight_settings_and_fills_what_is_missing() {
        let settings = from_stored(Some(json!({ "highlight": { "style": "outline", "color": "#3366ff" } })));
        assert_eq!(settings.highlight.style, HighlightStyle::Outline);
        assert_eq!(settings.highlight.color, "#3366ff");
        assert!(settings.highlight.enabled);
        assert!(settings.highlight.sentence_band);
        let stored = serde_json::to_value(&settings.highlight).unwrap();
        assert_eq!(stored, json!({ "enabled": true, "style": "outline", "color": "#3366ff", "sentenceBand": true }));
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
    fn each_action_has_its_shortcut() {
        let mut shortcuts = Shortcuts::default();
        assert_eq!(shortcuts.keys(Action::ReadSelection), "Alt+Space");
        assert_eq!(shortcuts.keys(Action::PickFromScreen), "Alt+Shift+Space");
        shortcuts.set(Action::PickFromScreen, "Alt+P".into());
        assert_eq!(shortcuts.pick_from_screen, "Alt+P");
        assert_eq!(Action::BOTH, [Action::ReadSelection, Action::PickFromScreen]);
    }

    #[test]
    fn the_windows_get_the_settings_with_the_shortcuts_that_are_unavailable() {
        let shown = Shown { settings: Settings::default(), unavailable: vec![Action::ReadSelection] };
        let json = serde_json::to_value(&shown).unwrap();
        assert_eq!(json["unavailable"], json!(["readSelection"]));
        assert_eq!(json["shortcuts"], json!({ "readSelection": "Alt+Space", "pickFromScreen": "Alt+Shift+Space" }));
        assert_eq!(json["voice"], "af_heart");
        // What a window sends back is read as settings: `unavailable` isn't kept.
        assert_eq!(from_stored(Some(json)), Settings::default());
        let both = Shown { settings: Settings::default(), unavailable: Action::BOTH.to_vec() };
        assert_eq!(serde_json::to_value(&both).unwrap()["unavailable"], json!(["readSelection", "pickFromScreen"]));
    }

    #[test]
    fn falls_back_to_defaults_for_nothing_or_garbage() {
        assert_eq!(from_stored(None), Settings::default());
        assert_eq!(from_stored(Some(json!("nonsense"))), Settings::default());
    }

    #[test]
    fn setup_shows_until_it_is_finished() {
        let started = serde_json::json!("started");
        let finished = serde_json::json!("finished");
        // A first launch: setup starts, and shows.
        assert_eq!(setup_at_launch(None, true), (true, Some("started")));
        // Someone who used Voisynk before setup existed: it counts as finished.
        assert_eq!(setup_at_launch(None, false), (false, Some("finished")));
        // Started and not finished: it shows again, whatever the voice is doing.
        assert_eq!(setup_at_launch(Some(&started), false), (true, None));
        assert_eq!(setup_at_launch(Some(&started), true), (true, None));
        // Finished: never again.
        assert_eq!(setup_at_launch(Some(&finished), true), (false, None));
        assert_eq!(setup_at_launch(Some(&finished), false), (false, None));
        // Not a word: as if it were missing.
        assert_eq!(setup_at_launch(Some(&serde_json::json!(3)), false), (false, Some("finished")));
    }
}
