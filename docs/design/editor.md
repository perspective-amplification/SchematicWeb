# Editor design

SchematicWeb is a static application. The browser loads native JavaScript modules directly. Node's built-in test runner checks the document and symbol modules independently of the editor.

## Documents and symbols

[`document.mjs`](../../document.mjs) reads format versions 1–15 and produces the current v15 model. It derives route endpoints from explicit terminal or node identities, validates routes and reports repairs. Connections and junction dots follow endpoint identity. Embedded symbols take precedence over the bundled library. Versions 1 and 2 resolve symbols from the bundled manifest and gain the required snapshots and layout alternatives when converted to v15. The [Qt file specification](https://github.com/perspective-amplification/schematic/blob/main/docs/file-format.md) defines the shared contract.

[`drawing.mjs`](../../drawing.mjs) renders the document as SVG in scene units, independently of the snap grid. It supports all five primitive types in the bundled library, and uses the same drawing renderer for the viewport and standard SVG export. Selection and the grid are separate viewport layers.

## Editing, downloads and recovery

Use **New drawing** to start on a blank grid. The Symbols selector follows manifest order and omits hidden layout variants. Choose **Add to canvas** and click a snapped position, or drag the button onto the canvas. Grid spacing is stored in the document in scene units. Changing it affects future snapping and leaves symbol sizes and existing positions alone.

**Draw wire** (W) starts from a terminal, junction or the interior of a single wire. The pointer preview uses horizontal-first bends. Click empty space to set a corner, click a connection site to finish, or double-click empty space to leave a free end. Escape cancels the draft. Route crossings keep separate endpoint identities. A branch splits a route and creates a junction only when the whole edit succeeds.

In Select mode, drag a component to move it or drag a wire segment perpendicular to its axis. Rotate with R or Shift+R and flip with H or V. Placement and transforms connect terminals that exactly touch a single unambiguous wire or junction. Delete preserves wire legs when removing a component, replacing its connected terminals with free nodes. After wiring edits, shared stretches are consolidated and eligible two-leg nodes are merged. Ambiguous connections remain separate.

Drag left to right on empty canvas for enclosure selection, or right to left for crossing selection. Ctrl-click toggles individual objects and Ctrl-drag adds box matches. Middle-drag pans. Mixed selections move, rotate and flip around one common pivot or displacement. Wire endpoints that remain outside the group stay attached, and text stays upright. Component box selection tests the individual drawn primitives and label bounds. Clipboard fragments include explicitly selected wires and preserve shared internal nodes. Boundary terminals on unselected components become free ends. Paste assigns fresh identities and references.

Edit the reference, value, visibility and custom properties in the inspector. Drag a property block to move its anchor independently on a two-unit grid. **Reset label position** restores automatic placement. **Text note** (T) places a note. Use the inspector for text, wrapping width, alignment and colours. Drag a selected note's side handle to change its width while holding the opposite edge fixed. Ctrl+Enter applies note text. Text fields retain their own editing and clipboard shortcuts.

Drag previews are temporary. Accepted edits commit one document and selection snapshot for undo or redo. Download writes a separate v15 file.

## Publishing

**Appearance** sets Standard or Hand-drawn rendering, with independent font families and label/note sizes. Hand-drawn offers individual or consistent symbol variation, a single or double stroke, and a looseness setting. The curves use the same seeded perturbation as Qt and retain the route endpoints. These choices are browser-profile preferences. Canvas and export use the same renderer. SVG export uses the committed document, editable text and a transparent ten-unit margin, leaving out editor overlays. The SVG references the configured font family. Viewers without that installed font use a fallback. System font embedding is outside this stage, and the app ships no fonts.

## Custom symbols

In **Manage symbols**, select an SVG alone or select it together with its Qt JSON sidecar. The importer reads the [Qt symbol profile](https://github.com/perspective-amplification/schematic/blob/main/docs/design/symbol-import.md), applying transforms and converting artwork to the same native primitives used by the bundled library. The preview is generated from those primitives. Use the coordinate fields or click on the preview to set an origin or add a terminal. Edit the ordered terminal list and optional layout controls as JSON. Queue all linked definitions before saving so reciprocal layout mappings can be validated together. For a selected component with layout controls, the inspector can switch definitions and route connections follow their mapped terminal roles.

The writable library uses IndexedDB scoped to the browser profile and origin. **Back up custom library** downloads the converted definitions, original SVG and sidecar data, and bundled override markers as one JSON file. Restore merges reviewed entries into the current library in one transaction. A same-ID replacement preserves terminal count, order, names and positions. Concurrent edits that invalidate a review require a fresh review. Export a symbol's canonical SVG and JSON sidecar using the two download buttons.

Drawings carry embedded symbol definitions and layout alternatives. On open, choose whether to keep embedded copies, install missing symbols, accept a compatible active definition, or explicitly update the library. Different terminal signatures keep the embedded copy. Project files remain v15. Download and recovery remain the project save workflow. The Qt CLI remains the batch exporter.

Recovery retains one draft per browser profile and origin. Opening another drawing keeps the previous draft until the next committed edit. Browser Web Locks coordinate writes and discards between tabs using the original draft value as a comparison. A failed or conflicting write leaves the drawing in memory and reports that a project download is needed to keep the current edits.

## Verification

The [compatibility checks](../../tests/document.test.mjs) cover all 15 versions, the bundled manifest, layout alternatives, endpoint repair and invalid input. The Stage 1 browser checks used Chrome to move a component in the RC example and migrate the published Gargleblaster drawing. The Qt CLI loaded both browser downloads and a converted v2 fixture. Its standard SVGs for the original and migrated Gargleblaster drawing matched byte for byte. Chrome also exercised restoration, failed storage writes and competing tabs. Firefox and the Qt desktop window were outside these checks.

The [editing checks](../../tests/editing.test.mjs) build the RC circuit from a blank model and cover branch geometry, crossings, detach and merge behaviour, failed edits and grid snapping. For Stage 2, a Chrome canvas run built the same circuit from a blank drawing. Its component placements, terminal nets, junctions and route geometry matched snapshots from the Qt document model and undo controller through placement, wiring, reshaping, moving, deletion, undo and redo. The browser download reopened in the web app and loaded in the Qt CLI. The example's note and custom label position are covered by the later layout stage.

The [layout checks](../../tests/layout.test.mjs) cover mixed transforms, clipboard topology, property and note validation, and repeatable hand-drawn geometry. For Stage 3, Chrome checks on a working copy of Gargleblaster exercised reference and custom properties, label dragging, note resizing, directional selection, mixed moves, clipboard, undo/redo and v15 reopen. The layout-only changes preserved the original routes and junctions. Qt CLI exports of the same download matched the browser SVGs' 55 visible text lines in both styles. Side-by-side inspection at the published drawing's 921-unit width showed similar routing, fills and junctions, with small differences in text spacing and the note box height.

The [symbol checks](../../tests/symbol-authoring.test.mjs) cover path conversion, origin translation, signatures, layout alternatives and conflict decisions. In Chrome, all four Qt Grid 10 templates round-tripped through canonical SVG and sidecars. A custom resistor with an edited origin was placed and wired in the RC example. Qt imported the downloaded SVG and sidecar, matched their definition with the project snapshot, and found both connected pins and all three junctions. A separate Chrome profile opened the drawing before installation, then restored the library backup and placed the symbol on a new drawing. The browser checks exercised conflict cancellation, selection of a compatible library copy, an incompatible terminal signature and simulated storage failure. Competing IndexedDB connections were checked for atomic updates.
