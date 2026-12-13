# SchematicWeb roadmap

The [prototype](docs/design/prototype-plan.md) and the first four stages are implemented locally. The [editor design](docs/design/editor.md) records the current behaviour and verification.

Keep the prototype's static deployment model. Ship HTML, CSS, native JavaScript modules, SVG and symbol data. Use browser APIs for editing, file exchange and local recovery. Development checks may use Node's built-in test runner and a static server. A released copy should run from ordinary static hosting without an application server, npm install, bundling, Qt or WebAssembly.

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

Run a full authoring and publishing cycle in desktop Chromium and Firefox. Include native Safari if it is a launch target. Use built-in Node tests for format, topology and export geometry, plus a short browser checklist for actual pointer, keyboard, download, storage and SVG behaviour. Measure load, drag preview and undo on a representative large drawing.

Release the static app in parallel with Qt. Switch the default editor after you have created and revised a real drawing in SchematicWeb, exported it for publication, and reopened a web-written copy in Qt. Keep the final Qt package and an earlier static release available during the pilot. Track the command-line decision independently of the editor switch.

### Pilot sequence

1. **Pin a candidate and establish the baseline.** Use the Stage 4 commit as the starting point. Run `node --test`. Keep the RC example as a quick smoke test and use Gargleblaster as the known publishing reference. Use a copy of Vortex Drive's complete schematic for the larger-drawing check. Record the candidate commit, Qt version, browser versions and machine.
2. **Test desktop Chrome or Edge and Firefox.** In each browser, use an ordinary profile for authoring and a clean profile for portability. Exercise placement, wiring, group layout, undo/redo, keyboard and clipboard behaviour, v15 download and reopen, draft recovery after reload, and custom library backup and restore. Test two tabs on the same origin and a failed storage write. Compare terminal connections, junctions and embedded symbols in Qt. At the published drawing size, inspect both SVG styles for clipping, label and note readability, crossings and fills. Record how the SVG looks with the chosen font and with fallback.
3. **Measure the larger drawing.** Record local-file open to visible canvas, pointer-to-preview time during a connected drag, and undo to visible update. Use five opens and at least ten drag and undo samples per browser on the same machine. Proposed gates are a median open under two seconds, a 95th-percentile drag update under 33 ms and a median undo under 100 ms. Record the actual timings even if a gate needs revisiting.
4. **Run one real authoring and publication cycle.** Choose an upcoming pedal schematic or a standalone circuit sheet you intend to publish. Start the drawing in SchematicWeb, revise it in a second session, and publish from an exported SVG after comparing it with Qt at its intended size. Reopen the web-written v15 project in Qt as the fallback check. Record any return to Qt and why. Assess same-file Save and Recent Files against this workflow.
5. **Release alongside Qt, then decide.** Confirm a single stable HTTPS origin before inviting routine use. Propose the existing organisation's GitHub Pages setup if suitable. Publish only the static assets, with no build step or runtime packages. Keep the previous static release and a known-good Qt package available. Roll back by redeploying the prior static files on the same origin. Before a planned origin change, download projects and back up custom symbols. Continue using `schematic-cli` for batch export.

### Switch criteria

Make SchematicWeb the default only after both desktop browser checks and the real publishing cycle pass, the larger drawing meets the agreed performance gates, and a web-saved project reopens in Qt with its expected connectivity and artwork. Treat lost edits, changed electrical connections, unreadable exports and broken Qt round trips as blockers. Record any accepted differences, particularly font fallback and the download-based file workflow. Keep Qt available while the pilot runs.

### Pilot decisions for approval

- Confirm the real drawing or circuit sheet to author and publish. Use RC, Gargleblaster and the complete Vortex Drive drawing as the proposed checks.
- Confirm desktop Chromium and Firefox as the pilot targets. Add native Safari only if it is a launch target.
- Confirm the performance gates and the stable HTTPS origin before deployment. Agree which file conveniences, if any, would block the switch.

### Editor refinements before release

The maintainer reports that the web and Qt round trip works and the download-based save workflow is comfortable. Review three canvas interaction refinements before publishing.

- **Toolbar.** Group file, editing and view actions. Use icons for recognisable actions, with accessible names and tooltips on hover and keyboard focus. Keep text where it identifies an action more clearly. Use the existing Perspective tokens and preserve active, disabled and focus states.
- **Symbol palette.** Replace the placement dropdown with a searchable, categorised palette of symbol thumbnails. Use the existing renderer and unified registry, including custom and document-local symbols and the existing visibility rules. Click a tile, then click the canvas to place it, or drag the tile directly. Keep Manage symbols in the panel and keep the panel's scrolling independent of the canvas.
- **Right-button pan.** Drag with the right mouse button anywhere on the canvas to pan, including over symbols and wires. Keep middle-button panning. Use a drag threshold and keep panning from editing, selecting or finishing a wire. Shift+right-click leaves the browser menu available on browsers that open it on button-down.

The symbol palette and right-button pan are implemented locally. Chrome and Firefox checks covered RC placement, a document-local symbol drop, right-drag over the drawing and during wire mode, and first-selection viewport stability on the complete Vortex Drive drawing. Toolbar icons and tooltips can follow the first release.

## Next approval

Review and approve the Stage 5 pilot scope before implementation. Keep v15 as the shared write format through the pilot. Review any future format change, choice of public recovery origin, or decision to retire the Qt CLI separately.
