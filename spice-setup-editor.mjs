// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { endpointKey, property } from './document.mjs';
import { mappedDevice, readModels } from './mapped-spice.mjs';
import { listModelFiles, modelFileRecord, modelLibraryBackup, resolveModelFiles, restoreModelLibraryBackup,
  writeModelFiles, readModelFolder, writeModelFolder, readAutoRescan, writeAutoRescan } from './spice-model-library.mjs';
import { AmbiguousZipModelError, downloadModelFile, isModelZip, MissingZipModelError, modelFileFromZip } from './spice-model-download.mjs';
import { sweepDefaults } from './spice-sweep.mjs';

const sourceFields = [
  ['supply', 'DC supply', 'volts', 'Voltage (V)'],
  ['bias', 'DC reference', 'volts', 'Voltage (V)'],
  ['input', 'AC input (1 V)', 'ohms', 'Source impedance (Ω)'],
  ['output', 'Output', 'ohms', 'Load impedance (Ω)'],
];

const transientFields = [
  ['peak', 1, 0.01], ['frequency', 1, 1000], ['offset', 1, 0],
  ['duration', 1000, 0.25], ['step', 1000000, 0.000005],
];

const sweepFields = ['start', 'stop', 'step', 'detailStart', 'detailStop', 'detailStep'];

const anchorValue = (anchor) => Array.isArray(anchor) && anchor.length === 2 ? JSON.stringify(anchor) : '';
const readAnchor = (select) => select.value ? JSON.parse(select.value) : null;

function labelled(text, control) {
  const label = document.createElement('label');
  label.append(text, control);
  return label;
}

function selectOptions(prompt, choices, value) {
  const select = document.createElement('select');
  select.add(new Option(prompt, ''));
  for (const [label, key] of choices) select.add(new Option(label, key));
  if (value && !choices.some(([, key]) => key === value)) {
    select.add(new Option('Unavailable: ' + value, value));
  }
  select.value = value || '';
  return select;
}

