# Project guidance

SchematicWeb follows the [Perspective Amplification software repository standard](https://github.com/perspective-amplification/standards/blob/main/software-repo-standard.md). This file is the single source of agent guidance. For branding and interface work, follow the [Perspective Amplification web app style standard](https://github.com/perspective-amplification/standards/blob/main/webapp-style/webapp-style-standard.md). In the sibling standards checkout, see `webapp-style/webapp-style-standard.md`. Use the checked-in [shared tokens](pa-tokens.css) and official brand marks. Serve fonts locally and keep the schematic canvas white in every theme.

## Project scope

SchematicWeb is a static browser editor for presentation-quality guitar pedal schematics. Keep the deployed app dependency-free. Use HTML, CSS, native JavaScript modules, SVG and checked-in symbol data. Node's built-in test runner is for development checks. Keep browser modules directly runnable over static HTTP without a build step.

Keep the document model independent of the viewport and derive electrical connectivity from terminal and node identities. Preserve the shared [Schematic file contract](https://github.com/perspective-amplification/schematic/blob/main/docs/file-format.md) and stable symbol terminal signatures. Coordinate an interface change with the Qt editor and update the contract documentation before changing the format.

Use [roadmap.md](roadmap.md) for proposals. Implement one reviewed stage at a time and update [design documentation](docs/design/editor.md) alongside behaviour changes. Check the code before describing current behaviour. Report the checks actually run and identify what remains unverified.

## Repository rules

- Keep GPL-3.0-or-later source notices and preserve the unmodified [LICENSE](LICENSE). Bundled symbol artwork carries its original [CC0 licence](symbols/LICENSE-ARTWORK).
- Keep [the dependency register](docs/third-party.md) current. Leave vendored dependencies and generated output alone in routine work.
- Flashing firmware, connecting to hardware and operating hardware require a specific request.
- Use British English. Commit or push only when asked.
