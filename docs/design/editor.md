# Editor design

SchematicWeb is a static application. The browser loads native JavaScript modules directly. Node's built-in test runner checks the document and symbol modules independently of the editor.

## Documents and symbols

[`document.mjs`](../../document.mjs) reads format versions 1–15 and produces the current v15 model. It derives route endpoints from explicit terminal or node identities, validates routes and reports repairs. Connections and junction dots follow endpoint identity. Embedded symbols take precedence over the bundled library. Versions 1 and 2 resolve symbols from the bundled manifest and gain the required snapshots and layout alternatives when converted to v15. The [Qt file specification](https://github.com/perspective-amplification/schematic/blob/main/docs/file-format.md) defines the shared contract.

[`drawing.mjs`](../../drawing.mjs) renders the document as SVG in scene units, independently of the snap grid. It supports all five primitive types in the bundled library, and uses the same drawing renderer for the viewport and standard SVG export. Selection and the grid are separate viewport layers.

## Editing, downloads and recovery

The current editor supports single-component moves and value editing. Drag previews are temporary. A valid move updates attached routes as one undoable document edit. Undo and redo use document snapshots. Download writes a separate v15 file. SVG export uses the committed document and omits editor overlays.

Recovery retains one draft per browser profile and origin. Opening another drawing keeps the previous draft until the next committed edit. Browser Web Locks coordinate writes and discards between tabs using the original draft value as a comparison. A failed or conflicting write leaves the drawing in memory and reports that a project download is needed to keep the current edits.

## Verification

The [compatibility checks](../../tests/document.test.mjs) cover all 15 versions, the bundled manifest, layout alternatives, endpoint repair and invalid input. The Stage 1 browser checks used Chrome to move a component in the RC example and migrate the published Gargleblaster drawing. The Qt CLI loaded both browser downloads and a converted v2 fixture. Its standard SVGs for the original and migrated Gargleblaster drawing matched byte for byte. Chrome also exercised restoration, failed storage writes and competing tabs. Firefox and the Qt desktop window were outside these checks.
