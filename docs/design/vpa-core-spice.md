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

## Sine transient and clipping

With the same rails, impedances, model bindings and midpoint wipers, use **Setup · Sine transient** at 1 kHz, zero DC offset and 250 ms duration. Use 10 mV peak for the small-signal reference. Measure the final five periods after interpolation to 256 samples per period. Gains are relative to the generator before the 10 kΩ source resistor.

| Generator amplitude | Observation in desktop ngspice |
| --- | --- |
| 10 mV peak | −30.00 dB fundamental gain |
| 2.45 V peak | OUT reaches 2.22 V on the lower swing |
| 2.50 V peak | Lower swing approaches 1.58 V as asymmetric clipping sets in |
| 49.25 to 49.50 V peak | Brackets 1 dB attenuation below small-signal gain |

The gain increases through the first clipping region. The formal crossing on the high-drive branch is an extrapolation of the circuit models to an extreme source level. The clipping observation near 2.5 V peak is the relevant one for this setup.

| Maximum step | Desktop interpolated 1 dB crossing | Chrome and Firefox |
| --- | ---: | ---: |
| 5 µs | 49.368 V peak | 49.367 V peak |
| 2.5 µs | 49.357 V peak | 49.390 V peak |

The browsers agreed with desktop to within 12 mV peak sample error at 2.50 V drive with a 5 µs maximum step and within 3.3 mV at 2.5 µs. Near the formal crossing, the gain still bracketed 1 dB in both engines, but the output traces differed by as much as 2.34 V at individual samples and 0.134 V RMS. The exact overdriven waveform is sensitive to simulator and timestep differences.

## Amplitude sweep

Choose **Setup · Amplitude sweep** with the same 1 kHz sine settings. The default range is 0.01 to 3 V peak with a 0.25 V main step, plus 2.30 to 2.70 V peak at 0.025 V increments. It produces 30 levels and uses 10 mV peak as the gain reference. Select plotted points or use the **Inspect waveform** control to compare settled IN and OUT. The CSV contains gain, compression, THD and output extrema for every level.

Chrome and Firefox agreed with desktop ngspice within 0.016 dB of compression and 0.13 percentage points of THD across all 30 points. Between 2.45 and 2.50 V peak the lower output swing fell from about 2.22 to 1.58 V, with THD increasing from about 119% to 123% relative to the fundamental. Both points still showed gain expansion. A repeat using a 2.5 µs maximum time step matched the desktop output waveform to within 3.3 mV in the clipping region.
