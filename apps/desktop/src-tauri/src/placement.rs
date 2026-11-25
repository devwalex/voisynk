//! Where the floating panel goes: close to the picked text, never on it, or a corner of the screen.
//! Everything is in points with a top-left origin, like the helper's bounds and Tauri's logical positions.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }
}

/// Where the panel goes (a setting): next to the picked text, or a corner of the screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PanelPosition {
    /// Close to the picked text, never on it (`next_to`); a corner away from the pointer when the text's place isn't
    /// known (Read clipboard, or an app that doesn't give it). "pointer", a choice until the UI pass, reads as this.
    #[default]
    #[serde(alias = "pointer")]
    Text,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

/// Space between the picked text and the panel.
pub const GAP: f64 = 8.0;
/// Space between a corner panel and the edges of the screen's usable area.
pub const MARGIN: f64 = 16.0;

/// Where the panel goes, and which edges it keeps as it changes size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    /// Keeps its bottom edge as it changes height (above the text, or a bottom corner), rather than its top.
    pub grows_up: bool,
    /// Keeps its right edge as it changes width (left of the text, or a right corner), rather than its left.
    pub grows_left: bool,
}

/// Where the panel at `position` goes, `size` (width, height) now and at most `largest` (the full panel at its
/// tallest). `work_area` is the usable part of the screen (without the menu bar and Dock): corners sit MARGIN inside
/// it, and every spot stays within it.
pub fn place(position: PanelPosition, size: (f64, f64), largest: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), work_area: Rect) -> Spot {
    match position {
        PanelPosition::Text => next_to(size, largest, anchor, pointer, work_area),
        corner => in_corner(corner, size, work_area),
    }
}

/// Close to the text at `anchor`, never on it: the first of below, above, right of and left of it with room for
/// `largest` (so the bar can become the full panel, and a reading grow, without being pushed onto the text), else the
/// corner away from it. Without its place, the corner away from `pointer`, which is near the text when there is text.
fn next_to(size: (f64, f64), largest: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), area: Rect) -> Spot {
    let Some(text) = anchor else { return in_corner(corner_away_from(pointer, area), size, area) };
    let (width, height) = size;
    let (room_width, room_height) = (width.max(largest.0), height.max(largest.1));
    // Below or above, its left edge at the text's; right or left of it, its top at the text's: kept on the screen.
    let across = clamp(text.x, area.x, area.right() - width);
    let down = clamp(text.y, area.y, area.bottom() - height);
    let below = text.bottom() + GAP;
    if below + room_height <= area.bottom() {
        return Spot { x: across, y: below, grows_up: false, grows_left: false };
    }
    let above = text.y - GAP; // its bottom edge
    if above - room_height >= area.y {
        return Spot { x: across, y: above - height, grows_up: true, grows_left: false };
    }
    let right = text.right() + GAP;
    if right + room_width <= area.right() {
        return Spot { x: right, y: down, grows_up: false, grows_left: false };
    }
    let left = text.x - GAP; // its right edge
    if left - room_width >= area.x {
        return Spot { x: left - width, y: down, grows_up: false, grows_left: true };
    }
    in_corner(corner_away_from((text.x + text.width / 2.0, text.y + text.height / 2.0), area), size, area)
}

/// The corner of `area` away from `point`: on the other half vertically, the same half horizontally.
fn corner_away_from(point: (f64, f64), area: Rect) -> PanelPosition {
    let (right, top) = (point.0 >= area.x + area.width / 2.0, point.1 < area.y + area.height / 2.0);
    match (right, top) {
        (true, true) => PanelPosition::BottomRight,
        (false, true) => PanelPosition::BottomLeft,
        (true, false) => PanelPosition::TopRight,
        (false, false) => PanelPosition::TopLeft,
    }
}

/// The panel in `corner`, MARGIN inside `area`: a bottom corner grows up, a right one left.
fn in_corner(corner: PanelPosition, size: (f64, f64), area: Rect) -> Spot {
    let (width, height) = size;
    let right = matches!(corner, PanelPosition::TopRight | PanelPosition::BottomRight);
    let bottom = matches!(corner, PanelPosition::BottomLeft | PanelPosition::BottomRight);
    let x = if right { area.right() - width - MARGIN } else { area.x + MARGIN };
    let y = if bottom { area.bottom() - height - MARGIN } else { area.y + MARGIN };
    let (x, y) = fit_inside((x, y), size, area);
    Spot { x, y, grows_up: bottom, grows_left: right }
}

/// Top-left corner that keeps a window of `size` at `position` inside `area`, moving it as little as possible: the
/// panel placed as the small bar keeps its place as it grows into the full panel, unless that runs off the area.
pub fn fit_inside(position: (f64, f64), size: (f64, f64), area: Rect) -> (f64, f64) {
    (clamp(position.0, area.x, area.right() - size.0), clamp(position.1, area.y, area.bottom() - size.1))
}


