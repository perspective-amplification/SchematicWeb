// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadBundledSymbols } from '../symbol-library.mjs';
import { convertSymbol, exportSymbol, parsePath, parseTransform } from '../symbol-svg.mjs';
import { activeSymbols, mergeEntries, packageSymbol, sameSignature, stageConflictChoices, symbolConflicts } from '../custom-library.mjs';
import { blankDocument, changeSymbolLayout, placeComponent } from '../editing.mjs';
import { readDocument } from '../document.mjs';

const bundled = await loadBundledSymbols(async (file) =>
  JSON.parse(await readFile(new URL(`../symbols/${file}`,import.meta.url))));
const resistor=bundled.get('Resistor');

test('SVG commands, relative coordinates, reflected controls and arc endpoints are normalised',()=>{
  const path=parsePath('m 1 2 h 3 v 4 q 3 0 6 0 t 6 0 c1 2 2 3 4 4 s 2 2 4 4 a 4 3 0 01 6 2 z');
  assert.deepEqual(path.slice(0,5),[['M',1,2],['L',4,2],['L',4,6],['C',6,6,8,6,10,6],['C',12,6,14,6,16,6]]);
  assert.deepEqual(path.at(-2).slice(-2),[30,16]);
  assert.deepEqual(path.at(-1),['Z']);
  assert.deepEqual(parseTransform('translate(10,5) scale(2)'),[2,0,0,2,10,5]);
  assert.throws(()=>parsePath('M 0 0 L'));
  assert.throws(()=>parsePath('M 0 0 A 5 5 0 88 4 4'),/flag/);
  assert.throws(()=>parseTransform('skew(12)'));
});

test('origin shifts every terminal and primitive, and canonical exports use scene units',()=>{
  const symbol=convertSymbol(resistor.primitives,{...resistor,id:'Custom.R',origin:{x:2,y:3}});
  assert.deepEqual(symbol.terminals.map(({x,y})=>[x,y]),resistor.terminals.map(({x,y})=>[x-2,y-3]));
  assert.deepEqual(symbol.primitives[0].points[0],resistor.primitives[0].points[0].map((v,i)=>v-[2,3][i]));
  const pair=exportSymbol(symbol);
  assert.equal(pair.sidecar.svg,'Custom.R.svg');
  assert.match(pair.svg,/fill="white"/);
  assert.deepEqual(pair.sidecar.origin,{x:0,y:0});
});

test('library updates preserve signatures and require explicit bundled overrides',()=>{
  const update={...resistor,name:'Alternative resistor artwork'};
  const pkg=packageSymbol(update,bundled);
  const entries=mergeEntries([], [pkg],bundled);
  assert.equal(activeSymbols(bundled,entries).get('Resistor').name,update.name);
  assert.throws(()=>activeSymbols(bundled,[{...pkg,override:false}]),/override/);
  const moved={...update,terminals:update.terminals.map((pin)=>({...pin,x:pin.x+1}))};
  assert.equal(sameSignature(update,moved),false);
  assert.throws(()=>mergeEntries(entries,[packageSymbol(moved,bundled)],bundled),/new symbol ID/);
});

test('project conflict actions keep document snapshots by default and reject terminal replacement',()=>{
  const project=placeComponent(blankDocument(),bundled,'Resistor',[0,0]).doc;
  const changed={...resistor,name:'Updated resistor'};
  const active=new Map(bundled).set(resistor.id,changed);
  const conflicts=symbolConflicts(project,active);
  assert.equal(conflicts[0].kind,'compatible');
  assert.equal(stageConflictChoices(project,conflicts,new Map(),bundled,active).project.symbols[0].name,resistor.name);
  assert.equal(stageConflictChoices(project,conflicts,new Map([['Resistor','library']]),bundled,active).project.symbols[0].name,changed.name);
  assert.equal(stageConflictChoices(project,conflicts,new Map([['Resistor','update']]),bundled,active).packages[0].override,true);
  const incompatible=new Map(active).set(resistor.id,{...changed,terminals:[...changed.terminals].reverse()});
  assert.equal(symbolConflicts(project,incompatible)[0].kind,'terminals');
  assert.throws(()=>stageConflictChoices(project,symbolConflicts(project,incompatible),new Map([['Resistor','update']]),bundled,incompatible));
});

test('layout variants remain embedded after switching the active definition',()=>{
  const id='SwitchedCapacitorInverter';
  const project=placeComponent(blankDocument(),bundled,id,[0,0]).doc;
  const control=project.symbols.find((item)=>item.id===id).layoutControls[0];
  const variant=control.choices.find(({key})=>key!==control.current);
  const next=changeSymbolLayout(project,1,control.key,variant.key);
  assert.equal(next.components[0].kind,variant.symbol);
  assert.deepEqual(next.symbols,project.symbols);
  readDocument(structuredClone(next));
});
