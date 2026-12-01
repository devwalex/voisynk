# No Show log button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the Show log button from Settings and the `show_log` command behind it, so no window can open the log.

**Architecture:** The `log` engine action goes from the TypeScript side (`statusLine.ts`, `EngineActions.tsx`, `tauri.ts`); the `show_log` command goes from Rust (`lib.rs`, `build.rs`) and from the window capabilities.

**Tech Stack:** TypeScript/React (vitest), Rust (Tauri 2).

Spec: `docs/superpowers/specs/2026-12-01-remove-show-log-design.md`.

Worktree: `/Users/usmansalami/projects/voisynk/.worktrees/remove-show-log`, branch `feature/remove-show-log`. Commit messages have **no** Co-Authored-By trailer.

Baseline counts: JavaScript and Rust as measured before the change (the controller gives them).

---

### Task 1: The app side, the `log` action

**Files:**
- Modify: `apps/desktop/src/reading/statusLine.ts` (the `EngineAction` type at line 20; `settingsActions` at about line 83)
- Modify: `apps/desktop/src/reading/statusLine.test.ts` (lines 56, 81–83, 87, 101–103)
- Modify: `apps/desktop/src/reading/EngineActions.tsx` (line 10)
- Modify: `apps/desktop/src/report/ReportButton.test.tsx` (lines 12–16)
- Modify: `apps/desktop/src/tauri.ts` (line 160)

- [ ] **Step 1: Update the tests first.**
  - In `statusLine.test.ts`, remove `"log"` from every `settingsActions` expectation:

```ts
    expect(settingsActions({ state: "waitingForInternet", update: true })).toEqual(["retry"]);
    // …
    expect(settingsActions({ state: "ready", url: "u", key: "k" })).toEqual(["restart"]);
    expect(settingsActions({ state: "installFailed", error: "x" })).toEqual(["retry"]);
    expect(settingsActions({ state: "failed", error: "x" })).toEqual(["restart", "repair"]);
    // …
    expect(settingsActions({ state: "installing", step: "files", done: 1, total: 2, update: false })).toEqual([]);
    // …
    expect(settingsActions(failed)).toEqual(["restart", "repair", "report"]);
    expect(settingsActions(setup)).toEqual(["retry", "report"]);
    expect(settingsActions(offline)).toEqual(["retry"]);
```

  - Update any test titles there that mention the log.
  - In `ReportButton.test.tsx`:

```tsx
    const html = renderToStaticMarkup(<EngineActions actions={["restart", "report"]} problem={2} />);
    expect(html).toMatch(plain("Restart engine"));
    expect(html).toMatch(plain("Report"));
    expect(html.match(/<button /g)).toHaveLength(2);
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npx vitest run apps/desktop/src/reading/statusLine.test.ts apps/desktop/src/report/ReportButton.test.tsx`. The `settingsActions` tests fail. `ReportButton` may already pass, which is fine.

- [ ] **Step 3: Implement.**
  - **`statusLine.ts`:** `export type EngineAction = "retry" | "restart" | "repair" | "report";`, and:

```ts
/** The buttons Settings offers: a restart (Retry after a failed setup), none while setting up (a restart would cancel
 * it); Repair after a failure, and Report when it can be reported. */
export function settingsActions(engine: EngineStatus): EngineAction[] {
  if (engine.state === "installing") return []; // a restart would cancel the setup under way
  const report: EngineAction[] = (engine.state === "installFailed" || engine.state === "failed") && engine.problem != null ? ["report"] : [];
  if (engine.state === "installFailed" || engine.state === "waitingForInternet") return ["retry", ...report];
  if (engine.state === "failed") return ["restart", "repair", ...report];
  return ["restart"];
}
```

  - **`EngineActions.tsx`:** remove the line `log: { label: "Show log", run: commands.showLog },`.
  - **`tauri.ts`:** remove the line `showLog: () => invoke<void>("show_log"),`.
  - Then run `grep -rn -e showLog -e '"log"' -e "Show log" apps/desktop/src interfaces`. Nothing related to the button should be left. An unrelated `"log"`, such as a logbook or a console, is fine.

