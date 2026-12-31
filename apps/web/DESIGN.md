---
name: Voisynk
description: The website for Voisynk, which reads any text aloud and highlights each word as it is spoken.
colors:
  page: "#f6f7fb"
  card: "#ffffff"
  line: "#e3e7ef"
  ink: "#0b1220"
  ink-2: "#3a4458"
  ink-3: "#5c6578"
  unlit: "#c3c9d4"
  brand: "#0054df"
  bright: "#0b82fb"
  mark: "#ffe066"
  hero-l2: "#0054df"
  feat-out: "#eef1f7"
  note-bg: "#eef5ff"
  note-line: "#d5e5ff"
  page-dark: "#060a14"
  card-dark: "#0d1322"
  line-dark: "#1b2336"
  ink-dark: "#f2f5fb"
  ink-2-dark: "#b4bdcd"
  ink-3-dark: "#858fa3"
  unlit-dark: "#2b3447"
  link-dark: "#0b82fb"
  hero-l2-dark: "#9fc8ff"
  feat-out-dark: "#0a0f1c"
  note-bg-dark: "#0b1730"
  note-line-dark: "#16305e"
  night: "#040814"
  night-tile: "#050a19"
  white: "#ffffff"
  ok-green: "#16a34a"
  ok-green-night: "#4ade80"
typography:
  display:
    fontFamily: "Inter, sans-serif"
    fontSize: "clamp(2.6rem, 7vw, 5.75rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.04em"
    fontFeature: "\"cv11\", \"ss01\""
  page-title:
    fontFamily: "Inter, sans-serif"
    fontSize: "clamp(2.6rem, 5.6vw, 4.4rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Inter, sans-serif"
    fontSize: "clamp(34px, 4.4vw, 56px)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  big-read:
    fontFamily: "Inter, sans-serif"
    fontSize: "clamp(28px, 3.6vw, 46px)"
    fontWeight: 600
    lineHeight: 1.32
    letterSpacing: "-0.025em"
  prose-headline:
    fontFamily: "Inter, sans-serif"
    fontSize: "clamp(28px, 3vw, 36px)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Inter, sans-serif"
    fontSize: "19px"
    fontWeight: 650
    letterSpacing: "-0.015em"
  lead:
    fontFamily: "Inter, sans-serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "Inter, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.55
    fontFeature: "\"cv11\", \"ss01\""
  label:
    fontFamily: "Inter, sans-serif"
    fontSize: "15px"
    fontWeight: 500
  small:
    fontFamily: "Inter, sans-serif"
    fontSize: "13.5px"
    fontWeight: 550
  mono:
    fontFamily: "ui-monospace, \"SF Mono\", Menlo, monospace"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  control: "7px"
  key: "8px"
  field: "10px"
  window: "16px"
  table: "18px"
  card: "20px"
  figure: "22px"
  tile: "24px"
  section-card: "26px"
  feature: "28px"
  pill: "999px"
spacing:
  gutter: "clamp(20px, 4vw, 48px)"
  container: "1200px"
  section: "clamp(96px, 12vw, 160px)"
  block: "48px"
  grid: "20px"
  grid-tight: "14px"
  doc-gap: "clamp(32px, 6vw, 88px)"
  prose-section: "80px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 26px"
    height: "54px"
  button-primary-dark:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
  button-primary-night:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
  button-ghost:
    rounded: "{rounded.pill}"
    padding: "0 26px"
    height: "54px"
  button-line:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 26px"
    height: "54px"
  nav-link:
    textColor: "{colors.ink-3}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "8px 12px"
  nav-cta:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.page}"
    rounded: "{rounded.pill}"
    padding: "9px 17px"
  chip:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink-2}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "30px"
  feature-card:
    backgroundColor: "{colors.feat-out}"
    rounded: "{rounded.feature}"
    padding: "8px 8px 26px"
  quick-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.card}"
    padding: "20px 20px 22px"
  release-card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.tile}"
    padding: "28px 30px"
  copy-field:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.field}"
    padding: "10px 10px 10px 14px"
  toc-link-now:
    textColor: "{colors.ink}"
    rounded: "5px"
    padding: "4px 6px"
  night-tile:
    backgroundColor: "{colors.night-tile}"
    rounded: "{rounded.section-card}"
    padding: "36px"