/// Top-left corner for a window at `position`, `old_size` (width, height), resized to `size`: its bottom edge stays where
/// it was when it `grows_up`, else its top; its right edge when it `grows_left`, else its left. Kept inside `area`.
pub fn resized(position: (f64, f64), old_size: (f64, f64), size: (f64, f64), grows_up: bool, grows_left: bool, area: Rect) -> (f64, f64) {
    let x = if grows_left { position.0 + old_size.0 - size.0 } else { position.0 };
    let y = if grows_up { position.1 + old_size.1 - size.1 } else { position.1 };
    fit_inside((x, y), size, area)
}

fn clamp(value: f64, low: f64, high: f64) -> f64 {
    value.min(high).max(low)
}

/// The mouse pointer in points, from Tauri's cursor_position. On macOS tao takes the pointer's global position in
/// points and multiplies it by the PRIMARY display's scale, whichever display the pointer is on (tao 0.37,
/// platform_impl/macos/util cursor_position), so it divides by that scale, never by the scale of the display under
/// the pointer.
pub fn pointer_in_points(cursor: (f64, f64), primary_scale: f64) -> (f64, f64) {
    let scale = if primary_scale > 0.0 { primary_scale } else { 1.0 };
    (cursor.0 / scale, cursor.1 / scale)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISPLAY: Rect = Rect { x: 0.0, y: 0.0, width: 1440.0, height: 900.0 };
    /// Below the menu bar, above the Dock: its bottom is at 825.
    const WORK: Rect = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
    /// The full panel now, and at its largest.
    const SIZE: (f64, f64) = (360.0, 200.0);
    const LARGEST: (f64, f64) = (360.0, 360.0);
    const BAR: (f64, f64) = (240.0, 44.0);

    fn text(x: f64, y: f64) -> Option<Rect> {
        Some(Rect { x, y, width: 300.0, height: 40.0 })
    }

    fn next_to_text(size: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64)) -> Spot {
        place(PanelPosition::Text, size, LARGEST, anchor, pointer, WORK)
    }

    fn spot(x: f64, y: f64, grows_up: bool, grows_left: bool) -> Spot {
        Spot { x, y, grows_up, grows_left }
    }

    #[test]
    fn goes_just_below_the_text() {
        assert_eq!(next_to_text(SIZE, text(100.0, 100.0), (0.0, 0.0)), spot(100.0, 148.0, false, false));
    }

    #[test]
    fn goes_above_the_text_without_room_below_and_grows_up() {
        // Below, 748 + 360 runs past 825; above, the bottom edge is at 692 and 692 - 360 stays below 25.
        assert_eq!(next_to_text(SIZE, text(100.0, 700.0), (0.0, 0.0)), spot(100.0, 492.0, true, false));
    }

    #[test]
    fn keeps_its_left_edge_at_the_texts_but_on_the_screen() {
        assert_eq!(next_to_text(SIZE, text(1300.0, 100.0), (0.0, 0.0)).x, 1080.0);
        assert_eq!(next_to_text(SIZE, text(-50.0, 100.0), (0.0, 0.0)).x, 0.0);
    }

    #[test]
    fn goes_right_of_a_tall_selection() {
        let tall = Some(Rect { x: 100.0, y: 100.0, width: 600.0, height: 600.0 });
        assert_eq!(next_to_text(SIZE, tall, (0.0, 0.0)), spot(708.0, 100.0, false, false));
    }

    #[test]
    fn goes_left_of_a_tall_selection_on_the_right_and_grows_left() {
        let tall = Some(Rect { x: 800.0, y: 100.0, width: 600.0, height: 600.0 });
        assert_eq!(next_to_text(SIZE, tall, (0.0, 0.0)), spot(432.0, 100.0, false, true));
    }

    #[test]
    fn goes_to_the_corner_away_from_a_selection_with_no_room_around_it() {
        // Its middle (720, 400) is in the top half, on the right: the bottom right corner.
        let huge = Some(Rect { x: 100.0, y: 50.0, width: 1240.0, height: 700.0 });
        assert_eq!(next_to_text(SIZE, huge, (0.0, 0.0)), spot(1064.0, 609.0, true, true));
    }

    #[test]
    fn goes_to_the_corner_away_from_the_pointer_without_the_texts_place() {
        assert_eq!(next_to_text(SIZE, None, (300.0, 100.0)), spot(16.0, 609.0, true, false));
        assert_eq!(next_to_text(SIZE, None, (1300.0, 700.0)), spot(1064.0, 41.0, false, true));
    }

    #[test]
    fn leaves_the_bar_room_to_become_the_full_panel() {
        // The bar alone fits below (648 + 44), the full panel doesn't (648 + 360): above, growing up.
        assert_eq!(next_to_text(BAR, text(100.0, 600.0), (0.0, 0.0)), spot(100.0, 548.0, true, false));
    }

    #[test]
    fn puts_the_panel_in_a_corner_of_the_usable_area() {
        let anchor = text(100.0, 100.0);
        let corner = |position| place(position, SIZE, LARGEST, anchor, (0.0, 0.0), WORK);
        assert_eq!(corner(PanelPosition::TopLeft), spot(16.0, 41.0, false, false));
        assert_eq!(corner(PanelPosition::TopRight), spot(1064.0, 41.0, false, true));
        assert_eq!(corner(PanelPosition::BottomLeft), spot(16.0, 609.0, true, false));
        assert_eq!(corner(PanelPosition::BottomRight), spot(1064.0, 609.0, true, true));
    }

    #[test]
    fn works_on_a_second_display() {
        let second = Rect { x: 1440.0, y: -200.0, width: 1920.0, height: 1080.0 };
        assert_eq!(place(PanelPosition::Text, SIZE, LARGEST, text(1500.0, -100.0), (0.0, 0.0), second), spot(1500.0, -52.0, false, false));
        assert!(second.contains(1500.0, -100.0));
        assert!(!DISPLAY.contains(1500.0, -100.0));
    }

    #[test]
    fn names_positions_in_kebab_case() {
        assert_eq!(serde_json::to_value(PanelPosition::BottomRight).unwrap(), serde_json::json!("bottom-right"));
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("text")).unwrap(), PanelPosition::Text);
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("pointer")).unwrap(), PanelPosition::Text);
        assert_eq!(serde_json::to_value(PanelPosition::Text).unwrap(), serde_json::json!("text"));
    }

    #[test]
    fn a_window_that_grows_is_kept_inside_the_usable_area() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
        // Placed as the bar at the bottom right, then grown to the full panel.
        assert_eq!(fit_inside((1000.0, 760.0), (420.0, 300.0), work), (1000.0, 525.0));
        assert_eq!(fit_inside((1200.0, 10.0), (420.0, 100.0), work), (1020.0, 25.0));
        assert_eq!(fit_inside((100.0, 100.0), (420.0, 100.0), work), (100.0, 100.0));
    }


    #[test]
    fn a_resized_window_keeps_its_bottom_edge_when_it_grows_up() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
        // The full panel at the bottom right shrinks to the bar, and grows back.
        assert_eq!(resized((1004.0, 509.0), (420.0, 300.0), (420.0, 44.0), true, false, work), (1004.0, 765.0));
        assert_eq!(resized((1004.0, 765.0), (420.0, 44.0), (420.0, 300.0), true, false, work), (1004.0, 509.0));
        // At the top it keeps its top edge.
        assert_eq!(resized((1004.0, 41.0), (420.0, 300.0), (420.0, 44.0), false, false, work), (1004.0, 41.0));
        // Kept inside the area either way.
        assert_eq!(resized((1004.0, 100.0), (420.0, 44.0), (420.0, 300.0), true, false, work), (1004.0, 25.0));
    }

    #[test]
    fn a_resized_window_keeps_its_right_edge_in_a_right_corner() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
        // The full panel (360 wide) at the top right shrinks to the bar (240), and grows back: the right edge stays at 1424.
        assert_eq!(resized((1064.0, 41.0), (360.0, 300.0), (240.0, 44.0), false, true, work), (1184.0, 41.0));
        assert_eq!(resized((1184.0, 41.0), (240.0, 44.0), (360.0, 300.0), false, true, work), (1064.0, 41.0));
        // Elsewhere it keeps its left edge.
        assert_eq!(resized((100.0, 148.0), (360.0, 300.0), (240.0, 44.0), false, false, work), (100.0, 148.0));
    }

    #[test]
    fn finds_the_pointer_on_a_retina_primary_display() {
        // tao gives (200, 100) points as (400, 200) on a 2× primary display
        assert_eq!(pointer_in_points((400.0, 200.0), 2.0), (200.0, 100.0));
        assert_eq!(pointer_in_points((400.0, 200.0), 1.0), (400.0, 200.0));
    }

    #[test]
    fn finds_the_pointer_on_a_second_display_with_another_scale() {
        // A Retina primary (2×, 1512 points wide) and a 1× display to its right, at x = 1512. The pointer at
        // (1600, 500) points is on the 1× display, and tao gives it as (3200, 1000): the PRIMARY display's scale.
        let external = Rect { x: 1512.0, y: 0.0, width: 1920.0, height: 1080.0 };
        let pointer = pointer_in_points((3200.0, 1000.0), 2.0);
        assert_eq!(pointer, (1600.0, 500.0));
        assert!(external.contains(pointer.0, pointer.1));
    }

    #[test]
    fn treats_a_missing_scale_as_one() {
        assert_eq!(pointer_in_points((300.0, 40.0), 0.0), (300.0, 40.0));
    }
}
