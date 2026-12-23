// The app's own commands, declared so that each window's capability (capabilities/*.json) can allow only the ones
// it uses: a command no capability allows is refused.
const COMMANDS: &[&str] = &[
    "engine_status",
    "restart_engine",
    "repair_engine",
    "log_note",
    "log_problem",
    "report_preview",
    "send_report",
    "open_report",
    "get_settings",
    "update_settings",
    "pause_shortcuts",
    "resume_shortcuts",
    "permissions",
    "open_permission_settings",
    "picker_done",
    "highlight_word",
    "highlight_end",
    "fit_panel",
    "update_state",
    "check_for_updates",
    "install_update",
    "uninstall",
    "set_playing",
    "finish_setup",
    "try_it_answer",
];

fn main() {
    // A test build's hidden way to crash (a menu item), to check the crash report: only when VOISYNK_TEST_CRASH is set
    // as it's built.
    println!("cargo::rustc-check-cfg=cfg(voisynk_test_crash)");
    println!("cargo::rerun-if-env-changed=VOISYNK_TEST_CRASH");
    if std::env::var_os("VOISYNK_TEST_CRASH").is_some() {
        println!("cargo::rustc-cfg=voisynk_test_crash");
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("failed to run the Tauri build script");
}
