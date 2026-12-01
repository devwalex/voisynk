# No Show log button: users don't see the log

## Why

Launch item 13: users shouldn't see logs (the user, 2026-11-30). The log is for diagnosing problems, and it reaches the developer through Report, which sends the relevant lines. A Show log button opens a technical file in Console, against the rule that the screens use plain words.

## Today

- **Settings, Voice tab, the "Speech engine" row** shows Show log in every engine state (`settingsActions` in `reading/statusLine.ts`):
  - while setting up: Show log only, since a restart would cancel the setup;
  - after a failed setup, or while waiting for the internet: Retry, Show log, and Report when it can be reported;
  - after the engine failed: Restart engine, Repair, Show log, and Report when it can be reported;
  - otherwise: Restart engine, Show log.
- **The reading view and setup's voice strip** never show it (`engineActions`, `windowActions`).
- **Behind it:**
  - `EngineActions.tsx` maps `log` to `commands.showLog`;
  - `tauri.ts` defines `showLog`, which calls the Rust command `show_log`;
  - `show_log` in `lib.rs` runs `open` on the log file;
  - `build.rs` declares it in `COMMANDS`;
  - the Settings, panel and welcome capabilities allow `allow-show-log`.

## The change

Remove all of it, not only the button:

- **`statusLine.ts`:**
  - `log` leaves the `EngineAction` type;
  - `settingsActions` gives the same lists without `log`; while setting up it gives `[]`;
  - its doc comment is updated.
- **`EngineActions.tsx`:** the `log` button goes.
- **`tauri.ts`:** `showLog` goes.
- **`lib.rs`:** the `show_log` command, its registration in `invoke_handler`, and its entries in the window permissions test go.
- **`build.rs`:** `show_log` leaves `COMMANDS`.
- **The capabilities** (settings, panel, welcome): `allow-show-log` goes.

**The Speech engine row while setting up:** it has no buttons. Its status ("Setting up…") and progress still show. `EngineActions` with no actions renders nothing.

## What doesn't change

- **The log:** it's still written, kept to its size limit, and read by Report.
- **Report:** it still sends the relevant log lines.
- **The other engine buttons:** Retry, Restart engine, Repair and Report work as before.
- **The reading view and setup:** unchanged; they never had the button.

## Checks

- **Tests:**
  - `statusLine.test.ts`: the `settingsActions` expectations have no `log`, and `installing` gives `[]`.
  - `ReportButton.test.tsx`: it renders Restart engine and Report, two buttons.
  - `lib.rs`: the window permissions test lists no `show_log`, and a source test checks that no window can open the log (no `show_log` anywhere in the commands or capabilities).
- **All suites,** and `cargo build --release`.
- **The user's Mac check:** Settings, Voice tab: no Show log in any engine state seen (ready, and if possible while setting up or after a failure); Restart engine still works.
