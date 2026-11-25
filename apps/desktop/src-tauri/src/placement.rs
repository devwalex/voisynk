//! Where the floating panel goes: a corner of the screen.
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

/// Where the panel goes (a setting): a corner of the screen. "Next to the text" ("text", and "pointer" before the UI
/// pass) was removed before launch, as it often covered the text it read: both read as the bottom right, the default.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PanelPosition {
    TopLeft,
    TopRight,
    BottomLeft,
    #[default]
    #[serde(alias = "text", alias = "pointer")]
    BottomRight,
}

/// Space between a corner panel and the edges of the screen's usable area.
pub const MARGIN: f64 = 16.0;

/// Where the panel goes, and which edges it keeps as it changes size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
    /// Keeps its bottom edge as it changes height (a bottom corner), rather than its top.
    pub grows_up: bool,
    /// Keeps its right edge as it changes width (a right corner), rather than its left.
    pub grows_left: bool,
}

/// The panel in the corner `position`, `size` (width, height): MARGIN inside `work_area`, the usable part of the screen
/// (without the menu bar and Dock), and kept within it.
pub fn place(position: PanelPosition, size: (f64, f64), work_area: Rect) -> Spot {
    let (width, height) = size;
    let right = matches!(position, PanelPosition::TopRight | PanelPosition::BottomRight);
    let bottom = matches!(position, PanelPosition::BottomLeft | PanelPosition::BottomRight);
    let x = if right { work_area.right() - width - MARGIN } else { work_area.x + MARGIN };
    let y = if bottom { work_area.bottom() - height - MARGIN } else { work_area.y + MARGIN };
    let (x, y) = fit_inside((x, y), size, work_area);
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

    const PANEL: (f64, f64) = (420.0, 200.0);

    #[test]
    fn puts_the_panel_in_a_corner_of_the_usable_area() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 }; // below the menu bar, above the Dock
        let spot = |x, y, grows_up, grows_left| Spot { x, y, grows_up, grows_left };
        // A bottom corner grows up, a right one left.
        assert_eq!(place(PanelPosition::TopLeft, PANEL, work), spot(16.0, 41.0, false, false));
        assert_eq!(place(PanelPosition::TopRight, PANEL, work), spot(1004.0, 41.0, false, true));
        assert_eq!(place(PanelPosition::BottomLeft, PANEL, work), spot(16.0, 609.0, true, false));
        assert_eq!(place(PanelPosition::BottomRight, PANEL, work), spot(1004.0, 609.0, true, true));
    }

    #[test]
    fn puts_the_panel_in_a_corner_of_a_second_display() {
        let second = Rect { x: 1440.0, y: -200.0, width: 1920.0, height: 1080.0 };
        assert_eq!(place(PanelPosition::BottomRight, PANEL, second), Spot { x: 2924.0, y: 664.0, grows_up: true, grows_left: true });
    }

    #[test]
    fn names_positions_in_kebab_case_and_reads_next_to_the_text_as_the_bottom_right() {
        assert_eq!(serde_json::to_value(PanelPosition::BottomRight).unwrap(), serde_json::json!("bottom-right"));
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("top-left")).unwrap(), PanelPosition::TopLeft);
        // "Next to the text" ("text", and "pointer" before the UI pass) was removed before launch.
        for removed in ["text", "pointer"] {
            assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!(removed)).unwrap(), PanelPosition::BottomRight);
        }
        assert_eq!(PanelPosition::default(), PanelPosition::BottomRight);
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