export function setupSpiceEditor(root, { getDocument, getSourceName, download, onChange }) {
  const byId = (id) => root.querySelector('#' + id);
  const sources = byId('setup-sources');
  const wipers = byId('setup-wipers');
  const bindings = byId('setup-bindings');
  const probes = byId('setup-probes');
  const setupFile = byId('spice-setup-file');
  const modelFiles = byId('spice-models');
  const status = byId('setup-status');
  const detail = byId('sweep-detail');
  const detailRange = byId('sweep-detail-range');
  detail.onchange = () => { detailRange.hidden = detailRange.disabled = detail.disabled || !detail.checked; };
  let setup;
  const libraryStatus = byId('local-model-status');
  const libraryList = byId('local-model-files');
  const backupButton = byId('backup-spice-models');
  const restoreInput = byId('restore-spice-models');
  const backupStatus = byId('model-backup-status');
  const conflictsPanel = byId('local-model-conflicts');
  const checklist = byId('model-checklist');
  const checklistRows = byId('model-checklist-rows');
  const downloadMissing = byId('download-missing-models');
  const attachLocal = byId('attach-local-models');
  const localBatch = byId('local-model-batch');
  const chooseFolder = byId('choose-model-folder');
  const localFolder = byId('local-model-folder');
  const rememberedFolder = byId('remembered-model-folder');
  const rememberFolder = byId('remember-model-folder');
  const useExistingFolder = byId('use-existing-model-folder');
  const rescanFolder = byId('rescan-model-folder');
  const forgetFolder = byId('forget-model-folder');
  const folderStatus = byId('model-folder-status');
  const autoRescan = byId('auto-rescan-model-folder');
  let folderHandle;
  let existingFolder;
  let folderSetupKey;
  let folderLoading = false;
  rememberedFolder.hidden = typeof window.showDirectoryPicker !== 'function';
  chooseFolder.hidden = !('webkitdirectory' in localFolder);
  const batchStatus = byId('local-model-batch-status');
  let modelDropTarget;
  const replaceFile = byId('replace-spice-model');
  let replaceId;
  let sessionFiles = [];
  let mismatches = new Map();
  const overrides = new Map();
  const rowMessages = new Map();
  let savedFiles = [];
  let models = new Map();
  let conflicts = new Map();
  let libraryRequest = 0;
  let pendingLibrary = false;
  const preferences = new Map();
  let setupRequest = 0;
  let modelRequest = 0;
  let pendingImport = false;

  function overview() {
    const drawing = getDocument();
    const symbols = new Map(drawing.symbols.map((symbol) => [symbol.id, symbol]));
    const connected = new Set(drawing.wires.flatMap(({start, end}) => [endpointKey(start), endpointKey(end)]));
    return drawing.components.map((part) => {
      const ref = property(part, 'reference').value;
      const value = property(part, 'value').value;
      const pins = symbols.get(part.kind).terminals.map(({name}, index) => ({
        name, wired: connected.has(endpointKey({component: part.id, terminal: index})),
      }));
      return {ref, value, kind: part.kind, device: mappedDevice(part.kind), pins};
    });
  }

  function anchors(parts) {
    return parts.flatMap(({ref, value, pins}) => pins.filter(({wired}) => wired).map(({name}) => [
      ref + ' · ' + name + (value ? ' (' + value + ')' : ''), anchorValue([ref, name]),
    ]));
  }

  function anchorSelect(choices, value) {
    return selectOptions('Choose a connected terminal', choices, anchorValue(value));
  }

  function numeric(value, max) {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.min = '0';
    if (max) input.max = max;
    if (Number.isFinite(value)) input.value = value;
    return input;
  }

  function read() {
    if (!setup) return;
    setup.return = readAnchor(sources.querySelector('[data-role=return] select'));
    for (const [role, , quantity] of sourceFields) {
      const row = sources.querySelector('[data-role=' + role + ']');
      const number = row.querySelector('input').valueAsNumber;
      setup[role] = { at: readAnchor(row.querySelector('select')), [quantity]: Number.isFinite(number) ? number : null };
    }
    setup.wipers = Object.fromEntries([...wipers.querySelectorAll('input')].map((input) =>
      [input.dataset.ref, Number.isFinite(input.valueAsNumber) ? input.valueAsNumber / 100 : null]));
    readBindings();
    const probeEntries = [...probes.children].map((row) =>
      [row.querySelector('input').value.trim(), readAnchor(row.querySelector('select'))]);
    if (probeEntries.some(([name, anchor]) => !/^[a-z0-9_]+$/i.test(name) || !anchor) ||
        new Set(probeEntries.map(([name]) => name)).size !== probeEntries.length) {
      throw new Error('Give every probe a unique name using letters, digits or underscores and choose its terminal.');
    }
    setup.probes = Object.fromEntries(probeEntries);
    if (setup.transient || !byId('setup-transient').disabled) {
      setup.transient = Object.fromEntries(transientFields.map(([key, scale]) => {
        const value = byId('sine-' + key).valueAsNumber;
        return [key, Number.isFinite(value) ? value / scale : null];
      }));
    }
    if (setup.sweep || !byId('setup-sweep').disabled) {
      setup.sweep = Object.fromEntries(sweepFields.map((key) => {
        const value = byId('sweep-' + key).valueAsNumber;
        return [key, Number.isFinite(value) ? value : null];
      }));
      setup.sweep.detail = detail.checked;
    }
    if (!byId('setup-knobs').disabled) {
      setup.knobSweep = ['knob-first', 'knob-second'].map((id) => byId(id).value);
    }
  }

  function readBindings() {
    // Capture pin edits before a model selection changes the number of rows.
    const rows = [...bindings.querySelectorAll('[data-ref]')];
    setup.bindings = Object.fromEntries(rows.map((row) => [
      row.dataset.ref, {
        model: row.querySelector('[data-model]').value,
        pins: [...row.querySelectorAll('[data-pin]')].map(({value}) =>
          value.startsWith('[') ? JSON.parse(value) : value || null),
      },
    ]));
  }

  function renderBindings(parts, terminals) {
    bindings.replaceChildren();
    for (const part of parts.filter(({device}) => device)) {
      const saved = Object.hasOwn(setup.bindings, part.ref) ? setup.bindings[part.ref] : undefined;
      const row = document.createElement('fieldset');
      row.dataset.ref = part.ref;
      const legend = document.createElement('legend');
      legend.textContent = part.ref + (part.value ? ' · ' + part.value : '');
      const choices = [...models.values()].filter(({type}) => type === part.device.type)
        .map(({key}) => [key, key]);
      const selected = typeof saved?.model === 'string' ? saved.model.toLowerCase() : '';
      const model = selectOptions('Choose an imported model', choices, selected);
      model.dataset.model = '';
      row.append(legend, labelled('Model', model));
      const ports = part.device.pins ?? models.get(selected)?.ports ??
        (Array.isArray(saved?.pins) ? saved.pins.map((_, index) => String(index + 1)) : []);
      const ownPins = part.pins.filter(({wired}) => wired).map(({name}) => ['This component · ' + name, name]);
      ports.forEach((port, index) => {
        const mapped = Array.isArray(saved?.pins) ? saved.pins[index] : undefined;
        const field = selectOptions('Choose a terminal', part.device.pins ? ownPins : [...ownPins, ...terminals],
          typeof mapped === 'string' ? mapped : anchorValue(mapped));
        field.dataset.pin = String(index);
        row.append(labelled('Model pin ' + port, field));
      });
      model.onchange = () => {
        readBindings();
        renderBindings(parts, terminals);
        [...bindings.querySelectorAll('[data-ref]')].find(({dataset}) => dataset.ref === part.ref)
          ?.querySelector('[data-model]').focus();
      };
      const peers = parts.filter((other) => other.ref !== part.ref && other.kind === part.kind);
      if (peers.length && selected && ports.length) {
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Apply to all ' + part.kind.split('.')[0] + ' symbols';
        copy.onclick = () => {
          readBindings();
          for (const peer of peers) {
            Object.assign(setup.bindings[peer.ref], structuredClone(setup.bindings[part.ref]));
          }
          renderBindings(parts, terminals);
          status.textContent = 'Copied the binding to ' + peers.map(({ref}) => ref).join(', ') + '.';
        };
        row.append(copy);
      }
      bindings.append(row);
    }
  }

  function addProbe(terminals, name = '', at) {
    const row = document.createElement('div');
    const input = document.createElement('input');
    input.value = name;
    input.type = 'text';
    const remove = document.createElement('button');
    remove.textContent = 'Remove probe';
    remove.type = 'button';
    remove.onclick = () => row.remove();
    row.append(labelled('Probe name', input), labelled('Terminal', anchorSelect(terminals, at)), remove);
    probes.append(row);
    return input;
  }

  function render() {
    const parts = overview();
    const terminals = anchors(parts);
    const terminalRow = document.createElement('div');
    terminalRow.dataset.role = 'return';
    terminalRow.append(labelled('Ground return', anchorSelect(terminals, setup.return)));
    sources.replaceChildren(terminalRow);
    for (const [role, label, quantity, unit] of sourceFields) {
      const row = document.createElement('div');
      row.dataset.role = role;
      row.append(labelled(label, anchorSelect(terminals, setup[role]?.at)),
        labelled(label + ' · ' + unit, numeric(setup[role]?.[quantity])));
      sources.append(row);
    }

    for (const [key, scale, initial] of transientFields) {
      const value = setup.transient ? setup.transient[key] : initial;
      byId('sine-' + key).value = Number.isFinite(value) ? value * scale : '';
    }
    for (const key of sweepFields) {
      const value = setup.sweep ? setup.sweep[key] : sweepDefaults[key];
      byId('sweep-' + key).value = Number.isFinite(value) ? value : '';
    }
    detail.checked = setup.sweep?.detail ?? sweepDefaults.detail;
    detail.onchange();
    wipers.replaceChildren();
    const pots = parts.filter(({kind}) => kind === 'Potentiometer');
    for (const [index, id] of ['knob-first', 'knob-second'].entries()) {
      const select = byId(id);
      const chosen = setup.knobSweep?.[index] ?? pots[index]?.ref ?? '';
      select.replaceChildren(new Option('Choose a potentiometer', ''));
      for (const {ref} of pots) select.add(new Option(ref, ref));
      select.value = chosen;
    }
    for (const {ref} of pots) {
      const value = setup.wipers[ref];
      const input = numeric(Number.isFinite(value) ? value * 100 : null, '100');
      input.dataset.ref = ref;
      wipers.append(labelled(ref + ' wiper (%)', input));
    }
    wipers.parentElement.hidden = !wipers.children.length;

    renderBindings(parts, terminals);
    probes.replaceChildren();
    for (const [name, at] of Object.entries(setup.probes)) addProbe(terminals, name, at);
    byId('setup-add-probe').onclick = () => addProbe(terminals).focus();
  }

  function open(value, setupKey) {
    if (value?.version !== 1) throw new Error('Expected a version 1 simulation setup.');
    if (value.modelPins !== undefined && (!value.modelPins || Array.isArray(value.modelPins) ||
        typeof value.modelPins !== 'object' || Object.entries(value.modelPins).some(([key, id]) =>
          !/^[a-z0-9_]+$/.test(key) || typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)))) {
      throw new Error('Invalid model fingerprints in the simulation setup.');
    }
    overrides.clear();
    rowMessages.clear();
    batchStatus.hidden = true;
    setup = {...value, wipers: value.wipers ?? {}, bindings: value.bindings ?? {}, probes: value.probes ?? {}};
    folderSetupKey = setupKey;
    folderHandle = existingFolder = undefined;
    autoRescan.checked = false;
    showFolderStatus('');
    const folderReady = rememberedFolder.hidden ? null : loadModelFolder(setup, setupKey);
    render();
    resolveLibrary();
    const libraryReady = refreshLibrary();
    if (setupKey && folderReady) void rescanHostedSetup(setup, folderReady, libraryReady);
  }

  root.addEventListener('input', () => onChange());
  root.addEventListener('change', () => onChange());

  function editorAction(action) {
    return async () => {
      try { await action(); }
      catch (error) { status.textContent = error.message; }
    };
  }

  setupFile.onchange = editorAction(async () => {
    const file = setupFile.files[0];
    setupFile.value = '';
    if (!file) return;
    const ticket = ++setupRequest;
    const candidate = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (ticket !== setupRequest) return;
    open(candidate);
    const missing = [...new Set(Object.values(setup.bindings)
      .map((binding) => String(binding?.model || '').toLowerCase())
      .filter((model) => model && !models.has(model)))];
    status.textContent = 'Opened ' + file.name + '.' +
      (missing.length ? ' Reattach model files for ' + missing.join(', ') + '.' : '');
  });

  function downloadSourceUrl(value) {
    if (typeof value !== 'string' || !/^https:\/\//i.test(value) || !URL.canParse(value)) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  }

  function pinnedDownload(key, fingerprint) {
    const source = setup.modelSources?.[key];
    return source?.fingerprint === fingerprint && typeof source.filename === 'string' &&
      source.filename.trim() && downloadSourceUrl(source.url) ? source : null;
  }

  function missingDownloads() {
    return Object.entries(setup.modelPins ?? {}).flatMap(([key, fingerprint]) => {
      const source = pinnedDownload(key, fingerprint);
      return source && !models.has(key) ? [{key, fingerprint, source}] : [];
    });
  }

  downloadMissing.onclick = () => {
    if (setup && !pendingLibrary) void attachPinnedModels(missingDownloads());
  };

  function modelDownloadSource(key, fingerprint, canAttach) {
    const container = document.createElement('div');
    const download = document.createElement('div');
    const editor = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Download source';
    const url = document.createElement('input');
    url.inputMode = 'url';
    const filename = document.createElement('input');
    const archive = document.createElement('input');
    archive.type = 'checkbox';
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.textContent = 'Apply source';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove source';
    const feedback = document.createElement('div');
    feedback.role = 'status';

    function renderSource() {
      const source = setup.modelSources?.[key];
      url.value = typeof source?.url === 'string' ? source.url : '';
      filename.value = typeof source?.filename === 'string' ? source.filename : '';
      archive.checked = source?.archive === true;
      remove.disabled = !source;
      download.replaceChildren();
      if (!source) return;
      if (source.fingerprint !== fingerprint) {
        download.textContent = 'Download link inactive because the fingerprint changed. Review and apply the source for this pin.';
        return;
      }
      if (!pinnedDownload(key, fingerprint)) return;
      const link = document.createElement('a');
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = archive.checked ? 'Download ZIP' : 'Download ' + filename.value;
      download.append(link);
      if (archive.checked) download.append(' and attach it here to extract ' + filename.value + '.');
      if (canAttach) {
        const attach = document.createElement('button');
        attach.type = 'button';
        attach.textContent = 'Download and attach';
        attach.disabled = pendingImport || pendingLibrary;
        attach.onclick = () => void attachPinnedModels([{key, fingerprint, source}]);
        download.append(' ', attach);
      }
    }

    apply.onclick = () => {
      const href = downloadSourceUrl(url.value.trim());
      const name = filename.value.trim();
      if (!href || !name) {
        feedback.textContent = href ? 'Enter the expected filename.' : 'Enter an HTTPS download URL without credentials.';
        (href ? filename : url).focus();
        return;
      }
      const source = {fingerprint, filename: name, url: href.href};
      if (archive.checked) source.archive = true;
      setup.modelSources = {...setup.modelSources, [key]: source};
      renderSource();
      feedback.textContent = 'Source updated. Use Save setup to keep this change.';
    };
    remove.onclick = () => {
      const sources = {...setup.modelSources};
      delete sources[key];
      setup.modelSources = sources;
      renderSource();
      feedback.textContent = 'Source removed. Use Save setup to keep this change.';
      summary.focus();
    };

    editor.append(summary, labelled('HTTPS download URL', url), labelled('Expected filename', filename),
      labelled('ZIP archive', archive), apply, remove, feedback);
    container.append(download, editor);
    renderSource();
    return container;
  }

  function renderModelChecklist() {
    const pins = Object.entries(setup.modelPins ?? {});
    checklist.hidden = pins.length === 0;
    downloadMissing.disabled = pendingImport || pendingLibrary || !missingDownloads().length;
    attachLocal.disabled = chooseFolder.disabled = pendingImport || pendingLibrary;
    updateFolderControls();
    setModelDropTarget(null);
    checklistRows.replaceChildren();
    for (const [key, fingerprint] of pins) {
      const file = models.get(key)?.file;
      const alternatives = mismatches.get(key) ?? [];
      const state = file ? (file.id === fingerprint ? 'Verified match' : 'Session override')
        : alternatives.length ? 'Fingerprint mismatch' : 'Missing';
      const row = document.createElement('li');
      row.dataset.modelPin = key;
      const heading = document.createElement('strong');
      heading.textContent = key.toUpperCase() + ' · ' + state;
      row.append(heading);
      const filenames = file ? [file.filename] : alternatives.map(({file}) => file.filename);
      if (filenames.length) row.append(' · ' + [...new Set(filenames)].join(', '));
      if (state === 'Fingerprint mismatch' || state === 'Session override') {
        const expected = document.createElement('div');
        expected.textContent = 'Expected SHA-256 ' + fingerprint;
        row.append(expected);
      }
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.hidden = true;
      const action = document.createElement('button');
      action.type = 'button';
      action.textContent = file || alternatives.length ? 'Replace' : 'Attach';
      action.setAttribute('aria-label', action.textContent + ' ' + key.toUpperCase() + ' model');
      action.disabled = pendingImport;
      action.onclick = () => picker.click();
      picker.onchange = () => {
        const selected = picker.files[0];
        picker.value = '';
        if (selected) void attachPinnedModels([{key, fingerprint, file: selected}]);
      };
      const message = rowMessages.get(key) ?? (!file && !pinnedDownload(key, fingerprint)
        ? 'Manual attachment required. No download link for this pin.' : '');
      row.append(action, picker);
      if (message) {
        const feedback = document.createElement('div');
        feedback.textContent = message;
        row.append(feedback);
      }
      row.append(modelDownloadSource(key, fingerprint, !file));
      checklistRows.append(row);
    }
  }

  function modelTypes(parts) {
    return new Map(parts.flatMap(({ref, device}) => {
      const model = setup.bindings[ref]?.model;
      return device && model ? [[model.toLowerCase(), device.type]] : [];
    }));
  }

  function attachSelectedModels(files) {
    if (!files.length || attachLocal.disabled) return;
    const candidates = files.map((file) => ({file, path: file.webkitRelativePath || file.name}));
    void withPinnedImport((remember, isCurrent) => attachLocalBatch(candidates, remember, isCurrent));
  }

  attachLocal.onclick = () => localBatch.click();
  localBatch.onchange = () => {
    const files = [...localBatch.files];
    localBatch.value = '';
    attachSelectedModels(files);
  };
  chooseFolder.onclick = () => localFolder.click();
  localFolder.onchange = () => {
    const files = [...localFolder.files];
    localFolder.value = '';
    attachSelectedModels(files);
  };

  function updateFolderControls() {
    rememberFolder.disabled = rescanFolder.disabled = forgetFolder.disabled =
      pendingImport || pendingLibrary || folderLoading;
    autoRescan.disabled = rememberFolder.disabled || !folderHandle;
    useExistingFolder.disabled = rememberFolder.disabled;
    useExistingFolder.hidden = !existingFolder || !!folderHandle;
    rescanFolder.hidden = forgetFolder.hidden = !folderHandle;
    rememberFolder.textContent = folderHandle ? 'Change remembered folder' : 'Remember model folder';
  }

  function showFolderStatus(message) {
    folderStatus.textContent = message;
    folderStatus.hidden = !message;
  }

  async function loadModelFolder(targetSetup, setupKey) {
    folderLoading = true;
    updateFolderControls();
    try {
      const [handle, enabled, legacy] = await Promise.all([
        readModelFolder(setupKey), readAutoRescan(setupKey), setupKey ? readModelFolder() : undefined,
      ]);
      if (setup !== targetSetup) return;
      existingFolder = legacy;
      folderHandle = handle;
      autoRescan.checked = enabled === true;
      if (folderHandle) showFolderStatus('Remembered folder: ' + folderHandle.name);
      else if (existingFolder) showFolderStatus('Available existing folder: ' + existingFolder.name);
    } catch {
      if (setup === targetSetup) showFolderStatus('Could not load a remembered folder. Use Choose model folder.');
    } finally {
      if (setup === targetSetup) {
        folderLoading = false;
        updateFolderControls();
      }
    }
  }

  autoRescan.onchange = async () => {
    const targetSetup = setup;
    const enabled = autoRescan.checked;
    folderLoading = true;
    updateFolderControls();
    try {
      await writeAutoRescan(enabled, folderSetupKey);
    } catch {
      if (setup === targetSetup) {
        autoRescan.checked = !enabled;
        showFolderStatus('Could not save automatic folder checking.');
      }
    } finally {
      if (setup === targetSetup) {
        folderLoading = false;
        updateFolderControls();
      }
    }
  };

  async function rescanHostedSetup(targetSetup, folderReady, libraryReady) {
    await Promise.all([folderReady, libraryReady]);
    if (setup !== targetSetup || !folderHandle || !autoRescan.checked || pendingLibrary || folderLoading) return;
    const keys = new Set(Object.values(setup.bindings).map(({model}) => model.toLowerCase())
      .filter((key) => Object.hasOwn(setup.modelPins ?? {}, key) && !models.has(key)));
    if (!keys.size) return;
    await withPinnedImport(async (remember, isCurrent) => {
      const handle = folderHandle;
      let permission;
      try {
        permission = await handle.queryPermission({mode: 'read'});
      } catch {
        // The picker remains available if the browser cannot inspect saved access.
      }
      if (!isCurrent()) return;
      if (permission !== 'granted') {
        showFolderStatus('Automatic folder check needs access. Use Rescan model folder or Choose model folder.');
        return;
      }
      showFolderStatus('Remembered folder: ' + handle.name);
      await scanModelFolder(handle, remember, isCurrent, keys);
    });
  }

  rememberFolder.onclick = () => void withPinnedImport(async (remember, isCurrent) => {
    let handle;
    try {
      handle = await window.showDirectoryPicker({mode: 'read', id: 'schematicweb-models'});
    } catch (error) {
      if (isCurrent() && error.name !== 'AbortError') showFolderStatus('Could not open the folder. Use Choose model folder.');
      return;
    }
    if (!isCurrent()) return;
    await saveSelectedFolder(handle, isCurrent);
    if (isCurrent()) await scanModelFolder(handle, remember, isCurrent);
  });

  useExistingFolder.onclick = () => void withPinnedImport(async (_remember, isCurrent) => {
    if (existingFolder) await saveSelectedFolder(existingFolder, isCurrent);
  });

  async function saveSelectedFolder(handle, isCurrent) {
    try {
      await writeModelFolder(handle, folderSetupKey);
      if (!isCurrent()) return;
      folderHandle = handle;
      showFolderStatus('Remembered folder: ' + handle.name);
    } catch {
      if (isCurrent()) showFolderStatus('Could not remember the selected folder. Use Choose model folder.');
    }
  }

  rescanFolder.onclick = () => void withPinnedImport(async (remember, isCurrent) => {
    const handle = folderHandle;
    let permission;
    try {
      permission = await handle.requestPermission({mode: 'read'});
    } catch {
      // Keep the existing verified models and allow another attempt or the picker.
    }
    if (!isCurrent()) return;
    if (permission !== 'granted') {
      showFolderStatus('Folder access is unavailable. Use Choose model folder or try Rescan model folder again.');
      return;
    }
    showFolderStatus('Remembered folder: ' + handle.name);
    await scanModelFolder(handle, remember, isCurrent);
  });

  forgetFolder.onclick = async () => {
    const targetSetup = setup;
    folderLoading = true;
    updateFolderControls();
    try {
      await writeModelFolder(null, folderSetupKey);
      if (setup !== targetSetup) return;
      folderHandle = undefined;
      showFolderStatus(existingFolder ? 'Available existing folder: ' + existingFolder.name : '');
    } catch {
      if (setup === targetSetup) showFolderStatus('Could not forget the model folder. Try again.');
    } finally {
      if (setup === targetSetup) {
        folderLoading = false;
        updateFolderControls();
      }
    }
  };

  async function scanModelFolder(handle, remember, isCurrent, keys) {
    const files = [];
    const skipped = [];
    batchStatus.hidden = false;
    batchStatus.textContent = 'Reading remembered folder…';

    async function visit(item, path) {
      if (!isCurrent()) return;
      try {
        if (item.kind === 'file') {
          files.push({file: await item.getFile(), path});
        } else {
          for await (const child of item.values()) {
            if (!isCurrent()) break;
            await visit(child, path + '/' + child.name);
          }
        }
      } catch {
        skipped.push(path + ': could not read this item.');
      }
    }

    await visit(handle, handle.name);
    if (!isCurrent()) return;
    if (!files.length && skipped.length) {
      showFolderStatus('Could not read files from the remembered folder. Use Choose model folder.');
    } else if (!files.length) {
      skipped.push('No files found in the remembered folder.');
    }
    await attachLocalBatch(files, remember, isCurrent, skipped, keys);
  }

  function setModelDropTarget(target) {
    if (modelDropTarget === target) return;
    modelDropTarget?.classList.remove('is-file-drag-over');
    modelDropTarget = target;
    modelDropTarget?.classList.add('is-file-drag-over');
  }

  checklist.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = attachLocal.disabled ? 'none' : 'copy';
    const row = event.target.closest('[data-model-pin]');
    setModelDropTarget(attachLocal.disabled ? null : row ?? checklist);
  });
  checklist.addEventListener('dragleave', (event) => {
    if (!modelDropTarget?.contains(event.relatedTarget)) setModelDropTarget(null);
  });
  checklist.addEventListener('drop', (event) => {
    setModelDropTarget(null);
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (attachLocal.disabled) return;
    const files = [...event.dataTransfer.files];
    // Resolve entries while the drop's data store is readable.
    const entries = [...event.dataTransfer.items].filter((item) => item.kind === 'file')
      .map((item) => ({entry: item.webkitGetAsEntry?.(), file: item.getAsFile()}));
    const hasFolder = entries.some(({entry}) => entry?.isDirectory);
    const row = event.target.closest('[data-model-pin]');
    if (!row) {
      if (hasFolder) void withPinnedImport((remember, isCurrent) => attachDroppedFolders(entries, remember, isCurrent));
      else if (files.length) attachSelectedModels(files);
      else {
        batchStatus.hidden = false;
        batchStatus.textContent = 'Could not read the drop. Use Attach local files and ZIPs to select individual files.';
      }
    } else if (hasFolder) {
      rowMessages.set(row.dataset.modelPin, 'Drop folders above the model rows to attach them as a batch.');
      renderModelChecklist();
    } else if (files.length === 1) {
      const key = row.dataset.modelPin;
      void attachPinnedModels([{key, fingerprint: setup.modelPins[key], file: files[0]}]);
    } else if (files.length > 1) {
      rowMessages.set(row.dataset.modelPin, 'Drop one file on this row. Drop a batch above the model rows.');
      renderModelChecklist();
    }
  });

  async function withPinnedImport(action) {
    if (!setup || pendingImport) return;
    const targetSetup = setup;
    const ticket = ++modelRequest;
    const remember = byId('remember-spice-models').checked;
    const isCurrent = () => ticket === modelRequest && setup === targetSetup;
    pendingImport = modelFiles.disabled = true;
    renderModelChecklist();
    onChange();
    try {
      await action(remember, isCurrent);
    } finally {
      if (ticket === modelRequest) {
        pendingImport = modelFiles.disabled = false;
        resolveLibrary();
      }
    }
  }

  async function attachPinnedModels(requests) {
    if (!requests.length) return;
    await withPinnedImport(async (remember, isCurrent) => {
      for (const request of requests) {
        if (!isCurrent()) break;
        await attachPinnedModel(request, remember, isCurrent);
        if (isCurrent()) resolveLibrary();
      }
    });
  }

  async function attachDroppedFolders(entries, remember, isCurrent) {
    const files = [];
    const skipped = [];
    batchStatus.hidden = false;
    batchStatus.textContent = 'Reading dropped folders…';

    async function visit(entry, path) {
      if (!isCurrent()) return;
      try {
        if (entry.isFile) {
          const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
          files.push({file, path});
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          // A directory reader can return several batches before it is exhausted.
          while (isCurrent()) {
            const children = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            if (!children.length) break;
            for (const child of children) await visit(child, path + '/' + child.name);
          }
        }
      } catch {
        skipped.push(path + ': could not read this item. Use Attach local files and ZIPs to select files directly.');
      }
    }

    for (const {entry, file} of entries) {
      if (!isCurrent()) return;
      if (entry) await visit(entry, entry.name);
      else if (file) files.push({file, path: file.name});
      else skipped.push('Could not read a dropped item. Use Attach local files and ZIPs to select files directly.');
    }
    if (!isCurrent()) return;
    if (!files.length && !skipped.length) skipped.push('No files found in the dropped folders.');
    await attachLocalBatch(files, remember, isCurrent, skipped);
  }

  async function attachLocalBatch(files, remember, isCurrent, skipped = [], keys) {
    const pins = Object.entries(setup.modelPins ?? {}).filter(([key]) => !keys || keys.has(key));
    const archives = new Set(pins.map(([key, pin]) => pinnedDownload(key, pin))
      .filter((source) => source?.archive === true).map(({filename}) => filename));
    const matched = new Set();
    const issues = new Map();
    batchStatus.hidden = false;
    batchStatus.textContent = 'Checking local model files…';

    async function inspect(file, label, expectedName) {
      const entry = await modelFileRecord(file.name, await file.text());
      if (!isCurrent()) return false;
      let found = false;
      for (const [key, fingerprint] of pins) {
        if (!entry.declarations.some((model) => model.key === key)) continue;
        const archive = pinnedDownload(key, fingerprint);
        if (expectedName && (archive?.archive !== true || archive.filename !== expectedName)) continue;
        found = true;
        if (entry.id !== fingerprint) {
          issues.set(key, 'Fingerprint mismatch for ' + label + '.');
          continue;
        }
        if (matched.has(key)) continue;
        await attachPinnedModel({key, fingerprint, entry}, remember, isCurrent);
        if (!isCurrent()) return found;
        resolveLibrary();
        if (models.get(key)?.file.id === fingerprint) matched.add(key);
      }
      return found;
    }

    for (const {file, path} of files) {
      if (!isCurrent()) return;
      try {
        if (isModelZip(file)) {
          let found = false;
          let reported = false;
          for (const filename of archives) {
            if (!isCurrent()) return;
            try {
              const model = await modelFileFromZip(file, filename);
              found = await inspect(model, path + ' (' + filename + ')', filename) || found;
            } catch (error) {
              if (error instanceof MissingZipModelError) continue;
              skipped.push(path + ' (' + filename + '): ' + error.message);
              reported = true;
              if (error instanceof AmbiguousZipModelError) {
                for (const [key, fingerprint] of pins) {
                  const source = pinnedDownload(key, fingerprint);
                  if (source?.archive === true && source.filename === filename) {
                    issues.set(key, path + ': ' + error.message);
                  }
                }
              }
            }
          }
          if (!keys && !found && !reported) skipped.push(path + ': no matching pinned model was found in the ZIP.');
        } else if (!await inspect(file, path) && !keys) {
          skipped.push(path + ': no matching pinned model.');
        }
      } catch (error) {
        skipped.push(path + ': ' + error.message);
      }
    }
    if (!isCurrent()) return;
    for (const [key, message] of issues) {
      const verified = models.get(key)?.file.id === setup.modelPins[key];
      rowMessages.set(key, message + (verified ? ' Using the verified file.' : ' Select the exact file from this row.'));
    }
    const unresolved = pins.filter(([key]) => !models.has(key)).map(([key]) => key.toUpperCase());
    batchStatus.textContent = [
      'Verified ' + matched.size + ' pinned models in this batch.',
      unresolved.length ? 'Unresolved after this batch: ' + unresolved.join(', ') + '.' : 'All pinned models resolved.',
      ...skipped,
    ].join(' ');
  }

  async function attachPinnedModel({key, fingerprint, file, source, entry}, remember, isCurrent) {
    if (setup.modelPins?.[key] !== fingerprint || (source && models.has(key))) return;
    const localZip = file && isModelZip(file);
    rowMessages.set(key, source ? 'Downloading ' + source.filename + '…' : 'Checking ' + (entry?.filename ?? file.name) + '…');
    renderModelChecklist();
    onChange();
    try {
      if (source) file = await downloadModelFile(source.url, source.filename, source.archive === true);
      if (localZip) {
        const archive = pinnedDownload(key, fingerprint);
        if (archive?.archive !== true) throw new Error('No ZIP download source is configured for this pin. Select the extracted model file.');
        file = await modelFileFromZip(file, archive.filename);
      }
      if (!isCurrent()) return;
      entry ??= await modelFileRecord(file.name, await file.text());
      if (!isCurrent()) return;
      if ((source || localZip) && entry.id !== fingerprint) throw new Error('Fingerprint mismatch for ' + entry.filename + '.');
      readBindings();
      const type = modelTypes(overview()).get(key);
      if (!entry.declarations.some((model) => model.key === key && (!type || model.type === type))) {
        throw new Error(entry.filename + ' does not declare a compatible ' + key.toUpperCase() + ' model.');
      }
      if (entry.id !== fingerprint && models.get(key)?.file.id === fingerprint) {
        throw new Error('Fingerprint mismatch for ' + entry.filename + '. Still using the verified file.');
      }
      overrides.delete(key);
      if (entry.id === fingerprint && remember) {
        try {
          await writeModelFiles([entry]);
          if (!isCurrent()) return;
          sessionFiles = sessionFiles.filter(({modelKey}) => modelKey !== key);
          rowMessages.set(key, 'Saved ' + entry.filename + ' in this browser.');
          await refreshLibrary();
          return;
        } catch {
          if (!isCurrent()) return;
          rowMessages.set(key, 'Could not save ' + entry.filename + '. Using it for this session.');
        }
      } else {
        rowMessages.delete(key);
      }
      sessionFiles = [...sessionFiles.filter(({modelKey}) => modelKey !== key), {...entry, modelKey: key}];
    } catch (error) {
      if (isCurrent()) {
        const fallback = source?.archive === true ? ' Download the ZIP and attach it from this row.'
          : source ? ' Select the exact file from this row.' : '';
        rowMessages.set(key, error.message + fallback);
      }
    }
  }

  function resolveLibrary() {
    if (!setup) return;
    readBindings();
    const parts = overview();
    const resolved = resolveModelFiles(savedFiles, sessionFiles, preferences, modelTypes(parts),
      setup.modelPins, overrides);
    mismatches = resolved.mismatches;
    models = resolved.resolved;
    conflicts = resolved.conflicts;
    renderModelChecklist();
    renderBindings(parts, anchors(parts));
    conflictsPanel.replaceChildren();
    for (const [key, candidates] of conflicts) {
      const select = selectOptions('Choose a saved file', candidates.map(({file}) =>
        [file.filename + ' · ' + file.id.slice(0, 8), file.id]));
      select.onchange = () => {
        if (!select.value) return;
        preferences.set(key, select.value);
        resolveLibrary();
      };
      conflictsPanel.append(labelled('Multiple saved versions of ' + key, select));
    }
    for (const [key, candidates] of mismatches) {
      const select = selectOptions('Use an alternative for this session', candidates.map(({file}) =>
        [file.filename + ' · ' + file.id.slice(0, 8), file.id]));
      select.onchange = () => {
        if (!select.value) return;
        overrides.set(key, select.value);
        resolveLibrary();
      };
      conflictsPanel.append(labelled('Fingerprint mismatch for ' + key + ' · expected ' + setup.modelPins[key].slice(0, 8), select));
    }
    onChange();
  }

  async function refreshLibrary() {
    const ticket = ++libraryRequest;
    pendingLibrary = true;
    if (setup) renderModelChecklist();
    try {
      const files = await listModelFiles();
      if (ticket !== libraryRequest) return;
      savedFiles = files;
      libraryStatus.textContent = files.length ? files.length + ' model files saved in this browser.' : 'No saved model files.';
      renderLibrary();
    } catch {
      if (ticket === libraryRequest) libraryStatus.textContent = 'Local model storage unavailable. Attach files for this session.';
    } finally {
      if (ticket === libraryRequest) {
        pendingLibrary = false;
        resolveLibrary();
      }
    }
  }

  function renderLibrary() {
    libraryList.replaceChildren();
    for (const file of savedFiles) {
      const row = document.createElement('li');
      row.append(file.filename + ' · ' + file.declarations.map(({key}) => key).join(', '));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + file.filename);
      remove.onclick = editorAction(async () => {
        await writeModelFiles([], file.id);
        await refreshLibrary();
      });
      const replace = document.createElement('button');
      replace.type = 'button';
      replace.textContent = 'Replace';
      replace.setAttribute('aria-label', 'Replace ' + file.filename);
      replace.onclick = () => {
        replaceId = file.id;
        replaceFile.click();
      };
      row.append(remove, replace);
      libraryList.append(row);
    }
  }

  backupButton.onclick = async () => {
    try {
      const files = await listModelFiles();
      download(modelLibraryBackup(files), 'application/json', 'schematicweb.spice-model-library.json');
      backupStatus.textContent = 'Backed up ' + files.length + ' saved model files.';
    } catch {
      backupStatus.textContent = 'Could not back up the local model library.';
    }
  };

  restoreInput.onchange = async () => {
    const file = restoreInput.files[0];
    restoreInput.value = '';
    if (!file) return;
    restoreInput.disabled = backupButton.disabled = true;
    backupStatus.textContent = 'Validating model library backup…';
    try {
      const {added, existing} = await restoreModelLibraryBackup(await file.text());
      await refreshLibrary();
      backupStatus.textContent = 'Restored ' + added + ' model files. Already saved: ' + existing + '.';
    } catch (error) {
      backupStatus.textContent = 'Could not restore the backup. ' + error.message;
    } finally {
      restoreInput.disabled = backupButton.disabled = false;
    }
  };

  replaceFile.onchange = editorAction(async () => {
    const file = replaceFile.files[0], target = replaceId;
    replaceFile.value = '';
    if (!file || !target) return;
    const entry = await modelFileRecord(file.name, await file.text());
    await writeModelFiles([entry], target);
    await refreshLibrary();
  });

  modelFiles.onchange = editorAction(async () => {
    const files = [...modelFiles.files];
    if (!files.length || pendingImport) return;
    const ticket = ++modelRequest;
    const remember = byId('remember-spice-models').checked;
    pendingImport = true;
    renderModelChecklist();
    onChange();
    try {
      const texts = await Promise.all(files.map((file) => file.text()));
      if (ticket !== modelRequest) return;
      const imported = readModels(texts);
      const entries = await Promise.all(files.map((file, i) => modelFileRecord(file.name, texts[i])));
      if (remember) {
        try {
          if (ticket !== modelRequest) return;
          await writeModelFiles(entries);
          if (ticket !== modelRequest) return;
          sessionFiles = [];
          for (const entry of entries) {
            for (const {key} of entry.declarations) preferences.set(key, entry.id);
          }
          status.textContent = 'Imported and remembered ' + [...imported.keys()].join(', ') + '.';
          await refreshLibrary();
          return;
        } catch {
          if (ticket !== modelRequest) return;
          libraryStatus.textContent = 'Could not save model files. The attachments are available for this session.';
        }
      }
      sessionFiles = entries;
      resolveLibrary();
      status.textContent = 'Imported ' + [...imported.keys()].join(', ') + '.';
    } finally {
      if (ticket === modelRequest) {
        pendingImport = false;
        modelFiles.value = '';
        renderModelChecklist();
        onChange();
      }
    }
  });

  byId('setup-new').onclick = editorAction(() => {
    ++setupRequest;
    open({version: 1});
    status.textContent = 'New simulation setup.';
  });
  byId('pin-spice-models').onclick = editorAction(() => {
    if (pendingImport || pendingLibrary) throw new Error('Wait for local models to finish loading.');
    read();
    const keys = [...new Set(Object.values(setup.bindings).map(({model}) => model.toLowerCase()).filter(Boolean))];
    if (!keys.length || keys.some((key) => !models.has(key))) {
      throw new Error('Resolve every assigned model before updating fingerprints.');
    }
    setup.modelPins = Object.fromEntries(keys.map((key) => [key, models.get(key).file.id]));
    overrides.clear();
    rowMessages.clear();
    resolveLibrary();
    status.textContent = 'Updated model fingerprints. Save setup to keep them.';
  });
  byId('setup-save').onclick = editorAction(() => {
    read();
    const name = getSourceName().replace(/(?:\.schematic)?$/i, '.spice.json');
    download(JSON.stringify(setup, null, 2) + '\n', 'application/json', name);
    status.textContent = 'Save requested for ' + name + '.';
  });

  return {
    loadHosted(value, setupKey) { open(value, setupKey); },
    modelReadiness() {
      readBindings();
      const unresolved = [...new Set(Object.values(setup.bindings).map(({model}) => model)
        .filter((model) => model && !models.has(model.toLowerCase())))];
      return {
        missing: unresolved.filter((model) => !conflicts.has(model.toLowerCase()) && !mismatches.has(model.toLowerCase())),
        mismatch: unresolved.filter((model) => mismatches.has(model.toLowerCase())),
        overridden: Object.entries(setup.modelPins ?? {}).filter(([key, pin]) =>
          models.has(key) && models.get(key).file.id !== pin).map(([key]) => key),
        ambiguous: unresolved.filter((model) => conflicts.has(model.toLowerCase())),
      };
    },
    prepare(analysis) {
      if (!setup) open({version: 1});
      const knobs = analysis === 'setup-knobs';
      const sweep = analysis === 'setup-sweep' || knobs;
      byId('setup-knobs').hidden = byId('setup-knobs').disabled = !knobs;
      byId('sweep-detail-toggle').hidden = detail.disabled = knobs;
      detail.onchange();
      byId('setup-transient').hidden = byId('setup-transient').disabled = !sweep && analysis !== 'setup-tran';
      byId('sine-peak-row').hidden = byId('sine-peak').disabled = sweep;
      byId('setup-sweep').hidden = byId('setup-sweep').disabled = !sweep;
    },
    reset() {
      ++setupRequest;
      ++modelRequest;
      pendingImport = modelFiles.disabled = false;
      rowMessages.clear();
      modelFiles.value = '';
      setup = undefined;
      models = new Map();
      conflicts = new Map();
      sessionFiles = [];
      mismatches = new Map();
      overrides.clear();
      preferences.clear();
      ++libraryRequest;
      pendingLibrary = false;
      status.textContent = '';
    },
    current({preflight = false} = {}) {
      if (pendingImport || pendingLibrary) throw new Error('Loading local models…');
      read();
      if (!preflight) {
        const {mismatch} = this.modelReadiness();
        if (mismatch.length) throw new Error('Fingerprint mismatch for ' + mismatch.join(', ') + '.');
      }
      return {setup, modelTexts: [...models.values()].map(({lines}) => lines.join('\n'))};
    },
  };
}
