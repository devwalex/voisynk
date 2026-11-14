# Report this problem

> Status: Approved in brainstorming; waiting for the user's review of this spec.
> Date: 2026-11-14
> Follows §31's "Found while checking: the log quotes what people read" and its "Still open: reporting a problem from the app".

## Goal

When something goes wrong that shouldn't, the person can send a report with one click, and you can debug it. Nothing they've read is ever in it. They see exactly what's sent before it goes, and nothing leaves the Mac unless they click Send. If the Mac is offline, the report waits and goes out by itself once it's back online. If Voisynk itself quits unexpectedly, the next launch offers to report that too.

## Decisions

| Decision | Choice |
| --- | --- |
| Where reports go | **Sentry**: grouping, counts per version, and a free plan. Rejected: email (the person has to send it), GitHub issues (needs an account, and is public). |
| How the app talks to Sentry | **One HTTP request per report, built by the app**, to Sentry's envelope endpoint. What's sent is exactly the text in the preview, byte for byte. Rejected: Sentry's Rust SDK (built to collect things by itself; each of those has to be switched off and kept off; about 40 more crates); Sentry's JavaScript SDK (collects browser details and console messages, and our errors happen in Rust too). |
| When it's sent | **Only after the person clicks Send.** Nothing is captured or sent by itself. A report that waits for the internet was already sent by that click. |
| Offline | **The report waits on the Mac and goes out once the Mac is online**, with no message about it. The window says "Report sent. Thank you." online or offline (only a Mac that can't store the report says otherwise, below). Nothing about waiting reports appears in Settings, and a waiting report can't be cancelled: clicking Send means send. Rejected: "Couldn't send, Try again" (the person has to come back); a "Save report…" file (close to the "copy the logs" step this replaces). |
| Which errors offer Report | **Only the ones that shouldn't happen** (listed below). Each message is marked reportable or not where it's written, never guessed from its wording. |
| What's in a report | The plain message, its detail, up to 80 cleaned log lines before it, the engine's last start line, descriptions of the text (never the text), the Voisynk and macOS versions, the Mac model, and the person's note if they wrote one. No user, device name or IP address. |
| Read text | **Marked where it's written, removed when a report is built**, plus a second pass over lines we didn't write. Proven by a test that sends a made-up sentence through the real engine. Rejected: keeping only lines whose shape we know (it drops tracebacks and library errors, which are often the point). |
| The text itself | **Never sent, not even as an opt-in.** A description of it (length, writing systems, kinds of characters) stands in. |
| Crashes | **"Voisynk quit unexpectedly last time"** at the next launch, from a "running" note a normal quit removes, plus where in the code it stopped when the bug is in Voisynk's Rust. Asked once per crash. |
| A build without the Sentry key | **No Report buttons, no crash question, nothing sent**, like a build without the update key. |

## What the person sees

### The Report button

Next to a reportable error, where Retry, Restart or Repair are now: the reading panel's status line, Welcome and Settings. It's a new `EngineAction`, `"report"`, and the same button for the other reportable errors in those windows. Once a problem's report is sent, its button goes away.

### The report window

A small window of its own (`report.html`, label `report`, about 440 × 420, not resizable; its own capability file, `report.json`). One window at a time: a second Report replaces what it shows.

```
┌ Report this problem ─────────────────────────┐
│ The speech engine stopped unexpectedly.      │
│                                              │
│ What were you doing? (optional)              │
│ ┌──────────────────────────────────────────┐ │
│ │                                          │ │
│ └──────────────────────────────────────────┘ │
│                                              │
│ ▸ What will be sent                          │
│                                              │
│ Nothing you've read is included.             │
│                          [Cancel]  [Send]    │
└──────────────────────────────────────────────┘
```

- **The note:** up to 1,000 characters.
- **"What will be sent"** opens to show the report exactly as it will be sent: the message, the detail, the lines, the descriptions, the versions and the Mac model, as plain text in a scrolling box. The note shows at its end as it's typed.
- **After Send:** "Report sent. Thank you.", and the window closes by itself after 2 seconds. This happens whether or not the Mac is online.
- **Cancel** closes the window. Nothing is stored.

### After a crash

At launch, if Voisynk ended unexpectedly last time, the report window opens with "Voisynk quit unexpectedly last time." as its message, and **Not now** in place of Cancel. Not now forgets that crash; it isn't asked again.

## Which errors offer Report

| Offer Report | Don't (the cause is known; a report wouldn't help) |
| --- | --- |
| The speech engine stopped unexpectedly · Couldn't start the speech engine · Couldn't set up the speech engine | Anything ending "Check your internet connection" (the voice, the engine, the update server) |
| Couldn't remove the old speech engine · Part of Voisynk is missing | Your Mac's disk is full |
| The speech engine couldn't read this · Couldn't play the speech · Couldn't read / clear the speech cache · Couldn't get the voices | A shortcut another app already uses |
| Couldn't download the voice. Try again. (not the internet one) | Files: not allowed to open, no longer there, not plain text, couldn't open |
| The update couldn't be verified · Couldn't get the update. Try again later. | Anything the person cancelled |
| Couldn't get the selected text · Couldn't read the screen · Couldn't check the permissions | "Voisynk needs the internet once…" (waiting, not failing) |
| Couldn't load the settings · Couldn't get the voice's status · Couldn't change launch at login | |
| Voisynk quit unexpectedly last time | |

