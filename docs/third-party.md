# Dependencies and licences

The editor uses built-in browser APIs. The checks use Node's built-in test runner.

## Optional simulation runtime

**Run in browser** loads ngspice 47 locally in a Web Worker. The JS and WebAssembly artifacts come from [Chris Collins's ngspice 47 build](https://geekychris.github.io/tools/spice/). See the [licence notices](../vendor/ngspice/LICENSE.txt) and [build and source information](../vendor/ngspice/README.md).

The symbol JSON files and manifest were copied intact from [Schematic](https://github.com/perspective-amplification/schematic). Symbol artwork is [CC0-1.0](../symbols/LICENSE-ARTWORK). The bundled RC low-pass drawing is the Schematic format example.

| CI tool | Revision or environment | Licence |
| --- | --- | --- |
| [actions/checkout](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1) | `3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1) | MIT |
| Node.js | Node runtime on the GitHub-hosted Ubuntu 24.04 runner | MIT and bundled component licences |

## Interface assets

The shared stylesheet was copied unchanged from the Perspective standards working tree based on commit `5feda7897a1c22c62358c03c8ac8bfbf81be5ef3`. The web style files were uncommitted in that checkout. The stylesheet SHA-256 is `a48f067b49cf50fcc61e1f706c27674e72a01092e57333040dd6ff25cc941704`. The vortex mark and favicons came from the Perspective website asset set at `b43fa6074138408fdaa4256ab8112a72ffea6d75`.

| Font | Source | Licence notice |
| --- | --- | --- |
| Patrick Hand | [Google Fonts upstream](https://github.com/google/fonts/tree/main/ofl/patrickhand), Regular TrueType | [SIL OFL 1.1](../fonts/patrick-hand-OFL.txt) |
| Inter | Fontsource Variable Inter 5.3.1, copied from ToneStack 2 | [SIL OFL 1.1](../fonts/inter-OFL.txt) |
| JetBrains Mono | Fontsource Variable JetBrains Mono 5.3.1, copied from ToneStack 2 | [SIL OFL 1.1](../fonts/jetbrains-mono-OFL.txt) |

The app serves these fonts locally for the interface. Document text continues to use the drawing's appearance preferences.
