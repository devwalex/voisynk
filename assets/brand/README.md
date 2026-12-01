# Voisynk brand assets

## Choose a file

| Use | File |
| --- | --- |
| Editable master | `source/voisynk-icon.svg` |
| App icon with transparent corners | `app/voisynk-icon-1024.png` |
| Square source for a platform that applies its own mask | `app/voisynk-icon-full-bleed-1024.png` |
| macOS bundle icon | `app/voisynk.icns` |
| Website favicon | `web/favicon.svg` with `web/favicon.ico` as a fallback |
| Home-screen and web manifest icons | `web/apple-touch-icon.png` and `web/pwa-*.png` |
| Transparent brand mark | `brand/voisynk-mark-blue.svg` on light backgrounds or `brand/voisynk-mark-white.svg` on dark backgrounds |
| Single-color print | `brand/voisynk-mark-black.svg` |
| Social avatar | `brand/social-avatar-1024.png` |
| macOS menu bar | `menu-bar/idle-template.png` and corresponding `@2x` PNG |
| Disk image window background | `dmg/background.svg`, rendered to `dmg/background.png` and `dmg/background@2x.png` (the command is in the SVG) |

The editable SVG is a vector redraw of the supplied reference. The original
PNG is preserved as `source/reference.png`. The artwork uses a clean background
gradient and transparent corners on the rounded variant.

## Brand colors and spacing

| Role | Color |
| --- | --- |
| Primary blue and blue mark | `#0054DF` |
| Bright blue gradient and status accent | `#0B82FB` |
| Audio bars, top to bottom | `#A6D8FC`, `#BBE2FF`, `#C3E7FF` |
| Main highlight | `#FFFFFF` |

Keep the artwork square and give the visible mark at least a quarter of its
width in clear space from adjacent UI or type. Use the transparent mark at
32 px or larger. The simplified favicon is provided down to 16 px. Use the
dedicated 18 pt template in the menu bar, at 18 px for 1× and 36 px for 2×.

## Menu bar states

Render the tray glyph as a template image so the system can tint it. While
reading, cycle `reading-1-template`, `reading-2-template`, and
`reading-3-template` about every 180 ms. Restore the idle glyph when reading
stops. For Reduce Motion, keep the glyph static. Expose the current state as
an accessible label such as “Voisynk, reading” or “Voisynk, idle”.

Place the optional 5 pt status dot just to the right of the glyph, with about
2 pt of spacing from the visible artwork. If the tray API accepts a single
image, compose the glyph and dot at runtime. Template tinting applies to the
entire image, so preserving a colored dot in that case requires choosing a
glyph color that suits the current menu bar appearance.