---

# Design System: Voisynk

## Overview

**Creative North Star: "The Page That Reads Itself"**

Voisynk's site is a pale, glass-light world by day and a deep navy world by night, lit from below by soft blue light, with one thing in it that is yellow: Voisynk's reading highlight, moving word by word. Everything on the site is arranged so that the highlight can do on the page what the app does on a Mac: the hero headline reads itself, "Hear it" plays the headline in Voisynk's real voice with the words lit in step, the big paragraph lights as you scroll, sub-page titles read themselves once, the side menu marks the section being read, and the 404 line stops on its missing word.

The product is shown, never drawn at. The MacBook, menu bar, Dock, Notes window, Finder disk-image window, first-open alert, Settings window and reading bar are built in HTML and CSS at macOS 26's own proportions, with the real exported app icons and SF Symbols (`public/mac/`, masked by the `.sf` rule in `src/styles/home.css`). They are pictures: hidden from screen readers, with one sentence of description each. Around them the page is quiet: one sans (Inter), generous section spacing, large soft-cornered cards, thin hairlines, and shadows that are long and faint.

Motion only ever shows reading or answers a real interaction. Loops run only while on screen and pause when the page is hidden; Reduce Motion shows each finished state. The footer is always night, whatever the theme.

Rejected looks, confirmed in the direction contract (`.impeccable/surfaces/src-pages-index-astro.md`): the "Synced lyrics" look (karaoke lines on a flat blue background), generic SaaS gradients, and drawn approximations of Mac icons.

**Key Characteristics:**
- Light by default, dark from the system or the switch, footer always night.
- One yellow, the reading mark, and it appears where reading happens.
- Real macOS scenes as aria-hidden pictures, with real icons and SF Symbols.
- Inter for everything, bold and tightly tracked at display sizes.
- Pills for actions, 20 to 28px corners for cards, hairline borders.
- Motion that reads or responds, and nothing else; finished states under Reduce Motion.

## Colors

A cool blue-white neutral system with two blues and a single warm yellow, mirrored into navy for the dark theme. All tokens live in `src/styles/base.css` (`:root`, `:root[data-theme="dark"]` and the same values again under `@media (prefers-color-scheme: dark) :root[data-theme="system"]`); the sub-page tints are in `src/styles/pages.css`.

