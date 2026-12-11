# Editor design

SchematicWeb is a static application. The browser loads native JavaScript modules directly. Node's built-in test runner checks the document and symbol modules independently of the editor.

## Documents and symbols

[`document.mjs`](../../document.mjs) reads format versions 1–15 and produces the current v15 model. It derives route endpoints from explicit terminal or node identities, validates routes and reports repairs. Connections and junction dots follow endpoint identity. Embedded symbols take precedence over the bundled library. Versions 1 and 2 resolve symbols from the bundled manifest and gain the required snapshots and layout alternatives when converted to v15. The [Qt file specification](https://github.com/perspective-amplification/schematic/blob/main/docs/file-format.md) defines the shared contract.

[`drawing.mjs`](../../drawing.mjs) renders the document as SVG in scene units, independently of the snap grid. It supports all five primitive types in the bundled library, and uses the same drawing renderer for the viewport and standard SVG export. Selection and the grid are separate viewport layers.

## Editing, downloads and recovery

Use **New drawing** to start on a blank grid. The Symbols selector follows manifest order and omits hidden layout variants. Choose **Add to canvas** and click a snapped position, or drag the button onto the canvas. Grid spacing is stored in the document in scene units. Changing it affects future snapping and leaves symbol sizes and existing positions alone.

**Draw wire** (W) starts from a terminal, junction or the interior of a single wire. The pointer preview uses horizontal-first bends. Click empty space to set a corner, click a connection site to finish, or double-click empty space to leave a free end. Escape cancels the draft. Route crossings keep separate endpoint identities. A branch splits a route and creates a junction only when the whole edit succeeds.

In Select mode, drag a component to move it or drag a wire segment perpendicular to its axis. Rotate with R or Shift+R and flip with H or V. Placement and transforms connect terminals that exactly touch a single unambiguous wire or junction. Delete preserves wire legs when removing a component, replacing its connected terminals with free nodes. After wiring edits, shared stretches are consolidated and eligible two-leg nodes are merged. Ambiguous connections remain separate.

Drag previews are temporary. Each accepted placement, wire, transform, deletion or grid change commits as one undo step. Undo and redo use document snapshots. Download writes a separate v15 file. SVG export uses the committed document and omits editor overlays.

Recovery retains one draft per browser profile and origin. Opening another drawing keeps the previous draft until the next committed edit. Browser Web Locks coordinate writes and discards between tabs using the original draft value as a comparison. A failed or conflicting write leaves the drawing in memory and reports that a project download is needed to keep the current edits.

## Verification

The [compatibility checks](../../tests/document.test.mjs) cover all 15 versions, the bundled manifest, layout alternatives, endpoint repair and invalid input. The Stage 1 browser checks used Chrome to move a component in the RC example and migrate the published Gargleblaster drawing. The Qt CLI loaded both browser downloads and a converted v2 fixture. Its standard SVGs for the original and migrated Gargleblaster drawing matched byte for byte. Chrome also exercised restoration, failed storage writes and competing tabs. Firefox and the Qt desktop window were outside these checks.

The [editing checks](../../tests/editing.test.mjs) build the RC circuit from a blank model and cover branch geometry, crossings, detach and merge behaviour, failed edits and grid snapping. For Stage 2, a Chrome canvas run built the same circuit from a blank drawing. Its component placements, terminal nets, junctions and route geometry matched snapshots from the Qt document model and undo controller through placement, wiring, reshaping, moving, deletion, undo and redo. The browser download reopened in the web app and loaded in the Qt CLI. The example's note and custom label position are covered by the later layout stage.
