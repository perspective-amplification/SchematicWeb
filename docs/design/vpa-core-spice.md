# VPA Core simulation

Open the [VPA Core drawing](../../examples/VPACore.schematic). Under **SPICE export**, choose **Setup · DC operating point**, use **Open setup** to load the [VPA setup JSON](../../examples/vpa-core.spice.json), and select the four local model files under **Import model files**. The source settings and numbered model pin mappings are editable in the dialog. **Save setup** downloads a companion file without the model files. Use **Save .cir** for desktop ngspice or **Run in browser**. Check the DC result before changing the analysis to **Setup · AC sweep**.

## Model files

- onsemi [MMBFJ201](https://www.onsemi.com/download/models/lib/mmbfj201.lib), [SS8550](https://www.onsemi.com/download/models/lib/ss8550.lib) and [SS8050](https://www.onsemi.com/download/models/lib/ss8050.lib). Save the three `.lib` files.
- [TI TL072 PSpice model](https://www.ti.com/lit/zip/SLOJ067). Extract `TL072.301` and select it with the three transistor files. This is a TL072 family macromodel for the fitted ST TL072CDT. Its header specifies ±15 V, so the 9 V single-supply results are a simulation comparison rather than a measured guarantee.

The Helix8 full drawing joins the Q7/Q8 emitter net to ground and feeds the core from +9 V. The PSU shows Vref buffered from an equal 10 kΩ divider across 9 V. The EasyEDA power amplifier sheet identifies the fitted devices as MMBFJ201, SS8550, SS8050 and TL072CDT. The setup preserves the published core topology and uses ideal 9 V and 4.5 V sources for those rails. It uses 10 kΩ source resistance, 100 kΩ output load and both linear pots at midpoint. The wiper-to-end shorts in the drawing carry over to the pot models.

The importer converts the TL072 model's two linear POLY sources to equivalent behavioural sources for the WASM build. It omits the four MMBFJ201 parameters that desktop ngspice 47 reports as unrecognised and ignores: ISR, NR, ALPHA and VK. The vendor model files are loaded locally.

## Reference check

The [hand-written reference deck](../../tests/fixtures/vpa-core-reference.cir) expects the four original model files concatenated as `vpa-models.lib` alongside it. Remove the trailing DOS EOF character from `TL072.301` before concatenation. Run with desktop ngspice 47 in batch mode. For the reference sweep, replace `.op` with `.ac dec 200 10 1meg` and `.print ac vm(out)`.

| Result | Desktop reference and generated deck |
| --- | ---: |
| Q1 and Q2 drain voltage | 8.421084 V |
| Q2 source voltage | 3.392955 V |
| Q9 drain voltage | 4.689616 V |
| Q9 source voltage | 4.677225 V |
| OUT bias | 4.893914 V |
| 9 V rail current | 7.01453 mA |
| Gain at 100 Hz | −39.2831 dB |
| Gain at 1 kHz | −29.9969 dB |
| Gain at 10 kHz | −29.6692 dB |

Chrome and Firefox matched the desktop sweep at all 1,001 frequency points and showed the same OUT bias and 9 V rail current. Q9 has only about 12 mV drain-to-source headroom in this operating point. These tests establish that the decks agree under this setup.