- [ ] **Step 4: Run all the JavaScript tests and the type check.** Run `npx vitest run 2>&1 | grep -E "Tests|FAIL"` and `npm run typecheck`. If there's no `typecheck` script, use the one in `package.json`, for example `npx tsc -b` or `npx tsc --noEmit -p apps/desktop`.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src
git commit -m "fix(settings): no Show log button; users don't see the log (Report sends what's needed)"
```

### Task 2: The Rust side, the `show_log` command

**Files:**
- Modify: `apps/desktop/src-tauri/src/lib.rs` (`fn show_log` at about line 812; `show_log,` in `invoke_handler` at about line 1482; the test `each_window_may_call_only_the_commands_it_uses` at about lines 1667, 1696 and 1716)
- Modify: `apps/desktop/src-tauri/build.rs` (line 7)
- Modify: `apps/desktop/src-tauri/capabilities/settings.json`, `panel.json`, `welcome.json` (`"allow-show-log",`)

- [ ] **Step 1: Write the failing test.**
  - In `lib.rs`'s tests, remove `"show_log"` from the three lists in `each_window_may_call_only_the_commands_it_uses`.
  - Add this test next to it:

```rust
    #[test]
    fn no_window_can_open_the_log() {
        // Users don't see the log (Report sends the lines that matter): no command opens it, and no window may ask.
        assert!(!include_str!("lib.rs").contains(&["fn show", "_log"].concat()));
        assert!(!include_str!("../build.rs").contains(&["\"show", "_log\""].concat()));
        for capability in [include_str!("../capabilities/settings.json"), include_str!("../capabilities/panel.json"), include_str!("../capabilities/welcome.json")] {
            assert!(!capability.contains(&["allow-show", "-log"].concat()));
        }
    }
```

  - The strings are split with `concat` so that the test doesn't find itself.
  - Before using `../capabilities/...`, check how the existing permissions test reads the capability files, and use the same path style.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd apps/desktop/src-tauri && cargo test -- each_window no_window 2>&1 | grep -E "test result|FAILED|panicked"`.

- [ ] **Step 3: Implement.**
  - Remove the doc comment and the function `show_log` from `lib.rs`.
  - Remove `show_log,` from `invoke_handler`.
  - Remove `"show_log",` from `build.rs`'s `COMMANDS`.
  - Remove `"allow-show-log",` from the three capability files.
  - Check that the JSON stays valid; for example, there should be no trailing comma.

- [ ] **Step 4: Run all the Rust tests and a release build.** Run `cargo test 2>&1 | grep -E "^test result|FAILED|panicked"` (the baseline goes up by one test) and `cargo build --release 2>&1 | tail -1`. Check for new warnings, such as unused imports or unused `paths.log` uses: `cargo build 2>&1 | grep -c "^warning"` should be 0.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src-tauri
git commit -m "fix(app): no command opens the log; no window may ask"
```

### Task 3: Checks and the decision log (controller)

- [ ] Run all suites (JavaScript, type check, Rust, release build), with counts before and after.
- [ ] Add decision log §46, "Users don't see the log", and commit.
- [ ] The user's Mac check.

### Task 4: The engine buttons wait for the engine

(Added after the Mac check; the spec's last section.) Baseline before this task: JavaScript 601, Rust 227.

**Files:**
- Modify: `apps/desktop/src/reading/statusLine.ts`, or create `apps/desktop/src/reading/pending.ts` with a test next to it. That holds the pure logic.
- Modify: `apps/desktop/src/reading/EngineActions.tsx`. It takes the engine status: add a prop `engine: EngineStatus`.
- Modify the three callers:
  - `src/reading/ReadingView.tsx:143`: `engine={reading.engine}`;
  - `src/settings/VoiceTab.tsx:29`: `engine={engine}`;
  - `src/welcome/VoiceStrip.tsx:43`: `engine={seen.engine}`.
- Modify: `src/report/ReportButton.test.tsx`, which renders `EngineActions` (give it an engine).
- Modify: `apps/desktop/src-tauri/src/lib.rs`: `restart_engine` (about line 799), `repair_engine` (about line 805), `top_line_clicked` (about line 1376), and `AppState` (line 54).

- [ ] **Step 1: The pure logic, test first.** In `pending.ts`:

```ts
import type { EngineStatus } from "../tauri";

