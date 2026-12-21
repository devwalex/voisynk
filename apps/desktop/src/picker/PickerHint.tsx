import { Icon } from "../ui/Icon";

/** The picker's hint, in the middle of the display: what to do, and (softer) that the highlight needs the page to stay still. */
export function PickerHint() {
  return (
    <div className="picker-hint">
      <p className="picker-hint-main">
        <Icon name="pick" />
        Drag a box around the text to read
        <span className="picker-hint-key">
          <kbd>Esc</kbd> to cancel
        </span>
      </p>
      <p className="picker-hint-note">
        <Icon name="still" />
        Keep the page still while it's read: the highlight stops if it scrolls or moves
      </p>
    </div>
  );
}
