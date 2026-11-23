# The UI pass: one look, and a guided setup

> Status: Phase 1 built (plan `docs/superpowers/plans/2026-11-19-ui-pass-phase-1.md`, decision log §34); phase 2a built (plan `docs/superpowers/plans/2026-11-20-ui-pass-phase-2a.md`, decision log §35); phase 2b next.
> Date: 2026-11-17
> Follows the rough-edges spec's (2026-11-16) "Out of scope: the setup screens and the UI design pass (next project)", and its "New users get a live check in the setup screens".

## Goal

Voisynk looks like it belongs on a Mac, the same in every window, and a new person is walked through setup one step at a time: what Voisynk does, the two permissions, where the panel shows, the shortcuts, and a first try. The menu bar icon says, at a glance, when the voice is still being set up or something needs attention.

The mockups approved in brainstorming are in [2026-11-17-ui-pass/](2026-11-17-ui-pass/) (HTML fragments made for the brainstorming preview, so their frame and some colours differ). Where a mockup and this spec disagree, this spec wins; the mockups that were later revised are noted under each section.

## Decisions

| Decision | Choice |
| --- | --- |
| The look | **Native Mac** (the user's choice): system font, system blue accent, white rounded groups of rows on a light grey window, the panel frosted. Rejected: warm "calm reading" paper tones; a bold dark-first brand look. |
| The spoken word's colour | **Stays yellow (#ffe066)**: it is also the colour drawn over the word in other apps (a setting), so both highlights match. Only the sentence band turns soft blue. |
| How the style is built | **Named values in `app.css` and a few small shared React parts**, with `lucide-react` (ISC licence) for icons. Rejected: Tailwind (changes how every window is written, a harder merge with rough-edges); a component library such as Radix (heavy for six small windows, and not Mac-like without restyling). |
| Setup | **Step by step** (the user's choice): Welcome → Permissions → Panel → Shortcuts → Try it. Rejected: one page; a checklist sidebar. |
| "Try it" before the voice is ready | **It waits, with Finish available** (the user's choice). A reading asked for before the voice is ready already starts once it is. Rejected: blocking Continue; skipping Try it. |
| The Shortcuts step | **Shows both, warns when one is taken, and records a new one** (the user's choice). It uses rough-edges' `unavailable` list and `pause_shortcuts`, so it is built after that merges. |
| When setup shows | **At each launch until it's finished** (the user's choice). People who already use Voisynk count as finished. |
| Where the panel shows | **Its own setup step, as pictures** (the user's request). **"Next to the pointer" is removed** everywhere (the user's choice); anyone who chose it gets "Next to the text". |
| How people learn the voice is ready | **A coloured dot on the menu bar icon and a line at the top of the menu** (the user's choice). Rejected: a macOS notification (one more permission); reopening the setup window by itself (pops up in the middle of other work). |
| Menu bar states | **The icon stays a template image; a separate coloured dot shows the state** (the user's choice): blue breathing while setting up, orange when something needs attention, red for a problem, green for an update to install. Stands still with Reduce Motion on. |
| The icon moving while reading | **Later, with the new logo.** The current logo is being replaced (the user found other apps using it), and its frames have to be drawn from the real shape. |
| Settings | **Tabs** (the user's choice): General, Highlight, Voice, Permissions, Updates. Rejected: one scrolling page. |
| Speech models | **A dropdown at the bottom of the Voice tab** (the user's choice), built now with Kokoro alone. Choosing, downloading and removing other models is its own project, when a second model is chosen. |
| The Voisynk window | **Removed** (the user's choice). It repeats the shortcut and Read clipboard, and a proper document reader is its own project when PDFs or EPUB are taken on. |
| The picker's "keep still" note | **Stays in the picker's hint**, as a second, softer line (the user's choice). Rejected: showing it in the panel while reading. |
| Order of the work | **Two phases, each merged on its own**: phase 1 touches nothing rough-edges changes; phase 2 starts after rough-edges merges. |

## Phase 1 (now, alongside rough-edges)

### 1. The shared style

Mockup: `1-style.html`.

**Named values** in `app.css`'s `:root`, for light and, under `prefers-color-scheme: dark`, dark:

| Name | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--bg` | `#f5f5f7` | `#1e1e20` | window background |
| `--group` | `#ffffff` | `#2a2a2d` | a group of rows |
| `--line` | `rgba(0,0,0,0.08)` | `rgba(255,255,255,0.08)` | group borders, row dividers |
| `--text` | `#1d1d1f` | `#f5f5f7` | text |
| `--text-soft` | `#6e6e73` | `#98989d` | secondary text |
| `--accent` | `#007aff` | `#0a84ff` | main buttons, progress, focus, recording |
| `--ok` | `#1e7b34` | `#32d74b` | "Allowed", "Ready" |
| `--warn` | `#c93400` | `#ffb340` | needs attention |
| `--problem` | `#d70015` | `#ff6961` | problems |
| `--button` | `#ffffff` | `#3a3a3d` | plain buttons, key caps |
| `--button-line` | `rgba(0,0,0,0.14)` | `rgba(255,255,255,0.1)` | their borders |
| `--word` | `#ffe066` | `#ffe066` | the spoken word (text on it stays `#1d1d1f`) |
| `--sentence` | `rgba(0,122,255,0.08)` | `rgba(10,132,255,0.14)` | the sentence band |

Sizes: title 20, step heading 15, body 13, small 12 (px, the system font); corners 6 (buttons), 9 (groups), 12 (panel, windows' inner boxes). Today's names `--bg-soft` and `--border` stay as aliases (of `--group` and `--line`) until phase 2 has moved every window over, so a window not yet restyled doesn't change.

**Shared parts**, in a new folder `apps/desktop/src/ui/`. Each does one thing and holds no app logic:

| Part | What it is |
| --- | --- |
| `Group`, `Row` | The rounded white box, and a row in it (label on the left, a control on the right, an optional second line under the label). Rows are divided by a line. |
| `Button` | A real `<button>`, `variant: "primary" \| "plain" \| "link"`. |
| `Icon` | The only place Lucide icons are imported (about a dozen, each imported by name), sized and coloured by CSS, `aria-hidden`. |
| `Status` | An icon and a word together ("Allowed", "Needs permission"), so colour is never the only sign. |
| `Keys` | A shortcut shown as key caps (`⌥ Space`), from `shortcutLabel`. |
| `Progress` | A thin bar; with a value and a maximum, or turning (no value). |

### 2. Setup

Mockups: `2-setup-flow.html` (screen 4's note was revised, below) and `3-ready-and-panel-step.html` (the Panel step; its "Next to the pointer" picture is gone).

The Welcome window becomes the setup window: still the `welcome` window, 520 × 560, not resizable, titled "Welcome to Voisynk". `welcome/Welcome.tsx` is replaced by a small step component per screen in `welcome/`, and one `Setup` that holds which step is showing. In phase 1 there are four steps ("Step 2 of 4"); phase 2 adds Shortcuts as the fourth of five.

**Every step** has, at the bottom, a strip and the buttons:

- **The voice strip.** While the voice is being set up: "Downloading the voice · 205 of 330 MB" and a bar (`setupCount`, and `welcomeLine`'s words for the other moments: "Installing the speech engine…", "Starting the voice. The first time takes about a minute…"). When it's ready: "Voice ready", in green. When setup fails or the voice stops: the problem's words in red, with today's actions (Try again, Report this problem) from `EngineActions`; the steps keep working.
- **Dots** for the steps, the current one in blue.
- **Back** (not on Welcome) and **Continue** (on Try it: **Finish** while the voice isn't ready, **Done** once it is).

**1 · Welcome.** An icon, "Welcome to Voisynk", "Reads text from anywhere aloud, highlighting each word as it's spoken.", and three lines, each with an icon:

- **Select text, press a shortcut.** In any app: a browser, a PDF, your email.
- **Or pick text on the screen.** For text you can't select, like in an image.
- **Stays on your Mac.** The voice runs on your Mac. Your text is never sent anywhere.

The icon is a placeholder until the new logo exists.

**2 · Permissions.** "Let Voisynk see your text" / "macOS asks you to allow these once. Open Settings, turn on Voisynk, then come back here." A group of two rows:

- **Accessibility**, "To read the text you select"
- **Screen Recording**, "To read text you pick on the screen"

Each shows `Status` ("Allowed"), or "Open Settings" when it isn't allowed; checked again when the window gets focus, as today. The rows are a new component, `permissions/PermissionRows.tsx`, built from the new parts; Settings keeps today's `PermissionList` until phase 2 moves it to the new rows, so Settings doesn't look half-new in between. Under the group: "You can allow these later in Voisynk's Settings." Continue always works.

**3 · Panel.** "Where should the panel show?" / "The panel shows the text and the controls while Voisynk reads." Five pictures in a grid, each a tiny screen with the panel drawn where it would be: **Next to the text** (selected by default, "Just below what you selected"), **Top left**, **Top right**, **Bottom left**, **Bottom right**. A click saves it at once (`update_settings` with the latest settings and the new `panelPosition`; one save at a time, the last click wins), and the picture gets a blue border. Under the grid: "You can change this later in Settings." The pictures are one component, `PanelPositionPicker`, used by Settings in phase 2. They are buttons in a radio group: arrow keys move between them, and each has its name as its label.

**4 · Try it.** "Try it."

- While the voice isn't ready: "Almost there: the voice is still being set up. This step starts by itself when it's ready.", the sample sentence greyed out, and the note **"You can finish now and start using Voisynk: anything you ask it to read starts as soon as the voice is ready. The dot on Voisynk's menu bar icon goes away when it's ready."** Button: **Finish**.
- When it's ready: "Select the sentence below, then press `⌥ Space`." (the person's own shortcut, as `Keys`), and the sentence "Voisynk reads any text you select, in any app, and highlights each word as it speaks." When a reading starts, a green line: "That's it. Do the same in any app." Button: **Done**.

The reading goes through the real shortcut and panel: selecting text in Voisynk's own window and pressing the shortcut is already handled (`give_front_back` skips Voisynk's own process). **Checked first on the Mac:** that the helper reads a selection in the setup window. If it doesn't, the setup window answers the shortcut itself: Rust tells it the shortcut was pressed while it had focus, and it reads its own selection through the path Read clipboard uses. Setup learns a reading started from the panel's existing `reading-started` event (which the panel sends with its label).

**Finishing.** Finish or Done marks setup finished and hides the window. Closing it with the window's close button doesn't; it shows again at the next launch, from Welcome.

**When setup shows.** A new key in the settings file, `setup`, beside `settings` (not part of `Settings`): `"started"` or `"finished"`. At launch:

| `setup` | The voice | Setup |
| --- | --- | --- |
| missing | never installed (`first_run`) | written `"started"`; shows |
| missing | installed (someone who used Voisynk before this version) | written `"finished"`; doesn't show |
| `"started"` | any | shows |
| `"finished"` | any | doesn't show |

A new command, `finish_setup`, writes `"finished"` (allowed in the `welcome` capability, with `update_settings`, which the Panel step needs).

### 3. The menu bar icon and its top line

Mockup: `4-menu-bar-states.html` (the moving bars are later, see Decisions; its orange example names Screen Recording, which no longer counts, below).

The icon stays the template image it is today, which macOS recolours to suit the menu bar. A **dot** sits on its bottom-right corner: a small layer added to the status item's button (`TrayIcon::with_inner_tray_icon` → `ns_status_item()`), 6 pt across, over the icon's corner. Checked on the Mac first: that it reads clearly on a light and a dark menu bar, over the current icon.

| State | Dot | The menu's top line |
| --- | --- | --- |
| Ready, nothing to say | none | none |
| Setting up (installing, downloading, starting, updating) | **blue**, breathing (opacity 1 → 0.35 → 1 over 1.6 s, a Core Animation animation; still with Reduce Motion on) | "Setting up the voice · 62%", "Updating the voice · 40%", "Starting the voice…" |
| Waiting for the internet, or Accessibility not allowed | **orange** | "Waiting for the internet…", "Accessibility isn't allowed. Open Settings…" (clicking it opens Settings at Permissions; in phase 1, the Settings window as it is) |
| Setup failed, or the voice stopped or failed | **red** | "Setup failed. Open Settings…", "The voice stopped. Restart" (clicking restarts it) |
| An update ready to install | **green** | (the Install item that exists today) |

When several apply, the most urgent shows: red, orange, setting up, update. The top line is greyed out (not clickable) only while setting up. Today's always-there "Engine: ready" line goes; the line shows only in the states above. The icon's tooltip says the same as the top line, or "Voisynk" when there's none.

Only Accessibility counts, and only once setup is finished (the user's choice, found in the final review): during setup its own Permissions step asks for it, so on a first launch the dot shows the voice's progress in blue rather than turning orange for the whole download. Reading a selection needs it. Screen Recording is only for picking from the screen, which some people never use, so its absence would leave the dot on for good; Settings and the picker's own message still say when it's missing. In phase 2 a shortcut taken by another app (rough-edges' `unavailable` list) is orange too: "⌥Space is used by another app. Open Settings…", to General.

What drives it: the engine status (already emitted as `engine-status`), the update state (`update-state`), and the permissions. Permissions are checked by the helper, so not on a timer: at launch, whenever a window that shows them gets focus (setup, Settings, as today), and when a reading fails for lack of one. The state is worked out by a pure function in a new `tray_status.rs` (inputs → dot and line), tested in Rust; `lib.rs` only listens and calls it.

### 4. Report this problem

Mockup: `5-report-window.html`. Same wording and behaviour; the new parts:

- The message in a `Group` with a warning icon.
- The note's box, "What will be sent" (a disclosure with a chevron), and "Nothing you've read is included." with a lock icon.
- **Send** is the primary button, **Cancel** / **Not now** plain.
- "Report sent. Thank you." with a green tick.

### Not touched in phase 1

`panel/`, `reader/`, `reading/` (setup reads its helpers, unchanged), `settings/` and `picker/`.

## Phase 2 (after rough-edges merges)

Starts with `feature/ui-pass` rebased on `main`.

### 5. The Shortcuts step

Mockup: `2-setup-flow.html`, screen 3. Setup becomes five steps. "Your shortcuts" / "Press these in any app. Click a shortcut to change it." A group of two rows, **Read selection** ("Reads the text you selected") and **Pick from screen** ("Drag a box around text on the screen"), each with the shortcut recorder below. When one is in rough-edges' `unavailable` list: "⌥Space is used by another app. Click it and choose another shortcut.", in red, under the group.

### 6. The shortcut recorder

Mockup: `8-settings-general-shortcuts.html` (left). Used by the Shortcuts step and the General tab, built from today's recording code in `SettingsWindow.tsx` (with rough-edges' `pause_shortcuts` / `resume_shortcuts`):

- The keys in a field with a small pencil icon; on hover, its border turns blue and a tooltip says "Click to change".
- Recording: blue border and ring, "Press keys…" and "Esc" in soft text.
- Under the group: "Click a shortcut, then press the new keys. Esc cancels."
- A ↺ button beside a shortcut that isn't the default ("Back to ⌥Space"), which puts the default back.
- Today's refusals ("needs a modifier" and the like) show under the row, as today.

### 7. The panel

Mockup: `6-panel.html`. Same size (420 wide, up to 480 high), parts and behaviour; new look:

- **Frosted background.** The window gets macOS's under-window blur (Tauri's window effects; `macOSPrivateApi` is already on and the panel already transparent), with the box at 78 % (light) / 72 % (dark) of `--bg` over it and a 12 pt corner. Checked on the Mac first: that the blur follows the rounded box and the panel's resizing, and that the bar (`fit_panel`) still fits.
- **Icons** for previous, play/pause, next, stop, shrink, expand and close (today ⏮ ⏸ ⏭ ⏹ ✕ and the arrows). Play is the round blue button, with today's turning ring while speech is on its way.
- Speed and voice as rounded pills (still `<select>`s underneath).
- A notice ("Nothing selected") with an icon; a problem with a warning icon, Open Settings, and the Report link.

### 8. Settings, in tabs

Mockups: `7-settings-tabs.html` (Highlight, Permissions, Updates), `8-settings-general-shortcuts.html` (General), `9-settings-voice.html` (Voice). Still the `settings` window, 520 × 600. A tab bar under the title (icon and name each), the window's title following the tab. Checkboxes become switches (`role="switch"`), still labelled by their text.

- **General.** Shortcuts (the recorder, the unavailable warning). Reading: "Start reading as soon as text is picked"; "Show the panel" as `PanelPositionPicker`. Startup: "Launch at login".
- **Highlight.** "In the app the text came from": "Highlight the spoken word", Style, Colour, "Show a band over the sentence". **Preview** (new): a one-line sample, "Voisynk reads each word aloud.", drawn with the chosen style, colour and band, changing as they do.
- **Voice.** Speech engine: the status with an icon (green ready, blue setting up with its progress, red with the problem and Report), Restart and today's actions; "Runs on". Saved speech: the cache row as today. **Speech model**: a dropdown with Kokoro alone, and under it its description ("Natural-sounding English voices · 28 voices · 330 MB"). The dropdown is our own pop-up (a button and a menu list with arrow keys, Return and Esc), because a native `<select>` can't later show a download's progress or a remove button; today it lists Kokoro as "In use".
- **Permissions.** "Voisynk needs these to read the text you select, and the text you pick on the screen." and the same rows as setup (`PermissionRows`); `PermissionList` is removed.
- **Updates.** The version, "Check for updates automatically", the status line and its button (Install is the primary button), the notes. Wording from `updateSummary`, unchanged.

Anything that opens Settings for a reason opens the right tab: the menu's permission line → Permissions; an update → Updates (today's scroll to the Updates section); engine problems → Voice.

### 9. The screen picker

Mockup: `10-picker.html` (option A). The screen dims slightly (`rgba(0,0,0,0.25)`); the box is system blue, 2 pt, with 4 pt corners and a faint blue fill. The hint is one dark rounded box below the menu bar, as today:

- **Line one:** an icon and "Drag a box around the text to read", with **Esc** as a key cap, "to cancel".
- **Line two,** smaller and softer, with a hand icon: "Keep the page still while it's read: the highlight stops if it scrolls or moves".

### 10. "Next to the pointer" goes

`PanelPosition::Pointer` is removed; `"pointer"` in a stored settings file reads as `Text` (`#[serde(alias = "pointer")]`), so it moves to "Next to the text". "Next to the text" still uses the pointer when the text's position isn't known (Read clipboard), as today. Settings' list loses it.

### 11. The Voisynk window goes

The menu item "Open Voisynk window…", the `reader` window, `reader.html`, `reader/`, its capability, and the code only it uses (opening a text or Markdown file, `read_text_file` and its file dialog) are removed. "Read clipboard" stays in the menu. The rough-edges engine-restart rule ("only the reading being listened to is made again at once") then applies to the panel alone.

### 12. The last of the old style

With every window moved over, the aliases `--bg-soft` and `--border` and the old classes (`settings-row`, `settings-soft`, …) go.

## Error handling

| What | What happens |
| --- | --- |
| The settings file can't be read or written when setup checks `setup` | Setup shows if the voice was never installed (as today); `finish_setup` failing is logged and setup shows again next launch. |
| Saving the panel position fails | The picture goes back to what's saved, and the reason shows under the grid in red with Report, as Settings does today. |
| The permissions can't be checked | Setup's and Settings' rows say so, with Report, as today; the menu shows no permission state. |
| The dot can't be added (no status item) | The menu's top line still says the state; logged once. |
| Reduce Motion is on | The blue dot doesn't breathe; nothing else moves. |
| The voice fails during setup | The strip shows the problem and its actions; Continue still works; Try it says the voice isn't ready. |
| Rough-edges isn't merged when phase 1 is | Phase 1 doesn't use any of it. |

## Testing

- **Vitest:** which step setup shows and the buttons for each (Finish/Done by the voice's state); the strip's line for every engine state; `PanelPositionPicker` (default, a click saves once, arrow keys); the shared parts' roles and labels (`Status` has words, icons are hidden from screen readers); Report's buttons as today. Phase 2: the recorder (hover, recording, refusal, ↺), the tabs and which tab "open for a reason" lands on, the Highlight preview following the settings, the model dropdown's keys.
- **Rust:** `tray_status` (each state, which wins, the line's words); `setup` at launch (the four rows of the table); `finish_setup`; phase 2: `"pointer"` read as `Text`, the `reader` window gone from the capability tests.
- **On the user's Mac** (`tauri dev`, from the `ui-pass` worktree; to see setup again, set `setup` to `"started"` in the settings file):
  1. A first launch (remove the app's data folder): setup opens at Welcome; the strip counts the download; the menu bar icon has a breathing blue dot and the menu says "Setting up the voice · n%".
  2. Permissions: Open Settings for each, allow it, come back: the row says "Allowed" without a click.
  3. Panel: choose Top right, then read something: the panel shows top right.
  4. Try it before the voice is ready: Finish; quit and reopen: setup doesn't show. Press ⌥Space on some text: it reads once the voice is ready; the dot goes.
  5. Try it once ready: select the sentence, ⌥Space: the panel reads it, and the green line shows.
  6. Close setup halfway with the close button, reopen Voisynk: setup shows again.
  7. Turn off the Wi-Fi during the download: the dot turns orange, the menu says so; on again: blue.
  8. Turn on Reduce Motion: the dot stops breathing.
  9. Report this problem (from a problem): the new look; Send works as before.
  10. Phase 2: the panel's blur over a light and a dark app, in the bar and full; each Settings tab; change a shortcut from General and from setup; the ↺; the Highlight preview; the picker's hint; "Open Voisynk window…" is gone.

## Out of scope

- The new logo, and the icon moving while reading (with the new logo).
- Choosing, downloading and removing other speech models (its own project).
- A document reader for PDFs and EPUB (its own project).
- The accent colour following the new logo (revisit with it).
