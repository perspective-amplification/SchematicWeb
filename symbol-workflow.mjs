// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { activeSymbols, backupFormat, emptyLibrary, mergeEntries, openLibrary, packageSymbol, readLibrary,
  stageConflictChoices, symbolConflicts, writeLibrary } from './custom-library.mjs';
import { convertSymbol, exportSymbol, readSvg, symbolId } from './symbol-svg.mjs';
import { readDocument } from './document.mjs';
import { svg } from './drawing.mjs';

export function setupSymbolWorkflow({ getBundled, setPalette, projectSymbols, download, report }) {
  const byId = (id) => document.getElementById(id);
  const dialog=byId('symbol-dialog'), review=byId('symbol-conflicts'), preview=byId('symbol-preview');
  let connection, edit, restore, busy=false;
  const queue=new Map();
  let channel;
  try { channel=new BroadcastChannel('schematicweb-symbol-library'); } catch { /* Optional notification. */ }

  function status(message,error=false) {
    const output=byId('symbol-status');
    output.textContent=message;
    output.toggleAttribute('data-error',error);
  }

  function database() {
    connection ??= openLibrary().catch((error)=>{connection=undefined;throw error;});
    return connection;
  }

  async function snapshot(requireWritable=false) {
    const bundled=await getBundled();
    let db, state;
    try {
      db=await database();
      state=await readLibrary(db);
    } catch (error) {
      if (requireWritable) throw new Error(`Could not access the writable library. ${error.message}`);
      db=undefined;
      state=emptyLibrary();
    }
    return { bundled,db,state,active:activeSymbols(bundled,state.entries) };
  }

  function publish(state,bundled) {
    setPalette(activeSymbols(bundled,state.entries));
    channel?.postMessage('changed');
  }

  async function reload() {
    try {
      const view=await snapshot();
      setPalette(view.active);
    } catch (error) {
      setPalette(await getBundled());
      report(`Could not load the custom library. ${error.message}`,true);
    }
  }
  if (channel) channel.onmessage=()=>{void reload();};

  function exportChoices(active) {
    const select=byId('symbol-export-choice');
    const previous=select.value;
    const entries=new Map(active);
    for (const symbol of projectSymbols()) entries.set(symbol.id,symbol);
    select.replaceChildren(...[...entries.values()].filter((symbol)=>symbolId(symbol.id))
      .map((symbol)=>new Option(`${symbol.name} (${symbol.id})`,symbol.id)));
    if (entries.has(previous)) select.value=previous;
    return entries;
  }

  function sidecar() {
    const choices=JSON.parse(byId('symbol-layouts').value);
    const data={
      ...edit.metadata,
      id:byId('symbol-id').value.trim(),name:byId('symbol-name').value.trim(),
      category:byId('symbol-category').value.trim(),referencePrefix:byId('symbol-prefix').value.trim(),
      showsReference:byId('symbol-reference').checked,
      origin:{x:byId('symbol-x').valueAsNumber,y:byId('symbol-y').valueAsNumber},
      terminals:JSON.parse(byId('symbol-terminals').value),
      layoutControls:choices,
    };
    if (Array.isArray(choices) && !choices.length) delete data.layoutControls;
    return data;
  }

  function renderPreview() {
    // The only SVG inserted into the page is generated from native primitives.
    const rendered=exportSymbol({id:'Preview',name:'Preview',category:'Preview',referencePrefix:'P',
      showsReference:false,terminals:[{name:'1',x:0,y:0}],primitives:edit.art.primitives});
    const generated=new DOMParser().parseFromString(rendered.svg,'image/svg+xml').documentElement;
    const [x,y,width,height]=generated.getAttribute('viewBox').split(/\s+/).map(Number);
    const pins=JSON.parse(byId('symbol-terminals').value);
    if (!Array.isArray(pins) || !pins.every((pin)=>pin && Number.isFinite(pin.x) && Number.isFinite(pin.y))) {
      throw new Error('Terminals must be an ordered list of finite coordinates.');
    }
    const origin=[byId('symbol-x').valueAsNumber,byId('symbol-y').valueAsNumber];
    if (!origin.every(Number.isFinite)) throw new Error('Enter a finite origin.');
    const left=Math.min(x,origin[0],...pins.map((pin)=>pin.x))-6;
    const right=Math.max(x+width,origin[0],...pins.map((pin)=>pin.x))+6;
    const top=Math.min(y,origin[1],...pins.map((pin)=>pin.y))-6;
    const bottom=Math.max(y+height,origin[1],...pins.map((pin)=>pin.y))+6;
    preview.setAttribute('viewBox',`${left} ${top} ${right-left} ${bottom-top}`);
    preview.replaceChildren(...[...generated.children].map((node)=>document.importNode(node,true)));
    preview.append(svg('path',{d:`M ${origin[0]-2} ${origin[1]} h 4 M ${origin[0]} ${origin[1]-2} v 4`,
      stroke:'var(--pa-amber)','vector-effect':'non-scaling-stroke'}));
    for (const {x:cx,y:cy} of pins) preview.append(svg('circle',{cx,cy,r:1.5,fill:'white',stroke:'var(--pa-ink)',
      'vector-effect':'non-scaling-stroke'}));
  }

  function inputPackage(bundled) {
    if (!edit) throw new Error('Select a symbol source first.');
    const data=sidecar();
    const symbol=convertSymbol(edit.art.primitives,data);
    return packageSymbol(symbol,bundled,{svg:edit.source,sidecar:JSON.stringify({...data,svg:edit.filename},null,2),
      ...(edit.json ? {originalSidecar:edit.json} : {})});
  }

  function showQueue() {
    byId('symbol-batch').hidden=!queue.size;
    byId('symbol-queued').textContent=[...queue.keys()].join(' · ');
  }

  async function savePackages(view,packages) {
    const entries=mergeEntries(view.state.entries,packages,view.bundled);
    const replacing=packages.filter(({symbol})=>view.active.has(symbol.id)).map(({symbol})=>symbol.id);
    if (replacing.length && !confirm(`Replace these library definitions? ${replacing.join(', ')}`)) return false;
    const next=await writeLibrary(view.db,view.state.revision,entries);
    publish(next,view.bundled);
    exportChoices(activeSymbols(view.bundled,entries));
    return true;
  }

  async function run(action) {
    if (busy) return;
    busy=true;
    try { await action(); }
    catch (error) { status(error.message,true); }
    finally { busy=false; }
  }

  byId('library').onclick=()=>run(async()=>{
    const view=await snapshot();
    exportChoices(view.active);
    status(view.db ? `${view.state.entries.length} saved custom entries.` : 'The writable library is unavailable in this browser.');
    dialog.showModal();
  });
  byId('symbol-close').onclick=()=>{if (!busy) dialog.close();};
  dialog.oncancel=(event)=>{if(busy)event.preventDefault();};
  byId('symbol-files').onchange=(event)=>run(async()=>{
    const files=[...event.target.files];
    event.target.value='';
    if (!files.length) return;
    const images=files.filter(({name})=>/\.svg$/i.test(name));
    const extras=files.filter(({name})=>/\.json$/i.test(name));
    if (images.length!==1 || extras.length>1 || images.length+extras.length!==files.length) {
      throw new Error('Select one SVG and its optional JSON sidecar together.');
    }
    const [image]=images;
    const source=await image.text();
    const json=extras.length ? await extras[0].text() : '';
    const data=json ? JSON.parse(json) : {};
    if (json && (!data || typeof data.svg!=='string' || data.primitives!==undefined ||
        /^(?:[\\/]|[a-z]+:)/i.test(data.svg) || data.svg.split(/[\\/]/).includes('..') ||
        data.svg.split(/[\\/]/).at(-1)!==image.name)) throw new Error('Select the SVG named in the sidecar.');
    const art=readSvg(source);
    edit={art,source,json,metadata:data,filename:image.name};
    const values={id:data.id ?? '',name:data.name ?? '',category:data.category ?? 'Custom',
      prefix:data.referencePrefix ?? '',x:data.origin?.x ?? 0,y:data.origin?.y ?? 0};
    for (const [key,value] of Object.entries(values)) byId(`symbol-${key}`).value=value;
    byId('symbol-reference').checked=data.showsReference ?? true;
    byId('symbol-terminals').value=JSON.stringify(data.terminals ?? [],null,2);
    byId('symbol-layouts').value=JSON.stringify(data.layoutControls ?? [],null,2);
    byId('symbol-editor').hidden=false;
    renderPreview();
    status(art.warnings.join(' ') || 'Review the symbol and its terminals.');
  });
  byId('symbol-preview-refresh').onclick=()=>run(async()=>{renderPreview();});
  preview.onclick=(event)=>run(async()=>{
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(preview.getScreenCTM().inverse());
    const x=Math.round(point.x), y=Math.round(point.y);
    if (byId('symbol-pick').value==='origin') {byId('symbol-x').value=x;byId('symbol-y').value=y;}
    else {
      const pins=JSON.parse(byId('symbol-terminals').value);
      let n=1;
      while(pins.some((pin,i)=>(pin.name ?? String(i+1))===String(n))) n++;
      pins.push({name:String(n),x,y});
      byId('symbol-terminals').value=JSON.stringify(pins,null,2);
    }
    renderPreview();
  });
  byId('symbol-editor').onsubmit=(event)=>{
    event.preventDefault();
    void run(async()=>{
      const view=await snapshot(true);
      const pkg=inputPackage(view.bundled);
      const {symbol}=pkg;
      if (!await savePackages(view,[pkg])) return;
      byId('symbol-export-choice').value=symbol.id;
      byId('symbol-editor').hidden=true;
      edit=undefined;
      status(`Saved ${symbol.id} to the library.`);
    });
  };
  byId('symbol-queue').onclick=()=>run(async()=>{
    const pkg=inputPackage(await getBundled());
    queue.set(pkg.symbol.id,pkg);
    showQueue();
    byId('symbol-editor').hidden=true;
    edit=undefined;
    status(`Queued ${pkg.symbol.id}. Save the queue after adding the linked variants.`);
  });
  byId('symbol-batch-clear').onclick=()=>{queue.clear();showQueue();};
  byId('symbol-batch-save').onclick=()=>run(async()=>{
    if (!queue.size) return;
    const view=await snapshot(true);
    if (!await savePackages(view,[...queue.values()])) return;
    queue.clear();
    showQueue();
    status('Saved the linked symbol entries.');
  });
  for (const format of ['svg','json']) byId(`symbol-export-${format}`).onclick=()=>run(async()=>{
    const id=byId('symbol-export-choice').value;
    const {active}=await snapshot();
    const entries=exportChoices(active);
    const result=exportSymbol(entries.get(id));
    if (format==='svg') download(result.svg,'image/svg+xml',result.sidecar.svg);
    else download(JSON.stringify(result.sidecar,null,2)+'\n','application/json',`${id}.json`);
    status(`Download requested for ${id}.${format}.`);
  });
  byId('symbol-backup').onclick=()=>run(async()=>{
    const {state}=await snapshot(true);
    download(JSON.stringify({format:backupFormat,entries:state.entries},null,2)+'\n','application/json','schematicweb-symbol-library.json');
    status(`Backed up ${state.entries.length} custom entries.`);
  });
  byId('symbol-restore').onchange=(event)=>run(async()=>{
    const file=event.target.files[0];
    event.target.value='';
    restore=undefined;
    byId('symbol-backup-review').hidden=true;
    if (!file) return;
    const backup=JSON.parse(await file.text());
    if (backup?.format!==backupFormat || !Array.isArray(backup.entries)) throw new Error('Invalid symbol library backup.');
    const view=await snapshot(true);
    const entries=mergeEntries(view.state.entries,backup.entries,view.bundled);
    const summary=backup.entries.map(({symbol})=>`${view.active.has(symbol.id)?'Replace':'Add'} ${symbol.id}`);
    byId('symbol-backup-summary').textContent=summary.join(' · ') || 'No entries in the backup.';
    restore={view,entries};
    byId('symbol-backup-review').hidden=false;
  });
  byId('symbol-restore-cancel').onclick=()=>{restore=undefined;byId('symbol-backup-review').hidden=true;};
  byId('symbol-restore-confirm').onclick=()=>run(async()=>{
    if (!restore) return;
    const {view,entries}=restore;
    const next=await writeLibrary(view.db,view.state.revision,entries);
    restore=undefined;
    byId('symbol-backup-review').hidden=true;
    publish(next,view.bundled);
    exportChoices(activeSymbols(view.bundled,entries));
    status(`Restored library with ${entries.length} custom entries.`);
  });

  async function reviewProject(parsed) {
    const view=await snapshot();
    const conflicts=symbolConflicts(parsed.doc,view.active);
    if (!conflicts.length) return parsed;
    const choices=await new Promise((resolve)=>{
      const fields=new Map();
      const rows=conflicts.map(({embedded,kind})=>{
        const row=document.createElement('label');
        row.textContent=`${embedded.name} (${embedded.id}) · ${{
          missing:'Missing from library',compatible:'Different artwork or metadata',terminals:'Different terminal signature',
        }[kind]}`;
        const field=document.createElement('select');
        field.append(new Option('Keep document copy','document'));
        if (kind==='compatible') field.append(new Option('Use library copy in drawing','library'));
        if (view.db && kind!=='terminals' && symbolId(embedded.id)) field.append(new Option(
          kind==='missing'?'Add to library':'Update library from drawing','update'));
        row.append(field);fields.set(embedded.id,field);return row;
      });
      byId('symbol-conflict-rows').replaceChildren(...rows);
      function finish(result){review.close();resolve(result);}
      review.oncancel=(event)=>{event.preventDefault();finish(null);};
      byId('symbols-cancel').onclick=()=>finish(null);
      byId('symbols-open').onclick=()=>finish(new Map([...fields].map(([id,field])=>[id,field.value])));
      review.showModal();
    });
    if (!choices) return null;
    if ([...choices.values()].every((choice)=>choice==='document')) return parsed;
    const staged=stageConflictChoices(parsed.doc,conflicts,choices,view.bundled,view.active);
    const validated=readDocument(staged.project);
    if (staged.packages.length) {
      const entries=mergeEntries(view.state.entries,staged.packages,view.bundled);
      const next=await writeLibrary(view.db,view.state.revision,entries);
      publish(next,view.bundled);
    }
    return {...parsed,doc:validated.doc,warnings:[...parsed.warnings,...validated.warnings]};
  }

  return { reload, reviewProject, active:async()=> (await snapshot()).active };
}
