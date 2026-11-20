//! The coloured dot on the menu-bar icon (tray_status's Dot): a small round layer over the icon's bottom-right corner.
//! The icon stays a template image that macOS recolours for the menu bar; the dot keeps its own colour. Blue breathes
//! (opacity 1 → 0.35 → 1 over 1.6 s), and stands still with Reduce Motion on. macOS only.

use tauri::tray::TrayIcon;

use crate::tray_status::Dot;

/// Show `dot` on the icon (None: no dot). False when there's no status item to put it on. Main thread.
#[cfg(target_os = "macos")]
pub fn show(tray: &TrayIcon, dot: Option<Dot>) -> bool {
    tray.with_inner_tray_icon(move |inner| {
        let Some(item) = inner.ns_status_item() else { return false };
        // with_inner_tray_icon runs this on the main thread.
        let Some(mtm) = objc2::MainThreadMarker::new() else { return false };
        let Some(button) = item.button(mtm) else { return false };
        mac::show(&button, dot)
    })
    .unwrap_or(false)
}

#[cfg(not(target_os = "macos"))]
pub fn show(_tray: &TrayIcon, _dot: Option<Dot>) -> bool {
    true
}

#[cfg(target_os = "macos")]
mod mac {
    use std::cell::RefCell;

    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSColor, NSStatusBarButton, NSWorkspace};
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_foundation::{NSNumber, NSString};
    use objc2_quartz_core::{CABasicAnimation, CALayer, CAMediaTiming};

    use crate::tray_status::Dot;

    /// Across, in points.
    const SIZE: f64 = 6.0;
    /// From the button's right and bottom edges, in points.
    const INSET: f64 = 2.0;
    const BREATHING: &str = "breathing";

    /// The dot's layer, and the dot it shows.
    struct Shown {
        layer: Retained<CALayer>,
        /// None until it's first shown (Some(None): no dot).
        dot: Option<Option<Dot>>,
    }

    thread_local! {
        /// Made the first time (main thread only).
        static DOT: RefCell<Option<Shown>> = const { RefCell::new(None) };
    }

    /// False when the button has no layer to put the dot on. The same dot again only moves it into place: its colour
    /// stays, and blue keeps breathing without starting over (the top line changes several times a second while the
    /// voice downloads).
    pub fn show(button: &NSStatusBarButton, dot: Option<Dot>) -> bool {
        DOT.with(|cell| {
            let mut slot = cell.borrow_mut();
            let shown = slot.get_or_insert_with(|| {
                let layer = CALayer::new();
                layer.setCornerRadius(SIZE / 2.0);
                Shown { layer, dot: None }
            });
            let layer = &shown.layer;
            // On the button's layer: tried again each time until it's there, in case the button had none yet.
            if layer.superlayer().is_none() {
                button.setWantsLayer(true);
                match button.layer() {
                    Some(parent) => parent.addSublayer(layer),
                    None => return false,
                }
            }
            // Bottom right: a flipped button counts y from the top.
            let bounds = button.bounds();
            let y = if button.isFlipped() { bounds.size.height - SIZE - INSET } else { INSET };
            layer.setFrame(CGRect::new(CGPoint::new(bounds.size.width - SIZE - INSET, y), CGSize::new(SIZE, SIZE)));
            if shown.dot == Some(dot) {
                return true;
            }
            shown.dot = Some(dot);
            let layer = &shown.layer;
            layer.removeAnimationForKey(&NSString::from_str(BREATHING));
            let Some(dot) = dot else {
                layer.setHidden(true);
                return true;
            };
            let colour = match dot {
                Dot::SettingUp => NSColor::systemBlueColor(),
                Dot::Attention => NSColor::systemOrangeColor(),
                Dot::Problem => NSColor::systemRedColor(),
                Dot::Update => NSColor::systemGreenColor(),
            };
            layer.setBackgroundColor(Some(&colour.CGColor()));
            layer.setHidden(false);
            if dot == Dot::SettingUp && !NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion() {
                layer.addAnimation_forKey(&breathing(), Some(&NSString::from_str(BREATHING)));
            }
            true
        })
    }

    /// Opacity 1 → 0.35 and back, 0.8 s each way, for as long as it's on.
    fn breathing() -> Retained<CABasicAnimation> {
        let animation = CABasicAnimation::animationWithKeyPath(Some(&NSString::from_str("opacity")));
        let (from, to) = (NSNumber::numberWithFloat(1.0), NSNumber::numberWithFloat(0.35));
        let (from, to): (&AnyObject, &AnyObject) = (&from, &to);
        // SAFETY: the values must suit the key path's type; opacity animates between numbers, which these are.
        unsafe {
            animation.setFromValue(Some(from));
            animation.setToValue(Some(to));
        }
        animation.setDuration(0.8);
        animation.setAutoreverses(true);
        animation.setRepeatCount(f32::INFINITY);
        animation
    }
}
