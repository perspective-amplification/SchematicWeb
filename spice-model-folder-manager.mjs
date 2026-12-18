// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { listModelFiles, listModelFolders, modelFileRecord, writeAutoRescan, writeModelFiles, writeModelFolder } from './spice-model-library.mjs';
import { downloadModelFile, isModelZip, modelFileFromZip } from './spice-model-download.mjs';
import { droppedModelEntries, inspectPinnedModels, pinnedSource, readDroppedModelDirectories, readModelDirectory, validateModelPins } from './spice-pinned-model-scan.mjs';

async function folderReadAccess(folder, restore = false) {
  try {
    const permission = restore ? await folder.requestPermission({mode: 'read'})
      : await folder.queryPermission({mode: 'read'});
    if (permission === 'granted') return 'Granted';
    if (permission === 'prompt') return 'Permission needed';
  } catch (error) {
    if (restore && error.name === 'AbortError') return 'Permission needed';
  }
  return 'Unavailable';
}

async function fetchPinnedSetup(setupUrl) {
  const response = await fetch(setupUrl, {credentials: 'omit', redirect: 'error', cache: 'no-store'});
  if (!response.ok) throw new Error('The setup file returned HTTP ' + response.status + '.');
  const setup = JSON.parse((await response.text()).replace(/^\uFEFF/, ''));
  const pins = validateModelPins(setup);
  return {setup, pins};
}

const savedModelFiles = async () => new Map((await listModelFiles()).map((file) => [file.id, file]));

function savedPinnedModel(saved, key, pin) {
  const file = saved?.get(pin);
  return file?.declarations.some((model) => model.key === key) ? file : undefined;
}

async function matchSetupModels(setupUrl, readCandidates, reportUnused = false, handled) {
  const {setup, pins} = await fetchPinnedSetup(setupUrl);
  if (!pins.length) return [{message: 'This setup has no pinned models.'}];

  const saved = await savedModelFiles();
  const available = new Map(pins.filter(([key, pin]) => savedPinnedModel(saved, key, pin))
    .map(([key, pin]) => [key, saved.get(pin).filename]));
  const pending = pins.filter(([key]) => !available.has(key)).map(([key, pin]) => [key, pin, pinnedSource(setup, key, pin)]);
  const exact = new Map();
  let issues = new Map();
  let skipped = [];
  if (pending.length || reportUnused || handled) {
    const directory = await readCandidates();
    skipped = directory.skipped;
    ({issues} = await inspectPinnedModels(directory.files, reportUnused || handled
      ? pins.map(([key, pin]) => [key, pin, pinnedSource(setup, key, pin)]) : pending, {
      skipped, reportUnused, handled,
      onMatch(key, _pin, entry, path) {
        if (!available.has(key)) exact.set(key, {entry, path});
        return true;
      },
    }));
    if (exact.size) await writeModelFiles([...new Map([...exact.values()].map(({entry}) => [entry.id, entry])).values()]);
  }

  return [...pins.map(([key, pin]) => {
    if (available.has(key)) return {key, message: 'Already available · ' + available.get(key)};
    if (exact.has(key)) return {key, message: 'Exact match saved · ' + exact.get(key).path};
    return {key, pin, source: pinnedSource(setup, key, pin), message: issues.get(key) ?? (handled ? 'Missing from selected files.' : 'Missing from remembered folder.')};
  }), ...skipped.map((message) => ({message}))];
}

