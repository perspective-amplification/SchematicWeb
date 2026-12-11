# Original prototype plan

This records the approved scope of the completed prototype. The [editor design](editor.md) describes the current application.

Test whether Schematic can become a static browser app while keeping its current drawing, save and export workflow. Use HTML, CSS, native JavaScript modules and SVG. Opening the app requires a browser and a static host. Development needs only a local static server on a stable origin. Skip the package manifest, build step, backend and runtime packages.

## Test drawing

Use a copy of [Schematic's RC low-pass example](../../rc-low-pass.schematic) as the sole fixture. It is a version-15 project with five components, embedded symbols, a three-leg junction, a mirrored jack, a rotated capacitor with offset labels, and a text note. It exercises considerably more than a blank drawing while keeping the expected output easy to inspect. Capture a standard-style SVG from Qt before starting. Keep the source file untouched.

## Implementation

1. **Open and render.** Open a local `.schematic` file through a file picker. Validate the v15 fields and geometry the prototype uses, and reject unsupported input before replacing the current drawing. Retain the full parsed document, including embedded symbol definitions and fields untouched by the editor. Keep document state in JavaScript and render it to SVG in scene units. Derive terminals from the embedded symbol, applying mirror, rotation and translation in that order. Derive junction dots from endpoint references. Render the fixture's labels and wrapped note. Pan and zoom the viewport, and keep the grid and selection UI in a separate SVG layer.
2. **Edit and undo.** Drag one component with document-grid snapping and edit one value in a small inspector. Moving C1 should update the two attached orthogonal routes while keeping their endpoint references and the branch node fixed. Preview deterministic endpoint bends, collapse redundant points, and reject a move if its routes would be invalid or if it would require creating a new connection. Commit each drag or value change once. Use whole-document snapshots for undo and redo. Wire creation, group transforms and library management are outside this prototype.
3. **Save a file and recover a draft.** Download a new `.schematic` file containing valid v15 JSON. Label the action **Download project** so it is clear that the original is untouched. After each committed edit, undo or redo, write one recovery record to browser storage with the current document, source name and timestamp. On reopening the app, offer **Restore** or **Discard** before the user opens another file. Keep the record after a download, since the browser does not confirm that the file reached disk. Guard against silently replacing a pending draft and surface storage failures. Recovery is scoped to the same browser profile and origin.
4. **Export SVG.** Use the same drawing renderer for the viewport and export. Serialize a standalone SVG with a transparent background, content bounds and a 10-unit margin, and editable SVG text. Exclude the grid, handles and other editor overlays. Render the standard drawing style and compare with the Qt baseline for geometry, label placement and legibility.

## Acceptance checks

- Open the original fixture and compare its browser rendering with the Qt SVG. Confirm the junction is visible, C1's offset labels and the note are readable, and the mirrored jack faces the right way.
- Move C1 one grid step toward open space, edit R1's value, then undo and redo both edits. Confirm that the connected routes stay orthogonal and attached, node 1 still joins three legs, and untargeted document fields survive.
- Download the project and reopen it in both the browser and Qt. Compare positions, values, route geometry, endpoint references and junction degree with the expected result. Try malformed JSON and a dangling endpoint and confirm that the open drawing remains intact.
- Reload after an unsaved edit. Restore the draft, confirm the committed change survived, then repeat and discard it. Open the original and confirm it has the original value and position. Verify that a blocked storage write produces visible feedback.
- Open the browser-exported SVG on its own. Confirm there is no clipping or editor UI and compare the edited layout with a standard-style Qt export of the downloaded file. Exercise the workflow in desktop Chrome or Edge and Firefox.

The decision after the prototype is whether explicit download plus browser recovery is comfortable for routine work, whether the edit preserves the existing file and connectivity contract, and whether the exported figure meets Schematic's presentation standard. This scope tests those questions before committing to a replacement editor.