### Primary
- **Voisynk Blue** (`brand`, #0054df): the brand blue. The second line of the hero headline (`--hero-l2`), links in light mode (`--link`), and the deep end of every blue glow.
- **Bright Blue** (`bright`, #0b82fb): the light the world is lit by. The radial glows under the hero, the footer and the step art, the Play disc in "Hear it" and the film button, the scene-toggle progress line, focus rings, and links in dark mode.

### Secondary
- **Reading Yellow** (`mark`, #ffe066): Voisynk's highlight. Behind the word being read in the hero, the sub-page titles (`.rw`) and the big paragraph (at 75%); behind the side menu's current section (at 70%); the 404's gap once the reading reaches it; and text selection (`::selection`). Text on it is always Ink (#0b1220), in both themes.

### Neutral
- **Paper** (`page`, #f6f7fb) / **Night Page** (`page-dark`, #060a14): the page background.
- **Card White** (`card`, #ffffff) / **Card Navy** (`card-dark`, #0d1322): cards, tables, the copy field, the pressed track of toggles.
- **Hairline** (`line`, #e3e7ef) / `line-dark` (#1b2336): every border and divider.
- **Ink** (`ink`, #0b1220) / `ink-dark` (#f2f5fb): headings, strong text, the dark button.
- **Ink 2** (`ink-2`, #3a4458) / `ink-2-dark` (#b4bdcd): body text (the body's default colour).
- **Ink 3** (`ink-3`, #5c6578) / `ink-3-dark` (#858fa3): nav links, captions, dates, the side menu at rest.
- **Unlit** (`unlit`, #c3c9d4) / `unlit-dark` (#2b3447): the big paragraph's words before the scroll reaches them (only under `.js`).
- **Feature Tray** (`feat-out`, #eef1f7) / `feat-out-dark` (#0a0f1c): the outer tray of each feature card and the What's new update box.
- **Note Blue** (`note-bg` #eef5ff, `note-line` #d5e5ff, dark #0b1730 / #16305e): Help's notes.
- **Night** (`night`, #040814): the closing call and footer, in both themes, under a 900 x 420 bright-blue glow at 45%. Text there is white at 72%, links white at 66%, the small print white at 42 to 50%.
- **Night Tile** (`night-tile`, #050a19): the dark privacy tile on the home page and Privacy's "In short" box, with a #141c30 / #16213a edge so it still shows on the dark page.
- **Done Green** (`ok-green`, #16a34a; `ok-green-night` #4ade80 on night tiles): the "never" ticks, the version chip's dot, a Copy button that has copied.

The hero, the sub-page heads and the stages behind drawn windows use gradient tokens, not flat colours: `--hero-bg`, `--head-bg` (pages.css) and `--stage-bg`, each a bright-blue radial glow over a pale blue (light) or navy (dark) wash. The hero's and footer's floating dust is drawn on canvas in `--dust` (0, 84, 223 light; 190, 220, 255 dark).

The drawn macOS scenes carry their own colour set (`--win-*`, `--menu-*`, `--app-*` in base.css): macOS's own window greys, system blue (#0a84ff / #007aff), the traffic lights, the Notes folder gold and Notes' yellow selection (`--win-sel`). These are the Mac's colours, shown as pictures; they are not the site's palette and do not leave the drawings. The feature card's four highlight swatches (Yellow, Blue, Green, Pink in `src/components/home/Features.astro`) are the app's own highlight colours, shown as a setting.

### Named Rules
**The One Yellow Rule.** Reading Yellow (#ffe066, or a `color-mix` of it) is the only yellow on the site's own surfaces, and it marks reading: a word being read, the section being read, the gap the reading stops on. Never use it for emphasis, badges or decoration on a new surface.

**The Ink On Yellow Rule.** A word under the mark is always Ink (#0b1220), in both themes. The mark is light; it never carries white text.

**The Night Footer Rule.** The closing call and the footer are always Night (#040814) with white text, whatever the theme. Their colours are literals in base.css, not theme tokens, so a theme change never reaches them.

## Typography

**Display Font:** Inter (self-hosted variable 400 to 700, `public/fonts/inter-latin*.woff2`, with sans-serif)
**Body Font:** Inter
**Label/Mono Font:** ui-monospace, "SF Mono", Menlo (only for the uninstall command, paths and inline code)

**Character:** One sans for everything, tuned with Inter's `cv11` and `ss01` alternates (set on `body`). Inter also stands in for the macOS system font inside the drawn windows. Large type is bold and tightly tracked; body text is relaxed at 1.55.

### Hierarchy
- **Display** (700, clamp(2.6rem, 7vw, 5.75rem), 1.02, -0.04em): the hero headline only. Two lines; the first is balanced (`text-wrap: balance`), the second is Voisynk Blue (light) or #9fc8ff (dark). `src/styles/home.css`.
- **Page title** (700, clamp(2.6rem, 5.6vw, 4.4rem), 1.02, -0.04em, max 14em): the sub-page titles, which read themselves once. The 404 line uses clamp(2.4rem, 6vw, 4.6rem), 1.04. `src/styles/pages.css`.
- **Headline** (700, clamp(34px, 4.4vw, 56px), 1.05, -0.035em): every home section's h2 and the closing call.
- **Big read** (600, clamp(28px, 3.6vw, 46px), 1.32, -0.025em, max 22em): the scroll-lit paragraph under the hero.
- **Prose headline** (700, clamp(28px, 3vw, 36px), 1.1, -0.03em): a sub-page section's h2. Prose h3 is 19px 650.
- **Title** (650, 18.5 to 24px, -0.015 to -0.02em): card and tile headings (feature 18.5px, step 19px, release card 26px, privacy tile 24px).
- **Lead** (400, 19px; clamp(17px, 1.5vw, 20px) under titles, max 33 to 36em): the sentence under a heading.
- **Body** (400, 17px, 1.55): all reading text; prose is capped at 46em. Card text runs 15 to 15.5px.
- **Label** (500 to 600, 14.5 to 15px): nav links, buttons (17px 600 for the large pill buttons), FAQ questions (17 to 18px 600).
- **Small** (550, 12.5 to 13.5px): chips, table heads, the side menu's "On this page" heading (12.5px 650, sentence case).

### Named Rules
**The Display Ceiling Rule.** Display type is never larger than 6rem (the hero stops at 5.75rem) and never tracked tighter than -0.04em.

**The Sentence Case Rule.** No uppercase labels, no letter-spaced eyebrows, no gradient text. Headings say what the section is in plain words.

## Layout

One centred container (`.wrap`, max 1200px, side padding clamp(20px, 4vw, 48px), `src/styles/base.css`). Home sections stack as `main > section.wrap`, each opening with clamp(96px, 12vw, 160px) of space above; a section's heading sits 48px above its grid. Card grids use 18 to 20px gaps: features in three columns (two from 1100px, one from 900px), privacy tiles and install steps in two (one from 900px).

The hero is full-bleed: the nav is laid over its top 76px (the page's banner, outside `<main>`), the copy centres above the drawn MacBook (max 1060px). Once the hero copy leaves, a compact frosted top bar (64px, `.topbar`) slides down; the sub-pages instead have a sticky frosted bar (68px, `.site-nav`) that gains its hairline once the page scrolls.

Sub-pages use a reading layout (`.doc`, `src/styles/pages.css`): a 230px side menu, sticky at 100px, beside the text, with a clamp(32px, 6vw, 88px) gap; sections are 80px apart and land 96px below the top (`scroll-margin-top`) when reached by address. Below 900px the menu becomes a wrapping row above the text, and two-column grids collapse to one. What's new lays each release as a 200px sticky version column beside its card.

Breakpoints in use: 900px (the main one), 1100px (feature grid), 480px and 370px (the drawn reading bar zooms to .76 and .66).

## Elevation & Depth

Depth comes from light and long, faint shadows, not from layered surfaces. At rest, cards are flat on a hairline border; they lift on hover (translateY -3 to -4px) and gain a deep, heavily negative-spread shadow. Frosted glass appears only on bars and drawn macOS materials: the top bars (blur 18px, saturate 160%, over the page colour at 78 to 80%) and the drawn menus (blur 30px). The drawn windows have macOS's own deep shadows, because they are pictures of real windows sitting on a desktop.

### Shadow Vocabulary
- **Button lift** (`box-shadow: 0 12px 30px -12px rgba(0,0,0,.4)`): the primary pill button.
- **Card hover** (`box-shadow: 0 30px 60px -36px rgba(0,0,0,.45)`): a feature card on hover; quick cards use `0 24px 50px -32px rgba(0,0,0,.45)`.
- **Toggle bar** (`box-shadow: 0 6px 20px -10px rgba(11,18,32,.2)`): the scene toggles' pill.
- **Picture** (`box-shadow: 0 40px 80px -40px rgba(0,0,0,.55), 0 0 0 1px var(--line)`): the film; the Settings window uses `0 30px 60px -40px rgba(0,0,0,.5)`.
- **Mac window** (`box-shadow: 0 34px 80px -22px rgba(0,0,0,.65), 0 0 0 .5px rgba(0,0,0,.35), inset 0 0 0 .5px rgba(255,255,255,.12)`): drawn macOS windows only.
- **Keycap** (`box-shadow: 0 2px 0 #b6b6bf, 0 3px 8px rgba(0,0,0,.22)`): the printed edge of a Mac key; it sinks to `0 0 0` when pressed. Keycaps only.

### Named Rules
**The Flat Until Touched Rule.** Page cards rest flat on a hairline and lift only on hover. The only resting shadows belong to buttons, the toggle bar, and pictures of real things (windows, the film, keycaps, the MacBook).

## Shapes

Soft and generous. Every action is a pill (999px): buttons, nav links, the toggle bar, chips, the version badge, the appearance switch. Cards grow their corners with their size: 20px quick cards, 22px figures, 24px release and privacy boxes, 26px step and privacy tiles, 28px feature cards and the film; inner art inside a feature card is 21px so it nests concentrically inside the 8px tray. Small controls take 6 to 10px (keycaps 8px, the copy field 10px, segmented controls 7 to 9px). Circles are for the Play disc, the FAQ plus/minus, the numbered steps and the legend numbers.

Borders are 1px hairlines in `--line`. The drawn macOS parts keep macOS 26's shapes: 18px window corners, a 28/8px MacBook lid, 12px traffic lights.

## Components

### Buttons
Pill-shaped, confident, and quick to answer.
- **Shape:** full pill (999px), 54px tall, 26px side padding, 17px 600, an 18px stroke icon at 10px gap (`.btn` in `src/styles/base.css`).
- **Primary:** Ink on white in light, white on Ink in dark (`--btn-bg`, `--btn-ink`), with the button-lift shadow. In the night closing call it is always white with Ink text. Its download arrow nudges down 2px on hover.
- **Ghost:** a 5 to 8% tint with a hairline in `--ghost-line`; "Hear it" is the ghost button with a bright-blue Play disc that pulses while reading.
- **Dark / Line (sub-pages, 404):** Ink with page-coloured text; Card with a hairline.
- **Hover / Press:** lift -2px over .35s on cubic-bezier(.16,1,.3,1); press scales to .97 over .1s. The press rule is declared again at the end of home.css so it wins over the nav button's hover.

### "Hear it" and the hero that reads itself
The signature. The hero's headline and sub-line are split into word spans at build time (`src/components/home/Hero.astro`).
- **Reading by itself:** 900ms after the fonts are ready, the headline reads once with simulated timing (`src/scripts/home.ts`), and the button says "Reading…".
- **The real voice:** pressing "Hear it" stops that reading and plays `public/hero/hero.m4a` (Voisynk's Heart voice), fetched only on the first press; each frame lights the word at the audio's own clock, from `src/data/hero-words.json` aligned by `src/lib/align.ts` (`src/scripts/hear.ts`). The label becomes "Stop"; a failure says "Couldn't play the voice" for 3 seconds, also announced through a polite live region.
- **The mark:** a Reading Yellow box behind the word (inset .06em -.05em .02em, .08em corners) that grows from scaleX(.6) and fades in over .12 to .18s. The word turns Ink.
- **Reduce Motion:** the headline does not read itself; "Hear it" still plays when asked.

### The drawn macOS scenes
Pictures of the real thing.
- **Built as:** HTML and CSS at macOS 26 proportions with the real app icons and SF Symbols (`.sf` masks); the MacBook's 1120 x 700 screen is scaled into the lid by script (`src/components/home/MacBook.astro`, `src/styles/home.css`).
- **Accessibility:** every drawing is `aria-hidden="true"` with one `.visually-hidden` sentence in its place. Buttons inside a drawing (the feature cards' little windows) are `tabindex="-1"` and answer only the pointer, without taking focus.
- **Truths:** Voisynk lives in the menu bar, never the Dock. Option-click seeks only in text already being read. The app's own words are used (Trash, Launch at Startup).

### Scene toggles
Under the MacBook, a centred pill bar of real buttons (`.tabs`), one pressed at a time (`aria-pressed`), deliberately not an ARIA tab list: the scenes are a picture, not panels. A 2px bright-blue line under the pressed button fills as its scene plays; a caption below names the scene. Scenes play only while the hero is on screen and the page is visible, and hold while keyboard focus is on the bar; a press plays its scene. Reduce Motion shows each scene still. Below 900px the bar stacks into a 22px-cornered column.

### The scroll-lit paragraph
The big read (`src/components/home/BigRead.astro`): words start Unlit (only under `.js`, so without the script it reads in full Ink) and light to Ink as the page scrolls, the newest one under the mark at 75%. A keycap inside it lights as one word. It listens to scroll only while on screen; Reduce Motion shows it fully lit.

### The reveal
Sections rise 24px and fade in over .8s on cubic-bezier(.16,1,.3,1) as 12% of them arrive, once. They are hidden only under the `.js` class, set by an inline script in `<head>` (`src/layouts/Base.astro`), so a visitor without scripts sees everything. Reduce Motion shows them at once. A question reached by address (`/#q-free`) shows its section at once, without the rise.

### Feature cards
A live bit of the app in each card (`src/components/home/Features.astro`).
- **Shape:** an 8px tray in Feature Tray (`feat-out`) with 28px corners and a hairline, holding a 210px Card-white stage at 21px corners, then an 18.5px 650 title and 15px text.
- **Hover:** lifts -4px over .5s, the border turns bright blue at 35%, and a bright-blue glow follows the pointer (`--mx`, `--my`).
- **Inside:** drawn controls that really work (highlight style and colour, voices with a moving waveform, a sliding speed thumb, a recording shortcut field); loops run only while the cards are on screen.

### FAQ / accordion
One component, two sizes (`src/components/Accordion.astro`, `src/scripts/accordion.ts`): the home FAQ (max 820px, 18px questions, 32px plus) and Help's problems (17px, 28px plus).
- **Structure:** each question is a button inside an h3, with `aria-expanded` and `aria-controls` naming its answer; hairlines between rows, rows starting flush at a divider by design.
- **Open:** the answer's row grows from 0fr to 1fr over .4s, its text fades up after .05s; the plus turns 180 degrees into an Ink-filled minus. Closed answers are `visibility: hidden`, so they leave the tab order.
- **Hover / Focus:** the question turns link blue and the circle's border bright blue; a 2px bright-blue focus ring.

### The Help Settings window
A drawn Settings window with real tabs (`src/components/SettingsWindow.astro`, `src/scripts/tabs.ts`): the ARIA tab pattern with arrow keys, five panes (General, Highlight, Voice, Permissions, Updates) that fade up 4px as they open. Its switches are real `role="switch"` buttons (`src/components/Switch.astro`) in macOS green (#34c759). The rows use the `--app-*` colours, so the window looks like the app's own.

### The reading-bar figure
The reading bar drawn on a stage, each part numbered 1 to 6 in a Reading Yellow disc, beside a legend that names each part (`src/components/ReadingBarFigure.astro`, `src/scripts/reading-bar.ts`). The figure is one `role="img"` with a full description; legend items are focusable, and hovering or focusing either side lights the other. On phones the bar zooms to .76 or .66.

### Copy field
A line of monospace text on a Card with a hairline and 10px corners, with a Copy button (12.5px 600) that says "Copied" in Done Green for a moment and announces it through a polite live region (`src/components/CopyField.astro`, `src/scripts/copy.ts`). Long commands wrap anywhere.

### Navigation
- **Home:** the hero's nav over the hero (links in `--nav-link`, pill hovers in `--nav-hover`), then the compact frosted top bar once the hero is gone. `src/components/home/HeroNav.astro`, `TopBar.astro`.
- **Sub-pages:** the sticky frosted bar with the current page pressed (`aria-current="page"`, a `--seg-bg` pill). `src/components/SiteNav.astro`.
- **Both:** 15px 500 Ink 3 links in 999px pills, an Ink download button, and a round theme button that cycles system, light, dark (stored in `localStorage.theme`) and turns its icon 180 degrees. Below 900px only the download button and theme button stay.

### The night footer
The closing call and the footer in one Night block (`src/components/Footer.astro`, `src/styles/base.css`): a centred headline and white primary button with the Free · requirements line, then four columns (brand and the appearance switch; Voisynk; Help; Open source), the small print, and a huge faint wordmark (clamp(130px, 22vw, 330px), 700, white-blue at 10%) cut off at the bottom. Links draw an underline from the left on hover. Floating dust drifts up while it is on screen. The sub-pages use a compact call (`variant="compact"`). The appearance switch is a three-button segmented pill with `aria-pressed`.

### The sub-page reading layout and side menu
Each sub-page opens with a title that reads itself once (`src/components/ReadingTitle.astro`) over the `--head-bg` tint, a lead, and optional chips. The side menu (`src/components/Toc.astro`, `src/scripts/pages.ts`) is "On this page" in 12.5px 650 Ink 3 above 15px links: sections already read turn Ink, the one being read sits under the mark at 70% with `aria-current="location"`, the rest stay Ink 3. Prose links are link blue at 550 with an underline on hover; inline code sits on a `--seg-bg` pill.

### The 404
A full-height section on the head tint (`src/pages/404.astro`): the line "We read every page, but this ___ isn't here." The highlight reads it word by word and stops on a dashed gap (3.2em wide), which fills with the mark; the loop repeats. The gap names itself to screen readers ("a missing word"). Reduce Motion shows the gap already lit. Below it, a dark and a line button, and plain links.

## Do's and Don'ts

### Do:
- **Do** keep Reading Yellow (#ffe066) for reading: the word being read, the section being read, the gap the reading stops on, with Ink (#0b1220) text on it.
- **Do** draw the Mac as macOS draws it: real exported icons and SF Symbols, macOS 26 proportions, `aria-hidden="true"` on the drawing and one `.visually-hidden` sentence in its place.
- **Do** keep every real control reachable by keyboard with the 2px bright-blue focus ring (`outline-offset: 2 to 3px`), and give back the outline wherever `all: unset` removes it.
- **Do** run loops only while their element is on screen and the page is visible, and give every animation a finished state for Reduce Motion: the global switch in `src/styles/base.css` plus the `reduce` flag in `src/scripts/util.ts`.
- **Do** gate anything hidden for an entrance behind the `.js` class, so the page reads in full without scripts.
- **Do** take every fact (version, sizes, requirements, shortcuts, voices, speeds, links) from `src/data/facts.ts`.
- **Do** write plain words on screen, and say "Mac" only for today's facts: the download button, the requirements and macOS's own screens. Elsewhere say "your computer" or name nothing.
- **Do** keep one h1 per page and no skipped heading levels; the footer's column titles are h2s drawn small.
- **Do** keep both dark-theme blocks in base.css (`[data-theme="dark"]` and the `prefers-color-scheme` copy for `system`) identical when a token changes, and the same for the head tints in pages.css.

### Don't:
- **Don't** add a second yellow, or use the mark for badges, bullets, emphasis or decoration on a new surface.
- **Don't** use eyebrow labels, uppercase kickers, gradient text, or display type above 6rem or tighter than -0.04em.
- **Don't** draw approximations of Mac icons, put Voisynk in the Dock, or show the karaoke-lines "Synced lyrics" look or a generic SaaS gradient.
- **Don't** let the footer follow the theme; it is always Night.
- **Don't** put technical words on screen (Python, paths other than the uninstall command, error codes).
- **Don't** turn the scene toggles into an ARIA tab list, or let buttons inside a drawing take focus.
- **Don't** load the hero voice before "Hear it" is pressed, or drive its highlight from a timer instead of the audio's clock.
- **Don't** reorder the `-webkit-backdrop-filter` before `backdrop-filter` pair on the bars; with the build's CSS target the minifier keeps both only in that order.
- **Don't** drop the `scroll-margin-top: 96px` on addressable sections and questions; arrivals by address must clear the bar.
