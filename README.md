# SchematicWeb

SchematicWeb is a browser editor for presentation-quality guitar pedal schematics. It is an early-stage companion to the Qt editor and uses the same `.schematic` format.

Create a drawing from a blank grid, place and transform symbols, draw and reshape wires, then lay out labels and text notes. Open projects from versions 1–15, download a v15 copy and export Standard or Hand-drawn SVG. The editor includes 74 symbols and saves one browser-local recovery draft after committed edits. **Save project** downloads a copy to your device.

**SPICE export** can save supported AC and DC netlists or run them locally with ngspice WebAssembly. The simulator loads on demand, so opening and editing drawings does not load the engine.

[Explore the verified VPA Core knob sweep](https://perspective-amplification.github.io/SchematicWeb/?results=examples%2Fvpa-core.knob-results.json). The saved results open directly in the browser, with shareable waveform selections and CSV downloads.

Use **Manage symbols** to import custom SVG artwork with optional Qt sidecar metadata, export symbol files, or back up and restore the writable library. Drawings embed the definitions they use.

## Link to a hosted schematic

Append `?file=` and the URL-encoded address of a hosted `.schematic` file to the editor URL. [Open the VPA Core drawing from a hosted link](https://perspective-amplification.github.io/SchematicWeb/?file=https%3A%2F%2Fperspective-amplification.github.io%2FSchematicWeb%2Fexamples%2fVPACore.schematic).

Use a direct HTTPS link to the file. If the file is on another origin, its server must allow the editor origin through CORS. For a public file, the server can send `Access-Control-Allow-Origin: *`. The editor prompts about an existing recovery draft first. Restore opens the draft, while Discard continues to the linked file.

## Deploy to GitHub Pages

Push a version tag such as `v1.2.0` on a commit that includes the Pages workflow to test and deploy that tagged revision. To deploy from `main`, run **Deploy SchematicWeb to Pages** manually from the repository's Actions tab and select `main`.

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