export function setupModelFolderManager(button, dialog, linkedSetupAsset) {
  button.hidden = typeof window.showDirectoryPicker !== 'function';
  const list = dialog.querySelector('ul');
  const rescanAll = dialog.querySelector('#rescan-all-model-folders');
  const downloadAll = dialog.querySelector('#download-all-model-folders');
  const attachAll = dialog.querySelector('#attach-all-model-folders');
  const allFiles = dialog.querySelector('#attach-all-model-files');
  const chooseAllFolders = dialog.querySelector('#choose-all-model-folders');
  const allFolder = dialog.querySelector('#all-model-folder');
  const selectedControls = dialog.querySelector('#selected-model-folders');
  const chooseSelectedFolder = dialog.querySelector('#choose-selected-model-folder');
  const rememberSelectedFolder = dialog.querySelector('#remember-selected-model-folder');
  const selectionCount = dialog.querySelector('#selected-model-folder-count');
  const selectedFolder = dialog.querySelector('#selected-model-folder');
  selectedControls.hidden = !('webkitdirectory' in selectedFolder);
  let pickerRows = [];
  chooseAllFolders.hidden = !('webkitdirectory' in allFolder);
  const dropAll = dialog.querySelector('#drop-all-model-files');
  const rowActions = [];
  const status = dialog.querySelector('[role=status]');
  let busy = false;

  function scanResultLine({key, pin, source, message}, setupUrl, updateBulk) {
    const line = document.createElement('li');
    const feedback = document.createElement('span');
    const show = (text) => { feedback.textContent = key ? key.toUpperCase() + ' · ' + text : text; };
    show(message);
    line.append(feedback);
    if (!pin) return {line};

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Attach file or ZIP';
    button.setAttribute('aria-label', 'Attach file or ZIP for ' + key.toUpperCase());
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    const download = document.createElement('button');
    download.type = 'button';
    download.textContent = 'Download and attach';
    download.setAttribute('aria-label', 'Download and attach ' + key.toUpperCase());
    const link = document.createElement('a');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';

    function showSource(next) {
      download.hidden = link.hidden = !next;
      if (next) {
        link.href = next.url;
        link.textContent = next.archive === true ? 'Open ZIP download' : 'Open model download';
      } else {
        link.removeAttribute('href');
      }
    }
    showSource(source);

    async function attach({setup, pins}, selected, saved) {
      try {
        const current = new Map(pins).get(key);
        const next = current ? pinnedSource(setup, key, current) : null;
        showSource(next);
        if (current !== pin) {
          pin = current;
          button.hidden = !pin;
          show(pin ? 'Fingerprint changed. Choose an attachment action for the current pin.' : 'This model is no longer pinned.');
          return;
        }
        const existing = savedPinnedModel(saved, key, pin);
        if (existing) {
          show('Already available · ' + existing.filename);
          button.hidden = true;
          showSource(null);
          return;
        }
        let file = selected;
        if (!file) {
          if (!next) throw new Error('No active download source. Use Attach file or ZIP.');
          show('Downloading ' + next.filename + '…');
          file = await downloadModelFile(next.url, next.filename, next.archive === true);
        } else if (isModelZip(file)) {
          if (next?.archive !== true) throw new Error('No ZIP entry is configured for this pin. Select the extracted model file.');
          file = await modelFileFromZip(file, next.filename);
        }
        const entry = await modelFileRecord(file.name, await file.text());
        if (!entry.declarations.some((model) => model.key === key)) {
          throw new Error(file.name + ' does not declare ' + key.toUpperCase() + '.');
        }
        if (entry.id !== pin) throw new Error('Fingerprint mismatch for ' + file.name + '.');
        await writeModelFiles([entry]);
        saved?.set(entry.id, entry);
        show('Exact match saved · ' + entry.filename);
        button.hidden = true;
        showSource(null);
      } catch (error) {
        show(error.message + (selected ? '' : ' Use Attach file or ZIP to select a local file.'));
      }
    }

    function attachOne(selected) {
      void perform(async () => {
        try {
          await attach(await fetchPinnedSetup(setupUrl), selected);
        } catch (error) {
          show(error.message);
        }
        updateBulk();
        return '';
      });
    }

    button.onclick = () => input.click();
    input.onchange = () => {
      const selected = input.files[0];
      input.value = '';
      if (selected) attachOne(selected);
    };
    download.onclick = () => attachOne();
    line.append(' ', button, input, ' ', download, ' ', link);
    return {line, attach, canDownload: () => !download.hidden};
  }

  function addRow({setupKey, folder, autoRescan}) {
    let drawing, setup;
    try {
      const [drawingUrl, setupUrl] = JSON.parse(setupKey);
      if (typeof drawingUrl !== 'string' || typeof setupUrl !== 'string') return;
      drawing = linkedSetupAsset(drawingUrl, '.schematic');
      setup = linkedSetupAsset(setupUrl, '.spice.json');
    } catch {
      return;
    }
    const target = new URL('.', location.href);
    const basePath = target.pathname;
    target.searchParams.set('file', drawing.pathname.slice(basePath.length));
    target.searchParams.set('setup', setup.pathname.slice(basePath.length));
    const row = document.createElement('li');
    const heading = document.createElement('strong');
    const drawingName = drawing.pathname.split('/').pop();
    try { heading.textContent = decodeURIComponent(drawingName); }
    catch { heading.textContent = drawingName; }
    const paths = document.createElement('div');
    paths.textContent = drawing.pathname + drawing.search + ' · ' + setup.pathname + setup.search;
    const name = document.createElement('div');
    name.textContent = 'Folder: ' + folder.name;
    const access = document.createElement('div');
    access.textContent = 'Read access: Checking…';
    access.setAttribute('aria-live', 'polite');
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.textContent = 'Restore read access';
    restore.hidden = true;
    const rescan = document.createElement('button');
    rescan.type = 'button';
    rescan.textContent = 'Rescan folder';
    rescan.hidden = true;
    const scanResults = document.createElement('div');
    scanResults.setAttribute('aria-live', 'polite');
    function showReadAccess(result) {
      access.textContent = 'Read access: ' + result;
      restore.hidden = result !== 'Permission needed';
      rescan.hidden = result !== 'Granted';
    }
    void folderReadAccess(folder).then(showReadAccess);
    restore.onclick = async () => {
      if (restore.hidden || restore.disabled) return;
      restore.disabled = true;
      showReadAccess(await folderReadAccess(folder, true));
      restore.disabled = false;
    };
    async function rescanRow() {
      scanResults.textContent = 'Scanning remembered folder…';
      const permission = await folderReadAccess(folder);
      showReadAccess(permission);
      if (permission !== 'Granted') {
        scanResults.textContent = 'Skipped. Read access is required to rescan this folder.';
        return 'skipped';
      }
      try {
        const results = await matchSetupModels(setup, () => readModelDirectory(folder));
        renderResults(results);
        return results.some(({pin}) => pin) ? 'unresolved' : 'ready';
      } catch (error) {
        scanResults.textContent = 'Could not complete the model scan. ' + error.message;
        return 'failed';
      }
    }

    rescan.onclick = () => void perform(async () => {
      await rescanRow();
      return '';
    });

    function renderResults(results) {
      const lines = document.createElement('ul');
      const bulk = document.createElement('button');
      bulk.type = 'button';
      bulk.textContent = 'Download and attach missing models';
      const summary = document.createElement('div');
      const items = results.map((result) => scanResultLine(result, setup, updateBulk));
      function updateBulk() {
        bulk.hidden = !items.some((item) => item.canDownload?.());
      }
      async function downloadMissing(current, saved) {
        for (const item of items) {
          if (item.canDownload?.()) await item.attach(current, undefined, saved);
        }
        summary.textContent = 'Download check complete. See the results by pin.';
        updateBulk();
      }

      bulk.onclick = () => void perform(async () => {
        summary.textContent = 'Checking current setup pins…';
        try {
          const current = await fetchPinnedSetup(setup);
          const saved = await savedModelFiles();
          await downloadMissing(current, saved);
        } catch (error) {
          summary.textContent = 'Could not check downloads. ' + error.message;
        }
        updateBulk();
        return '';
      });
      lines.append(...items.map(({line}) => line));
      updateBulk();
      scanResults.replaceChildren(bulk, summary, lines);
      return downloadMissing;
    }

    async function downloadRow(saved) {
      scanResults.textContent = 'Checking current setup pins…';
      try {
        const current = await fetchPinnedSetup(setup);
        const results = current.pins.map(([key, pin]) => {
          const file = savedPinnedModel(saved, key, pin);
          if (file) return {key, message: 'Already available · ' + file.filename};
          const source = pinnedSource(current.setup, key, pin);
          return {key, pin, source, message: source ? 'Missing.' : 'No active download. Attach file or ZIP manually.'};
        });
        if (results.length) await renderResults(results)(current, saved);
        else scanResults.textContent = 'This setup has no pinned models.';
      } catch (error) {
        scanResults.textContent = 'Could not check downloads. ' + error.message;
      }
    }

    const attachLocal = document.createElement('button');
    attachLocal.type = 'button';
    attachLocal.textContent = 'Attach local files and ZIPs';
    const localFiles = document.createElement('input');
    localFiles.type = 'file';
    localFiles.multiple = true;
    localFiles.hidden = true;
    attachLocal.onclick = () => localFiles.click();
    localFiles.onchange = () => {
      const files = [...localFiles.files];
      localFiles.value = '';
      attachBatch(files);
    };
    const chooseFolder = document.createElement('button');
    chooseFolder.type = 'button';
    chooseFolder.textContent = 'Choose model folder';
    const localFolder = document.createElement('input');
    localFolder.type = 'file';
    localFolder.multiple = true;
    localFolder.hidden = true;
    const supportsFolderInput = 'webkitdirectory' in localFolder;
    localFolder.webkitdirectory = true;
    const rememberSelection = document.createElement('input');
    rememberSelection.type = 'checkbox';
    const rememberLabel = document.createElement('label');
    rememberLabel.append(rememberSelection, ' Replace remembered folder');
    chooseFolder.hidden = !supportsFolderInput;
    rememberLabel.hidden = !supportsFolderInput;
    chooseFolder.onclick = () => {
      if (!rememberSelection.checked) {
        localFolder.click();
        return;
      }
      void perform(async () => {
        const selected = await window.showDirectoryPicker({mode: 'read', id: 'schematicweb-models'});
        const message = await rememberDroppedOrSelectedFolder(selected);
        await checkCandidates(() => readModelDirectory(selected));
        return message;
      });
    };
    async function rememberDroppedOrSelectedFolder(selected) {
      rememberSelection.checked = false;
      try {
        await saveFolder(selected);
        return 'Remembered folder updated.';
      } catch {
        return 'Could not save the folder association. Use Choose model folder to try again.';
      }
    }

    async function saveFolder(selected) {
      await writeModelFolder(selected, setupKey);
      folder = selected;
      name.textContent = 'Folder: ' + folder.name;
      showReadAccess(await folderReadAccess(folder));
    }

    localFolder.onchange = () => {
      const files = [...localFolder.files];
      localFolder.value = '';
      attachBatch(files);
    };
    row.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
      row.classList.toggle('is-file-drag-over', !busy);
    });
    row.addEventListener('dragleave', (event) => {
      if (!row.contains(event.relatedTarget)) row.classList.remove('is-file-drag-over');
    });
    row.addEventListener('drop', (event) => {
      row.classList.remove('is-file-drag-over');
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      if (busy) return;
      const entries = droppedModelEntries(event.dataTransfer);
      const folderCount = entries.filter(({entry}) => entry?.isDirectory).length;
      if (rememberSelection.checked) {
        // The browser only exposes drop handles during this event.
        const handles = Promise.allSettled([...event.dataTransfer.items].filter((item) => item.kind === 'file')
          .map((item) => item.getAsFileSystemHandle?.()));
        const files = [...event.dataTransfer.files];
        void perform(async () => {
          const resolved = (await handles).map((result) => result.status === 'fulfilled' ? result.value : null);
          const directories = resolved.filter((handle) => handle?.kind === 'directory');
          const count = Math.max(folderCount, directories.length);
          let message = '';
          if (count === 1 && directories.length === 1) {
            message = await rememberDroppedOrSelectedFolder(directories[0]);
          } else if (count) {
            rememberSelection.checked = false;
            message = count > 1 ? 'Dropped folders were scanned once. Drop one folder to replace the remembered folder.'
              : 'This drop did not provide a folder handle. Use Choose model folder to remember it.';
          }
          if (folderCount) {
            await checkCandidates(() => readDroppedModelDirectories(entries));
          } else if (directories.length) {
            await checkCandidates(async () => {
              const scans = await Promise.all(directories.map((handle) => readModelDirectory(handle)));
              const loose = entries.flatMap(({file}, index) => file && resolved[index]?.kind !== 'directory'
                ? [{file, path: file.name}] : []);
              return {files: [...loose, ...scans.flatMap((scan) => scan.files)], skipped: scans.flatMap((scan) => scan.skipped)};
            });
          } else if (files.length) {
            await checkCandidates(() => ({files: files.map((file) => ({file, path: file.name})), skipped: []}));
          } else {
            scanResults.textContent = 'Could not read the drop. Use Attach local files and ZIPs to select files directly.';
          }
          return message;
        });
      } else if (folderCount) {
        attachCandidates(() => readDroppedModelDirectories(entries));
      } else if (event.dataTransfer.files.length) {
        attachBatch([...event.dataTransfer.files]);
      } else {
        scanResults.textContent = 'Could not read the drop. Use Attach local files and ZIPs to select files directly.';
      }
    });

    function attachBatch(selection) {
      if (busy || !selection.length) return;
      const files = selection.map((file) => ({file, path: file.webkitRelativePath || file.name}));
      attachCandidates(() => ({files, skipped: []}));
    }

    async function checkCandidates(readCandidates, handled) {
      scanResults.textContent = 'Checking local model files…';
      try {
        renderResults(await matchSetupModels(setup, readCandidates, !handled, handled));
      } catch (error) {
        scanResults.textContent = 'Could not attach local models. ' + error.message;
      }
    }

    function attachCandidates(readCandidates) {
      void perform(async () => {
        await checkCandidates(readCandidates);
        return '';
      });
    }

    const open = document.createElement('a');
    open.href = target.href;
    open.target = '_blank';
    open.rel = 'noopener';
    open.textContent = 'Open setup';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = autoRescan;
    const label = document.createElement('label');
    label.append(toggle, ' Automatic rescanning');
    toggle.onchange = async () => {
      const enabled = toggle.checked;
      const saved = await perform(async () => {
        await writeAutoRescan(enabled, setupKey);
        return 'Automatic rescanning updated.';
      });
      if (saved) autoRescan = enabled;
      else toggle.checked = autoRescan;
    };
    const change = document.createElement('button');
    change.type = 'button';
    change.textContent = 'Change folder';
    change.onclick = () => void perform(async () => {
      const selected = await window.showDirectoryPicker({mode: 'read', id: 'schematicweb-models'});
      await writeModelFolder(selected, setupKey);
      await refresh();
      return 'Remembered folder updated.';
    });
    const forget = document.createElement('button');
    forget.type = 'button';
    forget.textContent = 'Forget folder';
    forget.onclick = () => void perform(async () => {
      await writeModelFolder(null, setupKey);
      await refresh();
      return 'Folder forgotten.';
    });
    const selection = document.createElement('input');
    selection.type = 'checkbox';
    const selectionLabel = document.createElement('label');
    selectionLabel.hidden = selectedControls.hidden;
    selectionLabel.append(selection, ' Select setup for folder scan');
    selection.onchange = updateSelection;
    row.append(heading, paths, name, access, open, label, change, forget, restore, rescan, attachLocal, localFiles, chooseFolder, localFolder, rememberLabel, selectionLabel, scanResults);
    list.append(row);
    rowActions.push({rescanRow, downloadRow, checkCandidates, selection, saveFolder, setup});
  }

  async function refresh() {
    const folders = await listModelFolders();
    list.replaceChildren();
    rowActions.length = 0;
    for (const entry of folders) addRow(entry);
    updateSelection();
    return list.children.length ? '' : 'No runnable setups have a remembered folder.';
  }

  async function perform(action) {
    if (busy) return false;
    busy = true;
    updateSelection();
    rescanAll.disabled = downloadAll.disabled = attachAll.disabled = chooseAllFolders.disabled = true;
    for (const control of list.querySelectorAll('button, input')) control.disabled = true;
    try {
      status.textContent = await action();
      return true;
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Could not update remembered folders. Try again.';
      return false;
    } finally {
      busy = false;
      updateSelection();
      rescanAll.disabled = downloadAll.disabled = attachAll.disabled = chooseAllFolders.disabled = !rowActions.length;
      for (const control of list.querySelectorAll('button, input')) control.disabled = false;
    }
  }

  rescanAll.onclick = () => void perform(async () => {
    const counts = {ready: 0, unresolved: 0, skipped: 0, failed: 0};
    for (const [index, {rescanRow}] of rowActions.entries()) {
      status.textContent = 'Checking setup ' + (index + 1) + ' of ' + rowActions.length + '…';
      counts[await rescanRow()]++;
    }
    return 'Rescan complete · ' + counts.ready + ' ready · ' + counts.unresolved + ' unresolved · ' +
      counts.skipped + ' skipped · ' + counts.failed + ' failed.';
  });

  downloadAll.onclick = () => void perform(async () => {
    const saved = await savedModelFiles();
    for (const [index, {downloadRow}] of rowActions.entries()) {
      status.textContent = 'Checking downloads for setup ' + (index + 1) + ' of ' + rowActions.length + '…';
      await downloadRow(saved);
    }
    return 'Download batch complete. See the results for each setup.';
  });

  attachAll.onclick = () => allFiles.click();
  allFiles.onchange = () => {
    const files = [...allFiles.files];
    allFiles.value = '';
    attachFilesAcrossSetups(files);
  };
  function updateSelection() {
    const count = rowActions.filter(({selection}) => selection.checked).length;
    chooseSelectedFolder.disabled = rememberSelectedFolder.disabled = busy || count === 0;
    selectionCount.textContent = count + (count === 1 ? ' setup selected.' : ' setups selected.') +
      (count && rememberSelectedFolder.checked ? ' Saved folders to replace: ' + count + '.' : '');
  }

  rememberSelectedFolder.onchange = updateSelection;
  chooseSelectedFolder.onclick = () => {
    const selectedRows = rowActions.filter(({selection}) => selection.checked);
    if (!selectedRows.length) return;
    if (!rememberSelectedFolder.checked) {
      pickerRows = selectedRows;
      selectedFolder.click();
      return;
    }
    void perform(async () => {
      const handle = await window.showDirectoryPicker({mode: 'read', id: 'schematicweb-models'});
      rememberSelectedFolder.checked = false;
      status.textContent = 'Reading selected folder…';
      const candidates = await readModelDirectory(handle);
      const failures = [];
      for (const row of selectedRows) {
        try {
          await row.saveFolder(handle);
        } catch {
          failures.push(row.setup.pathname);
        }
      }
      const summary = await attachToRows(candidates, selectedRows);
      return summary + (failures.length
        ? ' Could not remember the folder for: ' + failures.join(', ') + '.'
        : ' Remembered folder updated for ' + selectedRows.length + (selectedRows.length === 1 ? ' setup.' : ' setups.'));
    });
  };
  selectedFolder.oncancel = () => { pickerRows = []; };
  selectedFolder.onchange = () => {
    const files = [...selectedFolder.files].map((file) => ({file, path: file.webkitRelativePath || file.name}));
    const selectedRows = pickerRows;
    selectedFolder.value = '';
    pickerRows = [];
    if (files.length && selectedRows.length) {
      void perform(() => attachToRows({files, skipped: []}, selectedRows));
    }
  };

  chooseAllFolders.onclick = () => allFolder.click();
  allFolder.onchange = () => {
    const files = [...allFolder.files];
    allFolder.value = '';
    attachFilesAcrossSetups(files);
  };
  dropAll.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = attachAll.disabled ? 'none' : 'copy';
    dropAll.classList.toggle('is-file-drag-over', !attachAll.disabled);
  });
  dropAll.addEventListener('dragleave', () => dropAll.classList.remove('is-file-drag-over'));
  dropAll.addEventListener('drop', (event) => {
    dropAll.classList.remove('is-file-drag-over');
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (attachAll.disabled) return;
    const entries = droppedModelEntries(event.dataTransfer);
    if (entries.some(({entry}) => entry?.isDirectory)) {
      attachAcrossSetups(() => readDroppedModelDirectories(entries));
    } else if (event.dataTransfer.files.length) {
      attachFilesAcrossSetups([...event.dataTransfer.files]);
    } else {
      status.textContent = 'Could not read the drop. Use Attach local files and ZIPs for all setups.';
    }
  });

  function attachFilesAcrossSetups(selection) {
    if (!selection.length) return;
    const files = selection.map((file) => ({file, path: file.webkitRelativePath || file.name}));
    attachAcrossSetups(() => ({files, skipped: []}));
  }

  function attachAcrossSetups(readCandidates) {
    if (attachAll.disabled) return;
    void perform(async () => {
      status.textContent = 'Reading local model files…';
      return attachToRows(await readCandidates(), rowActions);
    });
  }

  async function attachToRows({files, skipped}, rows) {
    if (!files.length) return skipped.join(' ') || 'No local model files found.';
    const handled = new Set();
    for (const [index, {checkCandidates}] of rows.entries()) {
      status.textContent = 'Checking local files for setup ' + (index + 1) + ' of ' + rows.length + '…';
      await checkCandidates(() => ({files, skipped: []}), handled);
    }
    const unused = [...new Set(files.filter(({file}) => !handled.has(file)).map(({path}) => path))];
    const summary = ['Local attachment complete. See the results for each setup.', ...skipped];
    if (unused.length) summary.push('No matching pin found for: ' + unused.join(', ') + '.');
    return summary.join(' ');
  }

  button.onclick = () => {
    dialog.showModal();
    void perform(refresh);
  };
}
