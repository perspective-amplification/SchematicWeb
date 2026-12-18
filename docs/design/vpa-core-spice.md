# VPA Core simulation

Open the [VPA Core drawing](../../examples/VPACore.schematic). Under **SPICE export**, choose **Setup · DC operating point**, use **Open setup** to load the [VPA setup JSON](../../examples/vpa-core.spice.json), and select the four local model files under **Import model files**. The source settings and numbered model pin mappings are editable in the dialog. **Save setup** downloads a companion file without the model files. Use **Save .cir** for desktop ngspice or **Run in browser**. Check the DC result before changing the analysis to **Setup · AC sweep**.

## Runnable setup link

Once deployed, the [runnable VPA Core link](https://perspective-amplification.github.io/SchematicWeb/?file=examples%2FVPACore.schematic&setup=examples%2Fvpa-core.spice.json) opens the drawing and its hosted setup together. The dialog starts in **Setup · DC operating point**. Attach the four model files below, then click **Run in browser**. Change to **Setup · AC sweep** to run the frequency response with the same files attached.

**Copy setup link** shares the published drawing and setup with the currently selected analysis. Local changes can be saved as a companion file and hosted separately. A recovery draft takes precedence when opening a link.

Check **Remember imported files in this browser** before adding the files to keep them in the site's local model library. Reopening the runnable link in the same browser profile resolves saved models by name and type. Choose a file if more than one saved version matches. **Local model library** lists saved files and lets you replace or remove them. File contents stay in browser storage. Leave the checkbox clear for session-only attachments.

Use **Back up model library** under **Local model library** to download the saved model files as one versioned `.spice-model-library.json` file. It contains the original model text and filenames. In another browser profile, open a setup and choose **Restore model library**. SchematicWeb checks every file and its fingerprint before adding any entries, skips files already saved, and keeps distinct model versions available for selection. Only remembered files are backed up.

The VPA Core setup pins the SHA-256 fingerprint of each of the four model files. The fingerprint covers the UTF-8 model text as read by the browser. An exact saved match takes precedence over other versions. If only a different file is available, the setup reports a mismatch and blocks **Run in browser**. Attach the verified file to restore readiness, or explicitly choose an alternative for the current session. To make that alternative permanent, select **Update model fingerprints** and save the setup. Setups without fingerprints still resolve models by name and type.

## Model files

The pinned model checklist shows whether each file is missing, mismatched, verified or overridden for the session. Its manufacturer links are tied to the expected fingerprints. Download the files locally and use Attach or Replace in each checklist row. The row checks the file as soon as you select it. An exact match can be remembered in this browser. A mismatched file cannot displace a verified match. Use Download source in any pinned row to apply or remove an HTTPS link, then Save setup to keep the change. A link becomes inactive if its pin changes. Review and apply the source again to associate it with the new fingerprint. Download and attach reads the source directly in the browser and compares its fingerprint before using or remembering it. If the host blocks cross-origin reads, use the source link and attach the downloaded file locally. For a pinned ZIP source, Attach and Replace can extract the configured filename directly from a local ZIP. The extracted model must match the pin before it can be used or remembered. Download and attach missing models tries all unresolved pins with active download sources and reports any files that still need manual attachment in their rows. Drop one model file or ZIP on its row to use the same checks as Attach or Replace. Drop files or folders above the model rows or use Attach local files and ZIPs to select files. Choose model folder opens a folder picker where supported. Picking or dropping a folder includes nested files and shows their relative paths in the batch feedback. Where the browser supports directory handles, Remember model folder saves a read-only folder handle in this browser. Rescan model folder checks the current files on demand, and Choose model folder is available if access is unavailable. Forget model folder removes the saved handle and keeps remembered model files. Each runnable drawing and setup link has its own folder and automatic check setting. Open Remembered model folders from the toolbar to change or forget a folder and toggle automatic rescanning without opening the setup. Each row shows current browser read permission without prompting and links to the runnable setup in a new tab. If permission needs renewing, Restore read access requests read-only access for that folder and updates the row. The folder is scanned when you open the setup with automatic rescanning enabled or choose to rescan. In the manager, Rescan folder checks the current hosted setup pins, saves exact matches to the local model library, and lists the results by pin without opening the setup. Rescan all remembered folders checks each setup in turn, skips folders without read access without prompting, and summarises the outcomes. Use Attach file or ZIP beside an unresolved pin to verify and save a local model from the manager. When a pin has a download source, Download and attach verifies and saves the file in one step. If the source blocks browser access, open the download link and attach the local file or ZIP. Use Download and attach missing models in the manager to try the setup’s unresolved download sources in one batch. A failed download leaves its pin available for manual attachment. Download missing models for all setups checks every listed setup without scanning its folder and reuses exact models saved earlier in the same batch. Drop model files, ZIPs or folders onto a manager row or use Attach local files and ZIPs to check a mixed batch against the current setup pins, save exact matches and report unresolved pins and problem files. Use Choose model folder on a manager row for the same one-time scan as a folder drop. Select Replace remembered folder first to save the new read-only folder for that setup as part of the scan. The option also applies when you drop a single folder with a browser-provided handle. Multiple folders are scanned once and preserve the existing association. Both include subfolders and report problem files by relative path. Drop model files, ZIPs or folders in the all-setups area or use Attach local files and ZIPs for all setups to check one selection against every listed setup. Choose model folder for all setups runs the same one-time scan as an all-setups folder drop. Alternatively, select manager rows and choose a folder for those setups. Enable Remember this folder for selected setups to replace only their saved folders while keeping their automatic rescan settings. Both include subfolders, and the batch reports unreadable and unmatched items by relative path in the summary. Use existing remembered folder to assign a folder remembered before this change. Enable Check remembered folder when opening runnable setups to look for missing pinned models after the local library loads. The automatic scan uses existing read access and attaches exact matches. If access needs renewing, use Rescan model folder or Choose model folder. Both methods accept a mixed selection, match model declarations and fingerprints to the pins, and report unused files and unresolved pins. Exact matches are attached even if other files fail.

- onsemi [MMBFJ201](https://www.onsemi.com/download/models/lib/mmbfj201.lib), [SS8550](https://www.onsemi.com/download/models/lib/ss8550.lib) and [SS8050](https://www.onsemi.com/download/models/lib/ss8050.lib). Save the three `.lib` files.
- [TI TL072 PSpice model](https://www.ti.com/lit/zip/SLOJ067). Attach the ZIP directly from the TL072 row to extract and verify `TL072.301`, or attach the extracted file. This is a TL072 family macromodel for the fitted ST TL072CDT. Its header specifies ±15 V, so the 9 V single-supply results are a simulation comparison rather than a measured guarantee.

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

## Knob sweep

Choose **Setup · Knob sweep** and select **VR1** and **VR2**. The default comparison uses the main 0.01–3 V peak range at 1 kHz, with 250 ms duration and a 5 µs maximum step. Each row uses its own 10 mV gain reference. The comparison records DC bias first and reinitialises each transient from the operating point.

The flattening indicator flags a trace that spends at least 12% of a cycle within 1% of its peak-to-peak range from either extreme, in at least three of the final five cycles. It adds three finer samples in the first bracket. This detects shape change earlier than the hard clipping described above. In particular, the midpoint bracket can flag flattening before the stronger asymmetry near 2.5 V peak.

| VR1 | VR2 | Reference gain | THD at 3 V peak | First flattening bracket, V peak |
| ---: | ---: | ---: | ---: | ---: |
| 10% | 10% | −35.88 dB | 110.92% | None in sweep |
| 10% | 50% | −31.60 dB | 74.69% | 1.885–1.9475 |
| 10% | 90% | −31.36 dB | 76.30% | 1.5725–1.635 |
| 50% | 10% | −34.28 dB | 93.60% | 2.76–2.82 |
| 50% | 50% | −30.00 dB | 86.13% | 1.885–1.9475 |
| 50% | 90% | −29.76 dB | 88.58% | 1.5725–1.635 |
| 90% | 10% | −79.22 dB | 172.71% | None in sweep |
| 90% | 50% | −74.90 dB | 112.51% | 2.4475–2.51 |
| 90% | 90% | −74.65 dB | 94.41% | 1.635–1.6975 |

In desktop ngspice, rail current rose from 6.029 to 7.015 to 11.285 mA as VR1 moved from 10% to 50% to 90%. The corresponding OUT DC bias was 4.773, 4.894 and 4.524 V. None of the nine curves crossed 1 dB below its own low-level gain within this range. THD can exceed 100% when the measured harmonics together exceed the output fundamental.

Chrome and Firefox reproduced the DC bias and flattening brackets for all nine settings. At VR1/VR2 settings of 10%/90%, 50%/50% and 90%/50%, the largest browser-to-desktop differences across the sweeps were 0.037 dB of gain compression and 0.26 percentage points of THD. With the maximum timestep reduced to 2.5 µs, selected output traces around the transitions agreed to within 3.3 mV.

### Open the verified sweep

[Open the VPA Core sweep on GitHub Pages](https://perspective-amplification.github.io/SchematicWeb/?results=examples%2Fvpa-core.knob-results.json). The hosted archive contains the original 138 points, including 21 refinement points. The archive is 9.2 MB and has SHA-256 `e4366e1555dddc2b7b0077d9277450517950ea2454b1bcf3f0bcffa7a1476f62`. Use **Copy link to this view** after selecting overlays and a waveform to share that exact selection.
