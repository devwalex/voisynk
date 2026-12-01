# dmgbuild's settings for Voisynk's disk image (scripts/make-dmg.sh passes the paths with -D). dmgbuild runs this
# file with its options as globals: each name below sets one. The window shows the 660 x 400-point background
# picture (assets/brand/dmg/background.svg; the window's height, below, adds the title bar), with the app on the left
# and the Applications link on the right, where the picture's arrow points.
import os.path

app = defines["app"]  # noqa: F821 (dmgbuild provides `defines`)

format = "UDZO"  # compressed, as hdiutil made it before
files = [app]
symlinks = {"Applications": "/Applications"}

icon = defines["icon"]  # noqa: F821 (the disk's own icon, on the desktop and in Finder's sidebar)
background = defines["background"]  # noqa: F821 (background@2x.png beside it is found and joined)

# Finder counts the title bar (31 points on macOS 26) inside this height, so 431 shows the whole 400-point picture.
# Someone who shows Finder's path bar loses 27 points at the bottom; the picture's line, at 350, stays clear of it.
window_rect = ((200, 120), (660, 431))
default_view = "icon-view"
show_toolbar = False
show_sidebar = False
show_status_bar = False
show_pathbar = False
show_tab_view = False

icon_size = 128
text_size = 13
icon_locations = {
    os.path.basename(app): (170, 190),
    "Applications": (490, 190),
}