/** A click on Retry, Restart engine or Repair, until the engine shows how it went. */
export interface Pending {
  action: "retry" | "restart" | "repair";
  /** The engine's key at the click, if it was ready: a ready engine with another key is a new start. */
  key: string | null;
  /** The engine has left the state it was in at the click (stopped, starting or setting up). */
  left: boolean;
  /** When it was clicked (ms). */
  at: number;
}

/** After this long, the buttons work again even if the engine isn't there yet: it has no start time limit, so a stuck start must stay restartable. */
export const PENDING_LIMIT_MS = 30_000;

export function pendingFor(action: Pending["action"], engine: EngineStatus, now: number): Pending;
/** The click as of `engine`, or null once it's over: the engine reached an outcome after leaving the click's state,
 * or is ready with a new key, or the limit has passed (unless it's setting up: no buttons show then). */
export function advance(pending: Pending | null, engine: EngineStatus, now: number): Pending | null;
```

  Tests, at least:
  - a restart from ready:
    - still pending while ready with the same key;
    - still pending through stopped and starting;
    - over at ready with a new key;
  - over at failed after starting;
  - a Retry from installFailed: still pending while still installFailed (not left yet); pending through stopped, installing and starting; over at installFailed again after leaving;
  - over at waitingForInternet after leaving;
  - the limit: still starting at `at + 30_000` → null; still installing at that time → still pending;
  - `advance(null, …)` → null.

- [ ] **Step 2: `EngineActions`.**
  - **State:** `const [pending, setPending] = useState<Pending | null>(null)`.
  - **The status:** a `useEffect` on `[engine]` runs `setPending((p) => advance(p, engine, Date.now()))`.
  - **The limit:** a timer re-runs `advance` once the limit passes. It's set while `pending` is non-null and cleared on cleanup.
  - **On a click:**
    - if `pending` is non-null, do nothing;
    - otherwise `setPending(pendingFor(action, engine, Date.now()))`, then run the command.
  - **While pending:**
    - each engine button (not Report) has `aria-disabled={true}`;
    - the clicked one reads `"Retrying…"`, `"Restarting…"` or `"Repairing…"` (add a `busy` label to `BUTTONS`);
    - follow how `CacheRow.tsx` does "Clearing…": `aria-disabled` plus a guard in the handler.
  - **Test:** in `ReportButton.test.tsx`, or a new `EngineActions.test.tsx`, add one static-markup check that the buttons render with the new `engine` prop. The pending behaviour is covered by Step 1's tests.

- [ ] **Step 3: Rust, drop extra requests.** Add this to `AppState`:

```rust
    /// A restart or repair the user asked for is still being handled on its worker thread: another request is dropped,
    /// not queued (each click used to queue a full stop and start).
    engine_request: Arc<AtomicBool>,
```

  - Initialize it where `AppState` is built.
  - Add a small helper that runs `work` on a worker thread unless the flag is set. It returns whether it ran, and clears the flag when `work` ends, even if `work` panics (use a drop guard):

```rust
/// Runs `work` on a worker thread unless the last one started with `busy` is still running; returns whether it runs.
fn one_at_a_time(busy: &Arc<AtomicBool>, work: impl FnOnce() + Send + 'static) -> bool
```

  - **Use it in:** `restart_engine` (the command), `repair_engine`, and `top_line_clicked`'s `LineAction::Restart`.
  - **Don't use it in** the settings-change restart (`restart_engine_in_background` at about line 1124, after the device changed). That one always runs.
  - Restructure as needed: for example, `restart_engine_in_background(app)` stays as it is for the device change, and a new `restart_engine_requested(app)` wraps it in `one_at_a_time`.
  - **Tests** (unit, real threads):
    - a second call while the first `work` is still running (blocked on a channel) returns false, and its work never runs;
    - after the first ends, a new call returns true and runs;
    - after a `work` that panics, the flag is clear again;
    - a source test checks that the device-change restart in `update_settings` doesn't go through `one_at_a_time`, and that `restart_engine`, `repair_engine` and the menu line's Restart do.

- [ ] **Step 4: All suites.**
  - `npx vitest run`, `npm run typecheck`, `cargo test` (twice) and `cargo build --release`;
  - `cargo build` gives 0 warnings.

- [ ] **Step 5: Commit**, one or two commits, for example:

```
fix(engine): Restart, Retry and Repair wait for the engine; a click doesn't queue another restart
```
