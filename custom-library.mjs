// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { layoutClosure, symbolIndex } from './symbol-library.mjs';
import { exportSymbol, symbolId } from './symbol-svg.mjs';

export const emptyLibrary = () => ({ revision: 0, entries: [] });
export const backupFormat = 'schematicweb-symbol-library-v1';

export function sameSignature(a,b) {
  return a.terminals.length === b.terminals.length && a.terminals.every(({name,x,y},i) => {
    const other = b.terminals[i];
    return name === other.name && x === other.x && y === other.y;
  });
}

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key)=>[key,ordered(value[key])]));
}

export function sameDefinition(a,b) {
  function comparable(symbol) {
    return { showsReference:true,paletteVisible:true,centeredValue:false,defaultValue:'',
      defaultPropertyJustification:'left',layoutControls:[],...symbol,
      primitives:symbol.primitives.map((entry)=>({...entry,filled:entry.filled===true,
        fillColor:entry.fillColor ?? 'white',...(entry.kind==='Path' ? {fillRule:entry.fillRule ?? 'nonzero'} : {})})) };
  }
  return JSON.stringify(ordered(comparable(a))) === JSON.stringify(ordered(comparable(b)));
}

export function activeSymbols(bundled, entries) {
  if (!Array.isArray(entries)) throw new Error('Invalid library entries.');
  const custom = symbolIndex(entries.map((entry)=>entry?.symbol));
  const merged = new Map(bundled);
  for (const entry of entries) {
    const {symbol,override,source} = entry;
    if (!symbolId(symbol.id) || typeof override !== 'boolean' ||
        !source || typeof source.svg !== 'string' || typeof source.sidecar !== 'string') {
      throw new Error('Invalid saved symbol package.');
    }
    const baseline = bundled.get(symbol.id);
    if (Boolean(baseline) !== override || (baseline && !sameSignature(baseline,symbol))) {
      throw new Error(`Invalid bundled override for ${symbol.id}.`);
    }
    merged.set(symbol.id,custom.get(symbol.id));
  }
  layoutClosure(merged.keys(),merged);
  return merged;
}

export function packageSymbol(symbol,bundled,source) {
  if (!source) {
    const canonical = exportSymbol(symbol);
    source = {svg:canonical.svg,sidecar:JSON.stringify(canonical.sidecar,null,2)+'\n'};
  }
  return {symbol,source,override:bundled.has(symbol.id)};
}

export function mergeEntries(current,incoming,bundled) {
  const entries = new Map(current.map((entry)=>[entry.symbol.id,entry]));
  const seen = new Set();
  for (const entry of incoming) {
    const id = entry.symbol.id;
    if (seen.has(id)) throw new Error(`Duplicate backup entry ${id}.`);
    seen.add(id);
    const existing = entries.get(id)?.symbol ?? bundled.get(id);
    if (existing && !sameSignature(existing,entry.symbol)) {
      throw new Error(`Terminals changed for ${id}. Use a new symbol ID.`);
    }
    entries.set(id,entry);
  }
  const result = [...entries.values()];
  activeSymbols(bundled,result);
  return result;
}

export function symbolConflicts(project,active) {
  return project.symbols.flatMap((embedded)=>{
    const current = active.get(embedded.id);
    if (current && sameDefinition(current,embedded)) return [];
    return [{embedded,current,kind:!current?'missing':sameSignature(embedded,current)?'compatible':'terminals'}];
  });
}

export function stageConflictChoices(project,conflicts,choices,bundled,active) {
  const takeLibrary = new Map(), packages = [];
  for (const {embedded,current,kind} of conflicts) {
    const choice=choices.get(embedded.id) ?? 'document';
    if (choice==='document') continue;
    if (choice==='library' && kind==='compatible') takeLibrary.set(embedded.id,current);
    else if (choice==='update' && kind!=='terminals') packages.push(packageSymbol(embedded,bundled));
    else throw new Error(`Invalid conflict choice for ${embedded.id}.`);
  }
  const candidates = new Map(active);
  for (const symbol of project.symbols) candidates.set(symbol.id,takeLibrary.get(symbol.id) ?? symbol);
  const closure = layoutClosure(project.components.map(({kind})=>kind),candidates);
  return { project:{...project,symbols:closure.map((id)=>candidates.get(id))},packages };
}

export function openLibrary() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('schematicweb-symbols',1);
    let abandoned=false;
    request.onupgradeneeded=()=>request.result.createObjectStore('library');
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>{
      abandoned=true;
      reject(new Error('Close other editor tabs and reopen the library.'));
    };
    request.onsuccess=()=>{
      const db=request.result;
      if (abandoned) { db.close(); return; }
      db.onversionchange=()=>db.close();
      resolve(db);
    };
  });
}

export function readLibrary(db) {
  return new Promise((resolve,reject)=>{
    const request=db.transaction('library').objectStore('library').get('current');
    request.onsuccess=()=>resolve(request.result ?? emptyLibrary());
    request.onerror=()=>reject(request.error);
  });
}

export function writeLibrary(db,expected,entries) {
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction('library','readwrite');
    const store=transaction.objectStore('library');
    const request=store.get('current');
    const next={revision:expected+1,entries};
    let failure;
    request.onsuccess=()=>{
      try {
        if ((request.result?.revision ?? 0)!==expected) {
          throw new Error('The symbol library changed in another tab. Review and retry.');
        }
        store.put(next,'current');
      } catch (error) {
        failure=error;
        transaction.abort();
      }
    };
    transaction.oncomplete=()=>resolve(next);
    transaction.onabort=()=>reject(failure ?? transaction.error ?? new Error('The library write failed.'));
  });
}
