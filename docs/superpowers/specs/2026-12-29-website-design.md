# The website, voisynk.app

**Why (the user, 2026-11-30 and 2026-12-03):** Voisynk needs a home on the web before the first release: "a clean website unique and very slick". The README already links voisynk.app, and the user owns the domain. The design was worked out as mockups with the impeccable process. The user approved the home page on 2026-12-03, and on 2026-12-29 the full set ("yes, write the spec").

**The look is settled.** The mockups in `apps/web/mockups/` are the visual source of truth: layout, type, colour, motion and copy. This spec says what to build from them, what has changed since, and how to check it. Where this spec and a mockup disagree, this spec wins (§2).

## 1. What the site is

Four pages and a 404, built as a static site in `apps/web` with Astro:

| Page | Path | Mockup | Built from |
|---|---|---|---|
| Home | `/` | `index.html` | the page itself, plus `src/data/facts.ts` |
| Help | `/help/` | `help.html` | the page itself, plus facts |
| What's new | `/changelog/` | `changelog.html` | `CHANGELOG.md` at the repo root, read at build time |
| Privacy | `/privacy/` | `privacy.html` | the page itself |
| Not found | `/404.html` | `404.html` | the page itself |

Every page shares the theme (light, dark, or the system's, default system), the sticky top bar and the night footer with its wordmark.

**Mode (impeccable):** Home is Persuade. Help, What's new and Privacy are Read.

## 2. What has changed since the mockups

These win over the mockups:

1. **No Open Anyway guide.** The Apple Developer account was approved on 2026-12-23 and releases are now signed and notarized (PR #40). The Open Anyway material added on 2026-12-22 is dropped:
   - **Home:** "Ready in a few minutes" goes back to **three** steps in three columns. The "Open it, then click Open Anyway" step and the drawn System Settings window go. Step 1 becomes "Download it and drag it into Applications", with the line "The download is about 32 MB. The first time you open it, macOS asks if you're sure: click Open."
   - **Home FAQ:** "Why does macOS say Voisynk can't be opened?" is removed.
   - **Help:** the "Opening it the first time" section, its menu entry, its quick card and the "macOS says Voisynk can't be opened" question all go. The quick cards go back to Nothing happens, No highlight on the text and Uninstall Voisynk. Install step 2 says: "Open Voisynk. macOS asks once if you're sure you want to open an app from the internet: click Open. Voisynk then lives in the menu bar at the top of your screen, not in the Dock."
   - `ss.css` is not carried into the build.
2. **Uninstalling (PR #41).** Help's "Uninstalling" section is rewritten to match the README:
   - **The button:** open Settings → General and click **Uninstall…** at the bottom. It removes Voisynk, its voice, its settings and its two permissions, then moves the app to the Trash.
   - **The command:** for an app that's already deleted, paste `curl -fsSL https://github.com/devwalex/voisynk/releases/latest/download/uninstall.sh | bash` into Terminal, with a Copy button. It runs the same uninstall as the button.
   - The old list of folders to delete by hand goes.
   - Help's drawn Settings window gains the "Uninstall" group at the bottom of General: the row "Uninstall Voisynk", the line "Removes Voisynk, its voice and everything it saved." and an "Uninstall…" button.
3. **Words match the app.** It's "Trash", not "Bin", as in the app and README. It's "Launch at Startup", as renamed in PR #39.
4. **No mockup notes.** The "Mockup only" boxes go.
5. **"Hear it" plays Voisynk's real voice** (§5.3), not simulated timing.

## 3. Copy rules

These rules hold for every page, and come from the user's standing instructions:

- **Plain words.** No technical words on screen: no Python, no paths except the uninstall command, no error codes.
- **Not Mac-only in spirit.** Say "Mac" only for today's facts: the download button, the requirements, and macOS's own screens. Otherwise say "your computer" or name nothing ("Voisynk reads any text aloud…").
- **Facts in one place.** Version, download size, voice size, macOS and chip requirements, shortcuts, voices, speeds and the download address live in `src/data/facts.ts`, and every page reads them from there. A release changes one file.
- **Honest.** Nothing claims what the app doesn't do. When a fact changes in the app, the site changes in the same pull request or the next one.

## 4. How it's built

- **Astro, static output.** Use the current Astro 5 release and Astro's own TypeScript, with no UI framework. The interactive parts are small `<script>` blocks inside their components.
- **Workspace.** `apps/web` joins the root `package.json` workspaces. Its scripts are `dev`, `build`, `preview`, `test` (Vitest) and `typecheck` (`astro check`), so the root `npm test` and `npm run typecheck` cover it.
- **Styles.** One global stylesheet holds the tokens and base (from `site.css`), plus each component's own scoped `<style>`. The colour tokens are the mockups', with the contrast fixes from 2026-12-22:
  - `--ink-3` is `#5c6578` in light mode.
  - `--link` is `#0054df` in light mode and `#0b82fb` in dark mode.
  - Button and window shadows are neutral, not blue.
- **Fonts.** Inter is self-hosted (`inter-latin.woff2`, `inter-latin-ext.woff2`, already fetched) with `font-display: swap` and the latin file preloaded.
- **Mac pictures.** The app icons and SF Symbol images in `mockups/mac/` move to `public/mac/`, but only the ones a page uses. Masks load from files: the base64 copies were a file:// workaround and go.
- **No outside requests on load.** Nothing on any page contacts another site until the visitor acts. The YouTube film loads `youtube-nocookie.com` only when Play is pressed, and the download comes from GitHub when clicked.

### Components

These are the parts the mockups repeat. Each one is built once.

| Component | Used on | Notes |
|---|---|---|
| `Base` layout | all | head and meta, the theme script before first paint (no flash), skip link, nav, footer |
| `SiteNav` | all | the home page has its own hero nav, which turns into the sticky bar on scroll; the other pages have the sticky `.site-nav` |
| `Footer` | all | night footer: link columns, arrow icons, wordmark, compact download on sub-pages |
| `ReadingTitle` | sub-page heads | the title that highlights itself word by word once |
| `Toc` | Help, Privacy | the place marker: read, now (yellow) or unread |
| `Accordion` | Home FAQ, Help problems | the button accordion with the grid-rows animation (the Safari fix), one component for both |
| `MacBook` | Home hero | menu bar, Dock, Notes and Preview windows, reading bar, the three looping scenes |
| `Steps` | Home | the three install windows |
| `Features` | Home | the six live cards |
| `Film` | Home | poster, then the YouTube player on click |
| `Keys` | Home, Help | the drawn keycaps (Option ⌥, Shift ⇧, Space) |
| `CopyField` | Help | the uninstall command with Copy |

## 5. How it behaves

1. **Theme.** System by default. The toggle cycles system → light → dark and is kept in `localStorage.theme`.
2. **Motion.** Sections fade up once as they come into view. The hero scenes, Dock bounce, install steps and feature cards animate only while on screen. With Reduce Motion on, everything shows its finished state: no loops, no fades, and the hero shows scene 1 with the highlight resting on a word.
3. **"Hear it".** The button plays the headline and sub-line in Voisynk's own voice, while the words highlight in step with it.
   - **Audio and timings.** Both are made once with `experiments/day3-timing/speech/generate.py`, using the Heart voice (`af_heart`) at 1×. That script writes a WAV and a JSON file of word timings.
   - **Files.** The WAV is converted to AAC (`.m4a`, with macOS's `afconvert`) and kept small, under about 300 KB. The audio and timings are committed in `apps/web/src/assets/hero/`.
   - **Regenerating.** `apps/web/scripts/hero-voice.sh` makes them again whenever the hero's words change.
   - **Loading.** The audio loads only when the button is pressed.
   - **Stopping.** Pressing it again stops the audio. If the audio can't play, the button says "Couldn't play the voice" for a few seconds and nothing else changes.
   - **Without pressing.** The headline still reads itself once with simulated timing, as in the mockup.
4. **Film.** The poster is `docs/readme/demo.jpg`. Clicking it swaps in `https://www.youtube-nocookie.com/embed/CEkwEDZzNCo?autoplay=1`. The "Open it on YouTube" link stays.
5. **Download.** Every download button points to `https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg`, the asset name `npm run release` uploads. The line under it reads Free · macOS 15.2 or later · Apple Silicon (M1 or later), from facts.
6. **What's new.**
   - **Source.** Each `## <version>` section of `CHANGELOG.md` becomes a card, newest first. The text above the first version is not shown.
   - **Dates.** A heading may carry a date after the version, as in `## 0.1.0 · 5 January 2027`. `notesFor` in `release-lib.mjs` already accepts text after the version. With a date, the card shows it. Without one, it shows nothing there, not a placeholder.
   - **Markdown.** The section body is rendered with Astro's own Markdown.
7. **Help.** The page owns the full help text. The README keeps its short Help for GitHub readers. The two share their facts through this spec's rules, not through code.
8. **404.** Any unknown path shows the 404 page, with the reading highlight stopping on the gap.

## 6. Accessibility

- **Drawn scenes.** The drawn Mac scenes (hero MacBook, install windows, feature cards' little windows, Help's Settings window) are pictures: `aria-hidden="true"` on the drawing, with one text description each. The real interactive parts keep real focus and labels: the Help Settings tabs, the reading-bar legend, the accordions, the Copy button and the film's Play button.
- **Headings.** One `h1` per page and no skipped levels. Labels inside drawings are not headings.
- **Contrast.** Contrast meets WCAG AA for all real text, in both themes. The drawn macOS screens keep macOS's own colours (they're pictures).
- **Keyboard and focus.** Everything works by keyboard with a visible focus ring. The accordion uses `aria-expanded` and `aria-controls`. The Settings tabs use the tab pattern with arrow keys.
- **Motion.** `prefers-reduced-motion` is honoured as in §5.2.

## 7. Search engines and sharing

- **Per-page tags.** Every page has a title and description, the canonical URL on `https://voisynk.app`, and Open Graph and Twitter tags.
- **Share image.** One share image, 1200×630, made from the hero: the headline and the MacBook, light theme.
- **Icons.** Favicons and the Apple touch icon come from `assets/brand`.
- **Crawling.** There's a `sitemap.xml` (Astro's sitemap integration) and a `robots.txt`.

## 8. Checks

The build is done when all of these pass:

1. **Build and tests.** `npm run build` in `apps/web` succeeds. `npm test` and `npm run typecheck` pass from the root.
2. **Unit tests (Vitest).**
   - The changelog reader: versions in order, an optional date, an empty section skipped.
   - The facts every page shows appear on the built pages (version, sizes, requirements).
   - Every internal link and `#anchor` in `dist/` resolves.
3. **Design check.** `impeccable detect` on the built `dist/` shows no finding that isn't fixed or recorded with a reason in `apps/web/.impeccable/config.json`.
4. **Browser check (Playwright).** Every page at 1440×1000 and 390×844, in light and dark, with no console errors and no sideways scroll. The hero scenes, FAQ open and close, the Help tabs, Copy, Hear it and the film all work. Reduce Motion is checked once.
5. **Lighthouse.** The home page and Help, in a mobile run, score at least 95 on Performance, Accessibility, Best Practices and SEO. The home page, without the film, weighs under 1.5 MB.
6. **Impeccable finish.** The finish reviewer checks the build against the mockups and the direction contract. The documenter then writes `apps/web/DESIGN.md` from the built site.
7. **Safari.** The user opens the preview in Safari, where the mockups were never checked.

## 9. Before the build starts

- **Surface brief.** Rewrite `apps/web/.impeccable/surfaces/src-pages-index-astro.md`. It still holds the rejected "Synced lyrics" direction. The new direction contract describes the approved one:
  - glass-light and night,
  - the yellow reading highlight as the one signature,
  - real macOS pictures,
  - Inter,
  - motion that only ever shows reading.
- **PRODUCT.md.** `apps/web/PRODUCT.md`, uncommitted so far, is committed with this spec.
- **Mockups.** `apps/web/mockups/` is committed too, as the reference the build follows. It's deleted in the build's last task, once the finish review passes.

## 10. Not in this build

- Hosting and DNS, which are done after the build (§11).
- Analytics: there are none, and the Privacy page says so.
- A blog, a newsletter, other languages, and pages for Windows or Linux.
- Search on the Help page.

## 11. Open questions

1. **Where the site is hosted.** The Privacy page names the host. Recommended: Cloudflare Pages (free, builds from the repo, no analytics unless turned on) or GitHub Pages (same home as the code, needs a small workflow). The build is a plain `dist/` folder either way.
2. **When it goes live.** The download button only works once release 0.1.0 is published (#5), so the site goes live with that release, not before.
3. **The 0.1.0 date.** It goes in the CHANGELOG heading when the release is made.

## 12. Decision log

`TECHNICAL_DECISION.md` gets §52, "The website (2026-12-29)". It records:

- why the site exists, in the user's words,
- Astro, static output, and no framework,
- the mockups as the source,
- the changes in §2, and why the Open Anyway guide went,
- facts in one file,
- no outside requests until the visitor acts,
- the voice made with Voisynk's own engine.
