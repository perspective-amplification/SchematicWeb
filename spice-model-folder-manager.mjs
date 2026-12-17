// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { listModelFolders, writeAutoRescan, writeModelFolder } from './spice-model-library.mjs';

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

export function setupModelFolderManager(button, dialog, linkedSetupAsset) {
  button.hidden = typeof window.showDirectoryPicker !== 'function';
  const list = dialog.querySelector('ul');
  const status = dialog.querySelector('[role=status]');
  let busy = false;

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
    function showReadAccess(result) {
      access.textContent = 'Read access: ' + result;
      restore.hidden = result !== 'Permission needed';
    }
    void folderReadAccess(folder).then(showReadAccess);
    restore.onclick = async () => {
      if (restore.hidden || restore.disabled) return;
      restore.disabled = true;
      showReadAccess(await folderReadAccess(folder, true));
      restore.disabled = false;
    };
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
    row.append(heading, paths, name, access, open, label, change, forget, restore);
    list.append(row);
  }

  async function refresh() {
    const folders = await listModelFolders();
    list.replaceChildren();
    for (const entry of folders) addRow(entry);
    return list.children.length ? '' : 'No runnable setups have a remembered folder.';
  }

  async function perform(action) {
    if (busy) return false;
    busy = true;
    for (const control of list.querySelectorAll('button, input')) control.disabled = true;
    try {
      status.textContent = await action();
      return true;
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Could not update remembered folders. Try again.';
      return false;
    } finally {
      busy = false;
      for (const control of list.querySelectorAll('button, input')) control.disabled = false;
    }
  }

  button.onclick = () => {
    dialog.showModal();
    void perform(refresh);
  };
}
