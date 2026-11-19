import { useId, type ReactNode } from "react";

/** The rounded white box that holds rows, as in System Settings. */
export function Group({ children }: { children: ReactNode }) {
  return <div className="group">{children}</div>;
}

/** A row in a Group: the label on the left (with an optional second line under it), a control on the right. */
export function Row({ label, detail, children }: { label: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="row">
      <div className="row-label">
        <span id={id}>{label}</span>
        {detail != null && detail !== false && <small>{detail}</small>}
      </div>
      {children != null && children !== false && (
        <div className="row-control" role="group" aria-labelledby={id}>
          {children}
        </div>
      )}
    </div>
  );
}
