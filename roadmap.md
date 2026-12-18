# SchematicWeb roadmap

The [prototype](docs/design/prototype-plan.md), editor migration stages and Stage 5 browser and performance pilot are complete. SchematicWeb is published on [GitHub Pages](https://perspective-amplification.github.io/SchematicWeb/). The current release is [v1.48.0](https://github.com/perspective-amplification/SchematicWeb/releases/tag/v1.48.0), tagged at `8012b64`.

The editor ships as static HTML, CSS, native JavaScript modules, SVG and symbol data. It runs without an application server, package installation, bundling or Qt. The optional SPICE runner uses ngspice WASM. The [editor design](docs/design/editor.md) records current behaviour and verification.

Use the existing Qt editor and CLI as reference implementations during migration. Take one stage at a time and review its acceptance results before expanding the scope. The [Qt user guide](https://github.com/perspective-amplification/schematic/blob/main/docs/user-guide.md), [file format](https://github.com/perspective-amplification/schematic/blob/main/docs/file-format.md) and [design decisions](https://github.com/perspective-amplification/schematic/blob/main/DECISIONS.md) define the starting behaviour.

## 1. Open existing drawings safely

- Keep the versioned `.schematic` format. Read versions 1–15, migrate to the current in-memory model, and write v15 that Qt can reopen. Derive endpoint coordinates from terminal or node identities, surface repairs, and reject invalid geometry before replacing an open document. Preserve embedded symbol snapshots, terminal ordering and layout alternatives. Resolve old files without snapshots using the bundled registry.
- Bring over the complete built-in symbol collection, including hidden variants, through its category manifest. Extend the SVG renderer to cover every stored primitive and fill. Keep world units independent of the grid. Keep document state and validation in plain modules with the SVG viewport consuming their output.
- Keep **Download project** and the recovery prompt you tried. Make recovery explicit when switching files or opening another tab. Preserve the last valid draft on a failed write, offer restore or discard, and keep downloaded project files portable. Settle the release hostname and path before inviting routine use so there is a stable address for recovery.

**Done when** the RC example, representative older versions and at least one of your publication drawings render and round-trip through both editors. Broken files leave the current document and draft intact. Use sanitised or generated fixtures in the repo when a real drawing is private.

## 2. Replace the wiring and placement workflow

- Add the symbol palette, placement, configurable grid, wire drawing and deletion, segment drags, and component moves and transforms. Model a route as orthogonal vertices plus terminal or node references. Derive nets and dots from those references. Apply Qt's exact-contact rule for unambiguous attachment, preserve intentional crossings, detach wires when components are deleted and apply deterministic connection tidy-up.
- Keep drag previews temporary. Commit each operation as one validated document transaction with one undo step. Make the history strategy a measured choice using representative full drawings. Start with snapshots, which the prototype already uses.
- Write behaviour checks against the Qt rules and compare nets with stable terminal identities. Surviving wire IDs and exact corner placement can vary where the agreed behaviour permits it. Test geometry separately so a net comparison cannot hide a routing regression.

**Done when** you can build the RC drawing from a blank page, branch a wire, leave a crossing unjoined, reshape a segment and move or delete a wired part. Compare topology, junctions and route validity with Qt, including after undo, redo, save and reopen.

## 3. Replace layout and publishing workflows

- Add group and directional box selection, group transforms, topology-preserving copy/cut/paste, editable reference and custom properties, movable property blocks and text notes with wrapping and resize handles. Provide canvas and text-field shortcuts with the appropriate focus behaviour.
- Use one drawing renderer for the editor and standalone SVG. Bring over Standard and Hand-drawn output, configurable fonts and sizes, and editable SVG text. Review font embedding explicitly because canvas appearance, installed fonts and portable export are different concerns. Use transparent bounds and the current export margin.
- Test the drawing you actually publish at its usual output size. Compare labels, wrapping, wire crossings, fills and junction dots visually. Record any acceptable text metric or styling differences.

**Done when** you can revise a publication drawing end to end and use the web SVG in the same publishing workflow. Undoing and reopening the project should preserve the layout you accepted.

## 4. Replace library authoring and finish the file workflow

- Support the current restricted SVG import/export profile and metadata sidecar, terminal placement and layouts, a writable custom library, and the embedded-symbol conflict choices. Use the same lookup and validation for bundled, imported and document-local symbols. Treat imported SVG as artwork data and generate fresh SVG from validated primitives.
- Give the browser-local library explicit backup and restore. Make any same-file Save or recent-file conveniences optional enhancements to the tested download/open workflow. Verify recovery in ordinary browser profiles, with blocked or full storage, and with concurrent tabs.
- Decide explicitly how existing `schematic-cli` automation will be supported. If batch export is required, scope a separate Node built-ins entry point and prove it can share layout and SVG output with the editor. Until that path is verified, keep the Qt CLI available for users who depend on it.

**Done when** an imported custom symbol survives a library backup and restore and a document containing it opens correctly in a clean browser profile and in Qt. Record which desktop and CLI conveniences have an equivalent and which you approve as exceptions.

### Stage 4 implementation sequence

1. **Convert and export a symbol.** Port the [Qt SVG profile and sidecar contract](https://github.com/perspective-amplification/schematic/blob/main/docs/design/symbol-import.md). Accept a bare SVG or an SVG and JSON sidecar selected together. Resolve the sidecar filename among the selected files. Convert supported SVG shapes, paths, transforms and fills into native primitives, subtract the chosen origin and validate with the existing symbol registry. Parse SVG as detached XML and render a fresh preview from the converted data. Export canonical SVG plus the existing JSON sidecar format. Check the Qt Grid 10 templates in both directions, including terminals, origin, transforms and fills. Check that malformed or unsupported input produces the appropriate error or warning.
2. **Author and store a library entry.** Add a preview with editable metadata, origin and ordered terminals, with coordinate entry and placement on the preview. Preserve layout controls and terminal-role mappings from a sidecar and allow editing them against the available variants. Add imported definitions to the existing palette and keep the bundled, writable and document-local sources in one registry. Store the writable library in IndexedDB, including original source and explicit bundled overrides. Validate the full candidate library before committing a transaction. Update artwork under an existing ID only if terminal count, order, names and positions match. Back up the writable library as one versioned JSON download and review conflicts before an atomic restore.
3. **Review symbols when opening a project.** Use embedded definitions by default. Offer to add missing symbols to the writable library. For compatible differences, offer to keep the document's copy, adopt the library copy for this document, or explicitly update the library. For different terminal signatures, keep the embedded definition and explain why. Review the batch before applying any updates. Validate the candidate document and all library changes before committing. Keep the current drawing and library intact on cancellation or a failed write. Apply the same conflict rules to layout alternatives as to placed symbols. Keep writing v15.
4. **Verify the round trip and file workflow.** Create a new test ID from a Qt Grid 10 template, import it, edit its metadata and origin, then place and wire it in a copy of the RC example. Export its SVG and sidecar and re-import them in Qt. Download the drawing and open it in Qt and a clean browser profile before restoring the library backup. Confirm that artwork, terminal identities, junctions and layout alternatives survive. Then restore the backup and confirm the custom symbol is available for fresh placement. Exercise compatible and incompatible conflicts, cancellation, blocked or full storage, and overlapping writes from two tabs. Confirm the previous library and recovery draft are still available after a failed write.

### Decisions for approval

- Use IndexedDB for the library and a versioned JSON file for backup. Keep the existing browser recovery draft and explicit project downloads. Same-file Save and Recent Files can be assessed during the pilot.
- Keep Qt’s symbol sidecar and v15 project interoperability. Retain hand-authored sources in the library backup and use canonical exports when a definition comes from an embedded snapshot.
- Keep `schematic-cli` as the supported batch exporter for this stage. Scope a dependency-free replacement separately if the pilot shows a need.

## 5. Pilot and switch

The [Stage 5 pilot report](docs/design/stage-5-pilot.md) records the completed Chrome and Firefox checks using the RC example, Gargleblaster and the complete Vortex Drive drawing.

- RC exercised editing, undo and redo, v15 reopening in Qt, browser recovery, and custom library backup and restore.
- Gargleblaster exercised Standard and Hand-drawn SVG export at publication size, including font fallback.
- Vortex Drive met all three performance targets in both browsers. The first-selection canvas shift was fixed and retested in Chrome and Firefox.

SchematicWeb is now the default editor for `.schematic` files. The maintainer confirmed that the v15 round trip worked in both editors and that the Save workflow was suitable for routine use. The Qt desktop app is deprecated, and existing desktop releases remain available for interoperability. The `schematic-cli` tool remains available for batch SVG export. [Qt desktop deprecation](https://github.com/perspective-amplification/schematic/pull/1)

The pilot follow-up verified editing, saving and reopening a real Gargleblaster drawing and publishing both SVG styles in the [Gargleblaster proof](https://perspective-amplification.github.io/SchematicWeb/examples/gargleblaster-proof/). Clean Chrome and Firefox verified the live exports. The maintainer verified native clipboard prompts in Chrome and Firefox. Accepting the prompt pasted the test component, and dismissing it left the drawing unchanged in both browsers. The Stage 5 pilot checks are complete. [Pilot follow-up](docs/design/stage-5-pilot.md#publication-proof-and-clipboard-follow-up)

## Current release

[v1.48.0](https://github.com/perspective-amplification/SchematicWeb/releases/tag/v1.48.0) adds one-time model folder scans and optional remembered-folder replacement for selected setup rows. Clean Chrome verification covered two rows, replacement of only the selected row, and reopening VPA Core with the replacement folder and all four verified models. [Runnable VPA Core setup](https://perspective-amplification.github.io/SchematicWeb/?file=examples%2FVPACore.schematic&setup=examples%2Fvpa-core.spice.json)

Version tags deploy automatically to GitHub Pages. Deployments from `main` are manual.
