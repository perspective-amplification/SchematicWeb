# SchematicWeb

SchematicWeb is a dependency-free browser editor for presentation-quality guitar pedal schematics. It is an early-stage companion to the Qt editor and uses the same `.schematic` format.

Create a drawing from a blank grid, place and transform symbols, draw and reshape wires, then lay out labels and text notes. Open projects from versions 1–15, download a v15 copy and export Standard or Hand-drawn SVG. The editor includes 74 symbols and saves one browser-local recovery draft after committed edits. Try **Open RC example** for a drawing with a wired capacitor and a three-way junction.

Use **Manage symbols** to import custom SVG artwork with optional Qt sidecar metadata, export symbol files, or back up and restore the writable library. Drawings embed the definitions they use.

## Build and run

Serve this folder over HTTP. With Python installed, run the following from the repository root.

```sh
python -m http.server 8015 --bind 127.0.0.1
```

Open [SchematicWeb](http://127.0.0.1:8015/) in your browser. Use the same address and browser profile when testing recovery. A hosted copy uses HTTPS and serves the HTML, CSS, JavaScript modules, brand SVGs and favicons, RC example, and `fonts/` and `symbols/` directories directly. There is no install or build step.

Run the compatibility checks with Node.js 22 or later.

```sh
node --test
```

See the [editor design](docs/design/editor.md) for controls, file behaviour and verification, and the [roadmap](roadmap.md) for the remaining editor stages.

## Licence

Software is [GPL-3.0-or-later](LICENSE). Bundled symbol artwork retains its [CC0-1.0 dedication](symbols/LICENSE-ARTWORK). See the [dependency register](docs/third-party.md).

## Companion projects

| Project | Relationship |
| --- | --- |
| [Schematic](https://github.com/perspective-amplification/schematic) | Qt editor, file format reference, symbol collection and command-line SVG exporter. |
| [ToneStack 2](https://github.com/perspective-amplification/tonestack-2) | Companion browser application for exploring guitar pedal tone circuits. |
