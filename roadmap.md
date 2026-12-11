# SchematicWeb roadmap

The [prototype](docs/design/prototype-plan.md), Stage 1 file compatibility and Stage 2 wiring and placement are implemented. The [editor design](docs/design/editor.md) records the current behaviour and verification.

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

## 5. Pilot and switch

Run a full authoring and publishing cycle in desktop Chromium and Firefox. Include native Safari if it is a launch target. Use built-in Node tests for format, topology and export geometry, plus a short browser checklist for actual pointer, keyboard, download, storage and SVG behaviour. Measure load, drag preview and undo on a representative large drawing.

Release the static app in parallel with Qt. Switch the default editor after you have created and revised a real drawing in SchematicWeb, exported it for publication, and reopened a web-written copy in Qt. Keep the final Qt package and an earlier static release available during the pilot. Track the command-line decision independently of the editor switch.

## Next approval

Review and approve the Stage 3 layout and publishing scope before implementation. Keep v15 as the shared write format through the pilot. Review any future format change, choice of public recovery origin, or decision to retire the Qt CLI separately.
