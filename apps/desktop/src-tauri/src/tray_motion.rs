//! The menu-bar icon moving while Voisynk reads aloud: the brand kit's three reading frames in turn (one line lit, the
//! other two dimmed), one every FRAME_EVERY, while any window is speaking (set_playing); the still icon when none is,
//! and always with Reduce Motion on. The frames are template images, which macOS colours for the menu bar; the coloured
//! dot (menu_dot) stays on top of whichever one shows.

use std::cell::Cell;
use std::collections::BTreeSet;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use tauri::image::Image;
use tauri::{AppHandle, Manager};

/// How long each reading frame shows (the kit's "about every 180 ms").
pub const FRAME_EVERY: Duration = Duration::from_millis(180);

/// What the icon shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Frame {
    Idle,
    /// The top line lit.
    First,
    Second,
    Third,
}

/// The reading frame at `tick` (0, 1, 2, …): the top line, the middle, the bottom, then round again.
pub fn reading_frame(tick: u64) -> Frame {
    match tick % 3 {
        0 => Frame::First,
        1 => Frame::Second,
        _ => Frame::Third,
    }
}

/// The windows speaking now, by label.
#[derive(Debug, Default)]
pub struct Speaking(BTreeSet<String>);

impl Speaking {
    /// `window` started or stopped speaking. Some(true) when it's the first to start (the icon starts moving),
    /// Some(false) when it's the last to stop (it goes still), None when neither.
    pub fn report(&mut self, window: &str, speaking: bool) -> Option<bool> {
        let before = !self.0.is_empty();
        if speaking {
            self.0.insert(window.to_string());
        } else {
            self.0.remove(window);
        }
        let after = !self.0.is_empty();
        (before != after).then_some(after)
    }
}

/// The icon's image for `frame`: the kit's 36 px (@2x) template PNGs, which macOS shows 18 pt high. Read once.
pub fn image(frame: Frame) -> Image<'static> {
    static IMAGES: OnceLock<[Image<'static>; 4]> = OnceLock::new();
    let images = IMAGES.get_or_init(|| {
        let load = |bytes: &[u8]| Image::from_bytes(bytes).expect("the menu-bar icons are PNGs");
        [
            load(include_bytes!("../icons/tray/idle.png")),
            load(include_bytes!("../icons/tray/reading-1.png")),
            load(include_bytes!("../icons/tray/reading-2.png")),
            load(include_bytes!("../icons/tray/reading-3.png")),
        ]
    });
    let index = match frame {
        Frame::Idle => 0,
        Frame::First => 1,
        Frame::Second => 2,
        Frame::Third => 3,
    };
    images[index].clone()
}

/// What shows for `frame`: the still icon in place of a reading frame with Reduce Motion on.
fn shown_for(frame: Frame, reduce_motion: bool) -> Frame {
    if reduce_motion { Frame::Idle } else { frame }
}

/// The windows speaking, and which run of the icon is current: each start and stop begins a new run, so a frame from
/// an earlier one, posted late, isn't shown over a newer one.
#[derive(Default)]
pub struct Motion {
    speaking: Speaking,
    run: u64,
}

/// `window` (its label) started or stopped speaking (the set_playing command). Needs Mutex<Motion> managed.
pub fn report(app: &AppHandle, window: &str, speaking: bool) {
    let Some(state) = app.try_state::<Mutex<Motion>>() else { return };
    let mut motion = state.lock().unwrap();
    let Some(moving) = motion.speaking.report(window, speaking) else { return };
    motion.run += 1;
    let run = motion.run;
    // Let go before posting: on the main thread, posting runs the task at once and it takes the lock again.
    drop(motion);
    if !moving {
        show(app, run, Frame::Idle);
        return;
    }
    // Ticks with Reduce Motion on too (each one showing the still icon), so turning it off mid-reading starts the motion.
    let app = app.clone();
    thread::spawn(move || {
        for tick in 0u64.. {
            if current_run(&app) != run {
                break;
            }
            show(&app, run, reading_frame(tick));
            thread::sleep(FRAME_EVERY);
        }
    });
}

fn current_run(app: &AppHandle) -> u64 {
    app.state::<Mutex<Motion>>().lock().unwrap().run
}

/// Show `frame` on the main thread, unless a newer run has begun by the time it runs; the still icon in place of a
/// reading frame with Reduce Motion on. The same frame again changes nothing.
fn show(app: &AppHandle, run: u64, frame: Frame) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        thread_local! {
            /// The frame showing (main thread only); the tray starts with the still icon.
            static SHOWN: Cell<Frame> = const { Cell::new(Frame::Idle) };
        }
        if current_run(&handle) != run {
            return;
        }
        let frame = shown_for(frame, frame != Frame::Idle && reduce_motion());
        if SHOWN.get() == frame {
            return;
        }
        if let Some(tray) = handle.tray_by_id("voisynk") {
            if tray.set_icon_with_as_template(Some(image(frame)), true).is_ok() {
                SHOWN.set(frame);
            }
        }
    });
}

#[cfg(target_os = "macos")]
fn reduce_motion() -> bool {
    objc2_app_kit::NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

#[cfg(not(target_os = "macos"))]
fn reduce_motion() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_reading_frames_go_top_middle_bottom_and_round_again() {
        let frames: Vec<Frame> = (0..7).map(reading_frame).collect();
        use Frame::*;
        assert_eq!(frames, [First, Second, Third, First, Second, Third, First]);
    }

    #[test]
    fn the_icon_moves_from_the_first_window_speaking_to_the_last_stopping() {
        let mut speaking = Speaking::default();
        assert_eq!(speaking.report("panel", true), Some(true), "the first starts it");
        assert_eq!(speaking.report("panel", true), None, "the same window again");
        assert_eq!(speaking.report("another", true), None, "a second window");
        assert_eq!(speaking.report("panel", false), None, "one still speaking");
        assert_eq!(speaking.report("another", false), Some(false), "the last stops it");
        assert_eq!(speaking.report("another", false), None, "only once");
    }

    #[test]
    fn a_window_that_wasnt_speaking_stopping_changes_nothing() {
        let mut speaking = Speaking::default();
        assert_eq!(speaking.report("panel", false), None);
        speaking.report("panel", true);
        assert_eq!(speaking.report("another", false), None);
    }

    #[test]
    fn reduce_motion_keeps_the_still_icon() {
        for frame in [Frame::Idle, Frame::First, Frame::Second, Frame::Third] {
            assert_eq!(shown_for(frame, true), Frame::Idle, "{frame:?}");
            assert_eq!(shown_for(frame, false), frame, "{frame:?}");
        }
    }

    #[test]
    fn every_frame_is_a_36_pixel_square() {
        for frame in [Frame::Idle, Frame::First, Frame::Second, Frame::Third] {
            let image = image(frame);
            assert_eq!((image.width(), image.height()), (36, 36), "{frame:?}");
        }
    }
}
