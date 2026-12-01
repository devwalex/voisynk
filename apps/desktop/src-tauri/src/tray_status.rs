//! What the menu-bar icon says: a coloured dot on the icon and a line at the top of its menu, worked out from the
//! engine, the update, the Accessibility permission, the shortcut another app has and whether setup is finished. Pure: lib.rs listens for the changes and shows the answer.

use serde::Serialize;

use crate::engine::EngineStatus;
use crate::setup::Step;
use crate::updates::UpdateState;

/// The dot's colour, by what it means.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    /// Blue, breathing: the voice is being installed, downloaded, updated or started.
    SettingUp,
    /// Orange: something to do (Accessibility), or to wait for (the internet).
    Attention,
    /// Red: setup failed, or the voice stopped or failed.
    Problem,
    /// Green: an update to install.
    Update,
}

/// A tab of the Settings window, by the name the window knows it by ("show-tab").
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SettingsTab {
    General,
    Voice,
    Permissions,
    Updates,
}

/// What clicking the top line does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineAction {
    /// Nothing: the line is greyed out.
    None,
    /// Settings, at the tab that says more.
    OpenSettings(SettingsTab),
    Restart,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Line {
    pub text: String,
    pub action: LineAction,
}

/// The dot, and the menu's top line (None: no line, as when all is well).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TrayStatus {
    pub dot: Option<Dot>,
    pub line: Option<Line>,
}

impl TrayStatus {
    /// The icon's tooltip: what the top line says, or the app's name.
    pub fn tooltip(&self) -> &str {
        self.line.as_ref().map_or("Voisynk", |line| line.text.as_str())
    }
}

