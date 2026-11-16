/**
 * When the picker losing focus cancels the pick, as Esc does: another app taking focus gives the shortcuts back. Only
 * once the picker has had focus since it last answered or hid, as macOS may not give it focus as it appears.
 */
export function focusWatch() {
  let hadFocus = false;
  return {
    focused() {
      hadFocus = true;
    },
    /** The picker lost focus: whether that cancels the pick. */
    blurred(): boolean {
      const cancels = hadFocus;
      hadFocus = false;
      return cancels;
    },
    /** It answered, or hid: a blur cancels again only after a focus. */
    ended() {
      hadFocus = false;
    },
  };
}
