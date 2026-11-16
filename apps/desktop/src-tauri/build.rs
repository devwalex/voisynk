// The app's own commands, declared so that each window's capability (capabilities/*.json) can allow only the ones
// it uses: a command no capability allows is refused.
const COMMANDS: &[&str] = &[
    "engine_status",
    "restart_engine",
    "repair_engine",
    "show_log",
    "log_note",
    "log_problem",
    "report_preview",
    "send_report",
    "open_report",
    "get_settings",
    "update_settings",
    "permissions",
    "open_permission_settings",
    "picker_done",
    "open_text_file",
    "highlight_word",
    "highlight_end",
    "fit_panel",
    "update_state",
    "check_for_updates",
    "install_update",
    "set_playing",
];

fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("failed to run the Tauri build script");
}