/// What the icon says, the most urgent first: a problem (red), something to do (orange), setting up (blue), then an
/// update (green, said by the menu's Install item). `accessibility`: whether it's allowed, None until the helper said.
/// `unavailable`: the label of a shortcut another app has the keys of. Both count only once setup is finished
/// (`setup_finished`): until then setup's own steps ask for them, and the dot shows the voice's progress.
pub fn tray_status(
    engine: &EngineStatus,
    update: &UpdateState,
    accessibility: Option<bool>,
    unavailable: Option<&str>,
    setup_finished: bool,
) -> TrayStatus {
    let says = |dot, text: &str, action| TrayStatus { dot: Some(dot), line: Some(Line { text: text.into(), action }) };
    match engine {
        EngineStatus::InstallFailed { .. } => {
            return says(Dot::Problem, "Setup failed. Open Settings…", LineAction::OpenSettings(SettingsTab::Voice));
        }
        EngineStatus::Stopped | EngineStatus::Failed { .. } => return says(Dot::Problem, "The voice stopped. Restart", LineAction::Restart),
        _ => {}
    }
    if setup_finished && accessibility == Some(false) {
        return says(Dot::Attention, "Accessibility isn't allowed. Open Settings…", LineAction::OpenSettings(SettingsTab::Permissions));
    }
    if let (true, Some(keys)) = (setup_finished, unavailable) {
        return says(Dot::Attention, &format!("{keys} is used by another app. Open Settings…"), LineAction::OpenSettings(SettingsTab::General));
    }
    match engine {
        EngineStatus::WaitingForInternet { .. } => return says(Dot::Attention, "Waiting for the internet…", LineAction::None),
        EngineStatus::Installing { step, done, total, update } => {
            let doing = if *update { "Updating the voice" } else { "Setting up the voice" };
            let text = match step {
                Step::Files if *total > 0 => format!("{doing} · {}%", (*done).min(*total) * 100 / total),
                _ => format!("{doing}…"),
            };
            return says(Dot::SettingUp, &text, LineAction::None);
        }
        EngineStatus::Starting => return says(Dot::SettingUp, "Starting the voice…", LineAction::None),
        _ => {}
    }
    if update.menu_label().is_some() {
        return TrayStatus { dot: Some(Dot::Update), line: None };
    }
    TrayStatus::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> EngineStatus {
        EngineStatus::Ready { url: "u".into(), key: crate::engine::EngineKey("k".into()) }
    }

    fn installing(step: Step, done: u64, update: bool) -> EngineStatus {
        EngineStatus::Installing { step, done, total: 200, update }
    }

    fn available() -> UpdateState {
        UpdateState::Available { version: "0.2.0".into(), notes: String::new() }
    }

    fn line(status: &TrayStatus) -> Option<(&str, LineAction)> {
        status.line.as_ref().map(|line| (line.text.as_str(), line.action))
    }

    #[test]
    fn says_nothing_when_all_is_well() {
        let status = tray_status(&ready(), &UpdateState::UpToDate, Some(true), None, true);
        assert_eq!(status, TrayStatus::default());
        assert_eq!(status.tooltip(), "Voisynk");
        // Before the helper has said, Accessibility doesn't count as missing.
        assert_eq!(tray_status(&ready(), &UpdateState::Unknown, None, None, true), TrayStatus::default());
    }

    #[test]
    fn breathes_blue_while_setting_up() {
        let at = |engine: EngineStatus| {
            let status = tray_status(&engine, &UpdateState::Unknown, Some(true), None, true);
            assert_eq!(status.dot, Some(Dot::SettingUp), "{engine:?}");
            status.line.expect("a line")
        };
        assert_eq!(at(installing(Step::Environment, 0, false)).text, "Setting up the voice…");
        assert_eq!(at(installing(Step::Files, 124, false)).text, "Setting up the voice · 62%");
        assert_eq!(at(installing(Step::Files, 80, true)).text, "Updating the voice · 40%");
        assert_eq!(at(installing(Step::Files, 250, false)).text, "Setting up the voice · 100%");
        assert_eq!(at(EngineStatus::Installing { step: Step::Files, done: 0, total: 0, update: false }).text, "Setting up the voice…");
        let starting = at(EngineStatus::Starting);
        assert_eq!(starting.text, "Starting the voice…");
        assert_eq!(starting.action, LineAction::None);
    }

    #[test]
    fn turns_orange_for_something_to_do_or_wait_for() {
        let waiting = tray_status(&EngineStatus::WaitingForInternet { update: false }, &UpdateState::Unknown, Some(true), None, true);
        assert_eq!(waiting.dot, Some(Dot::Attention));
        assert_eq!(line(&waiting), Some(("Waiting for the internet…", LineAction::None)));
        let denied = tray_status(&ready(), &UpdateState::Unknown, Some(false), None, true);
        assert_eq!(denied.dot, Some(Dot::Attention));
        assert_eq!(line(&denied), Some(("Accessibility isn't allowed. Open Settings…", LineAction::OpenSettings(SettingsTab::Permissions))));
        assert_eq!(denied.tooltip(), "Accessibility isn't allowed. Open Settings…");
    }

    #[test]
    fn turns_red_for_a_problem() {
        let failed_setup = tray_status(&EngineStatus::InstallFailed { error: "x".into(), problem: None }, &UpdateState::Unknown, Some(true), None, true);
        assert_eq!(failed_setup.dot, Some(Dot::Problem));
        assert_eq!(line(&failed_setup), Some(("Setup failed. Open Settings…", LineAction::OpenSettings(SettingsTab::Voice))));
        for stopped in [EngineStatus::Stopped, EngineStatus::Failed { error: "x".into(), problem: None }] {
            let status = tray_status(&stopped, &UpdateState::Unknown, Some(true), None, true);
            assert_eq!(status.dot, Some(Dot::Problem), "{stopped:?}");
            assert_eq!(line(&status), Some(("The voice stopped. Restart", LineAction::Restart)));
        }
    }

    #[test]
    fn turns_green_for_an_update_without_a_line_of_its_own() {
        let status = tray_status(&ready(), &available(), Some(true), None, true);
        assert_eq!(status.dot, Some(Dot::Update));
        assert_eq!(status.line, None); // the menu's Install item says it
        // Installed and waiting for the reading to end: nothing left to click.
        assert_eq!(tray_status(&ready(), &UpdateState::WaitingForReading { version: "0.2.0".into() }, Some(true), None, true).dot, None);
    }

    #[test]
    fn the_most_urgent_wins() {
        assert_eq!(tray_status(&EngineStatus::Stopped, &available(), Some(false), None, true).dot, Some(Dot::Problem));
        assert_eq!(tray_status(&EngineStatus::Starting, &available(), Some(false), None, true).dot, Some(Dot::Attention));
        assert_eq!(tray_status(&EngineStatus::Starting, &available(), Some(true), None, true).dot, Some(Dot::SettingUp));
        // Two orange things: Accessibility, which needs the person, over the internet, which comes back by itself.
        let both = tray_status(&EngineStatus::WaitingForInternet { update: false }, &UpdateState::Unknown, Some(false), None, true);
        assert_eq!(line(&both).map(|(text, _)| text), Some("Accessibility isn't allowed. Open Settings…"));
    }

    #[test]
    fn stays_blue_without_accessibility_until_setup_is_finished() {
        // Setup's own Permissions step asks for Accessibility: meanwhile the dot shows the voice's progress.
        let status = tray_status(&installing(Step::Files, 124, false), &UpdateState::Unknown, Some(false), None, false);
        assert_eq!(status.dot, Some(Dot::SettingUp));
        assert_eq!(line(&status), Some(("Setting up the voice · 62%", LineAction::None)));
    }

    #[test]
    fn says_nothing_without_accessibility_until_setup_is_finished() {
        assert_eq!(tray_status(&ready(), &UpdateState::Unknown, Some(false), None, false), TrayStatus::default());
    }

    #[test]
    fn turns_orange_when_another_app_has_a_shortcut() {
        let taken = tray_status(&ready(), &UpdateState::Unknown, Some(true), Some("⌥Space"), true);
        assert_eq!(taken.dot, Some(Dot::Attention));
        assert_eq!(line(&taken), Some(("⌥Space is used by another app. Open Settings…", LineAction::OpenSettings(SettingsTab::General))));
        // Accessibility first: reading needs it.
        let both = tray_status(&ready(), &UpdateState::Unknown, Some(false), Some("⌥Space"), true);
        assert_eq!(line(&both).map(|(text, _)| text), Some("Accessibility isn't allowed. Open Settings…"));
        // During setup its Shortcuts step says it: the dot shows the voice.
        assert_eq!(tray_status(&ready(), &UpdateState::Unknown, Some(true), Some("⌥Space"), false), TrayStatus::default());
    }

    #[test]
    fn names_the_tabs_as_the_settings_window_does() {
        assert_eq!(serde_json::to_value(SettingsTab::Permissions).unwrap(), serde_json::json!("permissions"));
        assert_eq!(serde_json::to_value(SettingsTab::Updates).unwrap(), serde_json::json!("updates"));
    }
}