Each reportable one has a short **kind**, used to group reports in Sentry and to label them: `engine-stopped`, `engine-start`, `engine-setup`, `engine-remove-old`, `missing-part`, `engine-read`, `audio-play`, `cache-read`, `cache-clear`, `voices`, `voice-download`, `update-verify`, `update-get`, `helper-selection`, `helper-screen`, `helper-permissions`, `settings-load`, `voice-status`, `launch-at-login`, `crash`.

## How it works

### A problem (`report.rs`, new)

Today a detail goes to the log through `log_detail` (Rust) or `logDetail` → `log_note` (the windows). A reportable error goes through a new sibling instead:

- **Rust:** `log_problem(app, kind, shown, detail) -> Option<ProblemId>`.
- **Windows:** `logProblem(kind, shown, detail)` in `tauri.ts`, through a new `log_problem` command, returning the id or null. Allowed for the panel, Settings and Welcome.

Each one:
1. writes the detail to the engine log as `log_detail` does;
2. notes **where the log ends right after that line** (its byte length);
3. keeps a `Problem { id, kind, shown, detail, at, log_end }` in memory (the last 20);
4. returns its id, or **None when the build has no Sentry key**. No id, no button.

Statuses and messages that carry a reportable failure carry its id beside them (for example `InstallFailed { error, problem }`, and the reading side's `{ shown, problem }` from `plain.ts`). Non-reportable errors keep using `log_detail` / `logDetail`, so nothing reportable can be added by accident: a new reportable error needs a kind.

The lines are taken at the moment of the error (up to `log_end`), so a report clicked ten minutes later is still about that error.

### Building a report (`report.rs`)

`report_preview(id)` (a command, for the report window) builds the text that will be sent:

```
The speech engine stopped unexpectedly.
Detail: The engine exited with status 9

Voisynk 0.2.0 · macOS 15.6.1 · Mac15,3 (Apple M3)

── The engine's last start ──
18:41:02  engine on http://127.0.0.1:53211 · device mps · cache ~/Library/Caches/Voisynk/speech

── The log before it (80 lines) ──
…
── 18:43:36 · New reading from Safari · af_heart · 1,204 characters ──
   about: 1,204 characters · Latin · numbers, a web address · longest word 14 letters
18:43:36  made 82 characters in 0.7s · [text]
…

── Your note ──
It stopped after I switched voices.
```

- **The lines:** the 80 lines that end at `log_end`; then the most recent line starting with `engine on` before them, if it isn't among them; then the whole thing is cut from the top to 16 KB.
- **Cleaning** (one function, `clean(line)`, used for log lines, the detail, and a crash's message):
  1. Everything between `«` and `»` becomes `[text]`. A line that opens `«` but never closes it is cut at the `«`.
  2. A reading header's quote line (three spaces, then `«`) is dropped.
  3. In what's left, anything inside `"…"` or `'…'` becomes `[text]`. This is the second pass, for Python errors and libraries' warnings, whose messages might hold a piece of the text. Traceback frame lines (`  File "…", line N, in name`) keep their file path.
  4. The home folder (`$HOME`, and `/Users/<name>`) becomes `~`.
- **Versions:** Voisynk's from the app; macOS from `sysctl kern.osproductversion`; the Mac model from `sysctl hw.model` and the chip from `sysctl machdep.cpu.brand_string`. The device (cpu, mps) is read from the engine's start line.

### Marking read text where it's written

Every place that writes read text to the log wraps it in `«…»`, through one function per language:

- **Engine (`server.py`):** `quote(text)` returns `«…»`, and is used by "made … characters", both "from the cache" lines, and Kokoro's "no word timestamps" warning (`kokoro_engine.py`, today `%r` of `text[:60]`).
- **App (`logbook.ts`):** the reading header's quote line, `   «…»`.
- **Inside the text,** `«` and `»` become `‹` and `›` before it's wrapped, so the text can't end the marker early.

The log on the Mac keeps its quotes, so "Show log" in Settings still shows how each reading starts. Only reports leave them out.

### Describing the text, without the text

A description line says what kind of text it was:

```
about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters
```

- **Characters:** the length.
- **Writing systems:** from each letter's Unicode script, in order of how many letters use it: Latin, Cyrillic, Greek, Arabic, Hebrew, Devanagari, Chinese/Japanese (Han, Hiragana, Katakana), Korean, Thai, other.
- **Contains,** only those present: numbers, a web address, an email address, emoji, symbols, accented letters, line breaks.
- **Longest word:** in letters.

Written in two places:
- **The reading header** gets it on the line after its quote line (`logbook.ts`, `describe(text)` in a new `reading/describe.ts`). It isn't marked, so reports keep it.
- **The engine** logs it when making a piece fails (`server.py`, before `log.exception`: `piece that failed: about: …`, from `describe(text)` in a new `describe.py`).

Both are tested against one shared list of example texts and their expected descriptions (`adapters/speech/kokoro/tests/describe_examples.json`, read by both test suites), so they always agree.

### The waiting list and the sender (`report.rs`)

`send_report(id, note)` (a command) builds the report as the preview did, adds the note, stores it, wakes the sender, and returns at once. The window then says "Report sent. Thank you."

- **Stored** one per file: `<app data>/reports/<event id>.json`, holding the Sentry event exactly as it will be sent. Written to a `.part` file, then renamed, so a half-written report is never sent.
- **The event ID** is made when the report is stored (32 hex characters), so a report Sentry got but whose answer was lost is counted once.
- **The sender** is one thread. It tries every waiting report, oldest first:
  - at launch;
  - when a report is stored;
  - every 30 s while any are waiting, once the Sentry host answers on port 443 (`engine::reachable`, as the wait for the internet does).
- **Each try,** 15-second timeout:

| Sentry's answer | What happens |
| --- | --- |
| 200 | Deleted. |
| No connection, timeout, 429, 5xx | Kept for the next try. A 429's `Retry-After` is respected. |
| Any other 4xx (refused) | Deleted; the status and Sentry's reason, cut to 200 bytes, go to the log. |

- **Deleted unsent:** after 30 days (Sentry doesn't accept events much older), and the oldest beyond 10 waiting.
- **Quitting** doesn't wait for the sender; whatever's left goes at the next launch.

### What's sent to Sentry

A POST to `https://<host>/api/<project>/envelope/`, with `X-Sentry-Auth: Sentry sentry_version=7, sentry_key=<public key>, sentry_client=voisynk/<version>`. The body is an envelope: its header (`event_id`, `sent_at`), an item header (`{"type":"event"}`), and the event:

| Field | Value |
| --- | --- |
| `event_id` | the stored ID |
| `timestamp` | when the error happened (not when it's sent) |
| `level` | `error` (`fatal` for a crash) |
| `platform` | `other` |
| `release` | `voisynk@0.2.0` |
| `environment` | `production`, or `development` for a dev build |
| `message` | the plain message |
| `fingerprint` | `[kind]` |
| `tags` | `kind`, `macos`, `mac_model`, `chip`, `device` |
| `extra` | `detail`, `lines`, `note` (the cleaned text, as in the preview) |

No `user`, `server_name`, `contexts` or `request`. The HTTP request is made with `reqwest`, already built for the updater, added as our own dependency at the version and features already in `Cargo.lock`.

**The Sentry key** (the DSN) is read when the app is built: `option_env!("VOISYNK_SENTRY_DSN")`. A build without it can't report. The DSN is public by design (it can only send events); it isn't committed, so forks don't send to this project.

**In Sentry, once:** turn on the project's "Prevent Storing of IP Addresses". Sentry sees the address a report comes from, and this setting stops it keeping it.

### Crashes (`report.rs`, `lib.rs`)

- **At launch,** before anything else writes to the log, the app looks for `<app data>/running`. Then it writes it (holding the process id and start time), and removes it on a normal quit (`RunEvent::Exit`).
- **If it was there,** the last run ended some other way: a panic, a native crash, being killed for memory, a Force Quit or a power cut. A crash problem (`crash`) is made from:
  - the panic note, if there is one;
  - the 80 log lines that end where the log ended at launch, and the engine's last start line;
  - the versions.
  
  The report window opens with it.
- **A panic in Voisynk's Rust** is also written down by a panic hook, as `<app data>/crash.json`: the time, where in the code (file and line), and the panic's message after `clean`. Release builds keep the default (unwind), so the hook always runs.
- **Not now, Send or closing the window** removes `crash.json`. The crash isn't asked about again.
- **A build without the Sentry key** still keeps the note (so a crash isn't mistaken later) but never opens the window.

### Privacy wording

- **README:** "Voisynk sends nothing by itself. If something goes wrong, you can send a report: you see all of it first, and it never includes what you've read."
- **The decision log, §32:** this design, and the one setting in Sentry.

## Error handling

| What | What happens |
| --- | --- |
| Offline at Send | "Report sent. Thank you."; sent within about 30 s of the Mac being online while Voisynk runs, or at its next launch. |
| Sentry is down or asks to wait | Kept; tried again later. |
| Sentry refuses a report | Deleted; the reason goes to the log. |
| Voisynk quits while sending | The report stays; the event ID makes a second arrival count once. |
| The reports folder can't be written | "Couldn't send the report. Try again." in the window, and the reason goes to the log. Not reportable. |
| The log can't be read when building | The report goes without lines, saying "(the log couldn't be read)". |
| The problem is no longer in memory (more than 20 since) | Its button stays, but the window says "This problem is too old to report. If it happens again, report it then." |
| A Force Quit or power cut | Asked as a crash; Not now costs one click. |
| A build without the Sentry key | No Report, no crash question; waiting reports from an earlier build stay until a build with the key runs, or expire. |

## Testing

- **Rust:**
  - `clean`: marked text, an unclosed marker, the header's quote line, quoted text in other lines, a traceback frame kept, the home folder, nothing else changed;
  - choosing the lines: 80 ending at `log_end`, the engine's last start added once, the 16 KB cut, a log shorter than 80 lines, an unreadable log;
  - the event's JSON and the envelope, field by field; no `user`, `server_name` or `request`;
  - the waiting list, with a fake Sentry (a local HTTP server in the test): 200 deletes; no connection, 429 and 503 keep; 400 deletes and logs; 30 days; the cap of 10; a `.part` file is never sent; the same event ID is kept across tries;
  - no key: `log_problem` returns None, and nothing is stored or sent;
  - the crash note: written at launch, removed on a normal quit, found at the next launch; `crash.json` from a panic in a child process; removed after Not now.
- **Engine (pytest):** `quote` wraps and swaps `«»`; every log call that writes text uses it; `describe` against the shared examples; a failed piece logs its description.
- **The test that proves it (Rust, run with the engine's `.venv`, like the existing engine tests):**
  1. Start the real engine, and read a made-up sentence ("Quorvel bramishes the tindlewort at Plaxmouth") with a forced failure.
  2. Write the reading header as the app does.
  3. Build the report from that log.
  
  It fails if any word of the sentence appears in the report.
- **Desktop (Vitest):**
  - `describe` against the shared examples;
  - the header's quote line in `«»` and its description line;
  - which messages offer Report (each kind in the table, and each "don't");
  - the report window: the note's limit, "What will be sent" shows the preview and the note, "Report sent. Thank you." after Send, offline included;
  - the crash question's Not now.
- **On a Mac, with your Sentry project** (`VOISYNK_SENTRY_DSN` set for `tauri dev` and a test build):
  1. **Online:** force an engine failure (kill the engine process twice), click Report, open "What will be sent", type a note, Send. It shows in Sentry within a minute, with no IP address and nothing from the reading.
  2. **Offline:** Wi-Fi off, force it again, Send: "Report sent. Thank you." Wi-Fi on: it arrives within about a minute, with the time of the error.
  3. **Crash:** a test build with a hidden panic trigger (only in builds made with `VOISYNK_TEST_CRASH`); trigger it, open Voisynk again: "Voisynk quit unexpectedly last time." Send, and it shows in Sentry with the file and line.
  4. **No key:** a build without `VOISYNK_SENTRY_DSN` shows no Report buttons.

## You'll need

- A free Sentry account and one project (platform "Other"). Its DSN goes in `VOISYNK_SENTRY_DSN` when building.
- "Prevent Storing of IP Addresses" turned on in that project's settings.

## Out of scope

- Native crash stacks (from macOS's crash reports). A native crash is still asked about, with its log lines, but without a stack.
- Reports from the macOS helper's own crashes, beyond the helper failure the app already shows.
- Any analytics or usage counts.
- Intel Macs, Windows and Linux.
