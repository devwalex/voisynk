import { PermissionRows } from "../permissions/PermissionRows";

export function PermissionsStep() {
  return (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Let Voisynk see your text
      </h2>
      <p className="soft">macOS asks you to allow these once. Open Settings, turn on Voisynk, then come back here.</p>
      <PermissionRows />
      <p className="setup-note">You can allow these later in Voisynk's Settings.</p>
    </>
  );
}
