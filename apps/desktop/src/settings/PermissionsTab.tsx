import { PermissionRows } from "../permissions/PermissionRows";

/** The two permissions, as setup's Permissions step shows them. */
export function PermissionsTab() {
  return (
    <>
      <p className="tab-intro soft">Voisynk needs these to read the text you select, and the text you pick on the screen.</p>
      <PermissionRows />
    </>
  );
}
