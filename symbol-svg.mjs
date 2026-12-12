// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { symbolIndex } from './symbol-library.mjs';
import { pathData } from './hand-drawn.mjs';

const svgNamespace = 'http://www.w3.org/2000/svg';
const numeric = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const identity = [1, 0, 0, 1, 0, 0];
const fullTurn = 2 * Math.PI;
const rad = (degrees) => (degrees % 360) * Math.PI / 180;
const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
const scale = (a, f) => a.map((v) => v * f);
const matrixPoint = ([a,b,c,d,e,f], [x,y]) => [a*x+c*y+e, b*x+d*y+f];

function multiply([a,b,c,d,e,f], [g,h,i,j,k,l]) {
  return [a*g+c*h,b*g+d*h,a*i+c*j,b*i+d*j,a*k+c*l+e,b*k+d*l+f];
}

function numbers(source) {
  const out = [];
  let index = 0;
  while (index < source.length) {
    const gap = /^[\s,]*/.exec(source.slice(index))[0];
    index += gap.length;
    if (index === source.length) {
      if (gap.includes(',')) throw new Error('Trailing comma in numeric list.');
      break;
    }
    if (gap.replaceAll(/\s/g,'').length > 1 || (!out.length && gap.includes(',')) ||
        (out.length && !gap && !/[+.-]/.test(source[index]))) throw new Error('Invalid numeric separator.');
    numeric.lastIndex = index;
    const match = numeric.exec(source);
    if (!match || !Number.isFinite(Number(match[0]))) throw new Error('Invalid SVG number.');
    out.push(Number(match[0]));
    index = numeric.lastIndex;
  }
  return out;
}

export function parseTransform(source) {
  let result = identity;
  let rest = source.trim();
  while (rest) {
    const match = /^([a-zA-Z]+)\s*\(([^()]*)\)/.exec(rest);
    if (!match) throw new Error('Malformed SVG transform.');
    const [, kind, args] = match;
    const values = numbers(args);
    const [x,y,z] = values;
    const n = values.length;
    let matrix;
    if (kind === 'matrix' && n === 6) matrix = values;
    else if (kind === 'translate' && [1,2].includes(n)) matrix = [1,0,0,1,x,y ?? 0];
    else if (kind === 'scale' && [1,2].includes(n)) matrix = [x,0,0,y ?? x,0,0];
    else if (kind === 'rotate' && [1,3].includes(n)) {
      const c = Math.cos(rad(x)), s = Math.sin(rad(x));
      matrix = [c,s,-s,c,0,0];
      if (n === 3) matrix = multiply(multiply([1,0,0,1,y,z],matrix),[1,0,0,1,-y,-z]);
    } else if (kind === 'skewX' && n === 1) matrix = [1,0,Math.tan(rad(x)),1,0,0];
    else if (kind === 'skewY' && n === 1) matrix = [1,Math.tan(rad(x)),0,1,0,0];
    else throw new Error(`Invalid SVG transform ${kind}.`);
    result = multiply(result, matrix);
    const tail = rest.slice(match[0].length);
    if (/^\s*,\s*$/.test(tail)) throw new Error('Trailing comma in transform.');
    rest = tail.replace(/^\s*,?\s*/, '');
  }
  return result;
}

function appendArc(segments, from, to, [rx, ry, degrees, large, sweep], matrix) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) { segments.push(['L', ...to]); return; }
  if (from[0] === to[0] && from[1] === to[1]) return;
  const c = Math.cos(rad(degrees)), s = Math.sin(rad(degrees));
  const delta = scale(minus(from,to),0.5);
  const x = c*delta[0]+s*delta[1], y = -s*delta[0]+c*delta[1];
  const adjust = Math.max(1, Math.hypot(x/rx,y/ry));
  rx *= adjust; ry *= adjust;
  const ratio = (x/rx)**2 + (y/ry)**2;
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (1-ratio)/ratio));
  const cx = factor*rx*y/ry, cy = -factor*ry*x/rx;
  const centre = plus(scale(plus(from,to),0.5), [c*cx-s*cy,s*cx+c*cy]);
  const first = [(x-cx)/rx,(y-cy)/ry], last = [(-x-cx)/rx,(-y-cy)/ry];
  const start = Math.atan2(first[1],first[0]);
  let angle = Math.atan2(first[0]*last[1]-first[1]*last[0], first[0]*last[0]+first[1]*last[1]);
  if (!sweep && angle > 0) angle -= fullTurn;
  if (sweep && angle < 0) angle += fullTurn;
  const [a,b,d,e] = matrix;
  const trace = a*a+b*b+d*d+e*e, determinant = a*e-b*d;
  const maxScale = Math.sqrt((trace + Math.sqrt(Math.max(0,trace*trace-4*determinant*determinant)))/2);
  const radius = Math.max(rx,ry)*maxScale;
  const step = Math.max(0.01,Math.min(Math.PI/2,2*Math.acos(Math.max(-1,1-0.1/radius))));
  const count = Math.max(1,Math.ceil(Math.abs(angle)/step));
  const point = (t) => plus(centre,[rx*c*Math.cos(t)-ry*s*Math.sin(t),rx*s*Math.cos(t)+ry*c*Math.sin(t)]);
  const tangent = (t) => [-rx*c*Math.sin(t)-ry*s*Math.cos(t),-rx*s*Math.sin(t)+ry*c*Math.cos(t)];
  for (let i=0;i<count;i++) {
    const t = start+angle*i/count, end = start+angle*(i+1)/count;
    const k = 4/3*Math.tan((end-t)/4);
    segments.push(['C',...plus(point(t),scale(tangent(t),k)),
      ...minus(point(end),scale(tangent(end),k)),...(i+1===count ? to : point(end))]);
  }
  if (!Number.isFinite(count)) throw new Error('Invalid SVG arc geometry.');
}

const arity = {M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
export function parsePath(source, matrix = identity) {
  let cursor = 0, command, previous, control, current = [0,0], start;
  const segments = [];
  const whitespace = () => { while (/\s/.test(source[cursor] ?? '')) cursor++; };
  function number(flag, commaAllowed) {
    whitespace();
    if (commaAllowed && source[cursor] === ',') { cursor++; whitespace(); }
    if (flag) {
      const digit = source[cursor++];
      if (digit === '0' || digit === '1') return Number(digit);
      throw new Error('Invalid SVG arc flag.');
    }
    numeric.lastIndex = cursor;
    const match = numeric.exec(source);
    if (!match || !Number.isFinite(Number(match[0]))) throw new Error('Malformed SVG path number.');
    cursor = numeric.lastIndex;
    return Number(match[0]);
  }
  while (cursor < source.length) {
    whitespace();
    if (cursor === source.length) break;
    const explicit = /^[A-Za-z]$/.test(source[cursor]);
    if (explicit) command = source[cursor++];
    const op = command?.toUpperCase();
    if (!Object.hasOwn(arity,op) || (!start && op !== 'M')) throw new Error('SVG path needs a valid command starting with M.');
    const args = Array.from({length:arity[op]},(_,i) => number(op==='A' && [3,4].includes(i),i>0 || !explicit));
    const point = (i) => command === op ? args.slice(i,i+2) : plus(current,args.slice(i,i+2));
    if (op === 'M') {
      current = start = point(0);
      segments.push(['M',...current]);
      command = command === 'M' ? 'L' : 'l';
    } else if (op === 'Z') {
      segments.push(['Z']); current = start; command = undefined;
    } else if (op === 'C' || op === 'S') {
      const a = op === 'C' ? point(0) : ['C','S'].includes(previous) ? minus(scale(current,2),control) : current;
      control = point(op==='C'?2:0);
      current = point(op==='C'?4:2);
      segments.push(['C',...a,...control,...current]);
    } else if (op === 'Q' || op === 'T') {
      control = op==='Q' ? point(0) : ['Q','T'].includes(previous) ? minus(scale(current,2),control) : current;
      const end = point(op==='Q'?2:0);
      segments.push(['C',...plus(current,scale(minus(control,current),2/3)),
        ...plus(end,scale(minus(control,end),2/3)),...end]);
      current = end;
    } else if (op === 'A') {
      const end = point(5);
      appendArc(segments,current,end,args,matrix);
      current = end;
    } else {
      const relative = command !== op;
      current = op==='L' ? point(0) : op==='H' ? [args[0]+(relative?current[0]:0),current[1]] :
        [current[0],args[0]+(relative?current[1]:0)];
      segments.push(['L',...current]);
    }
    previous = op;
  }
  if (!segments.some(([op]) => op === 'L' || op === 'C')) throw new Error('SVG path contains no drawable segment.');
  return segments;
}

const elements = new Set(['line','polyline','polygon','rect','circle','ellipse','path','g']);
const knownAttributes = new Set(['id','transform','display','fill','fill-rule','style','viewBox','version','width','height',
  'x','y','x1','x2','y1','y2','cx','cy','r','rx','ry','points','d']);
function svgNumber(item, key, fallback) {
  if (!item.hasAttribute(key) && fallback !== undefined) return fallback;
  const values = numbers(item.getAttribute(key) ?? '');
  if (values.length !== 1) throw new Error(`Invalid ${key}.`);
  return values[0];
}

function geometry(item, matrix) {
  const n = (key, fallback) => svgNumber(item,key,fallback);
  const shape = item.localName;
  if (shape === 'path') return {kind:'Path',segments:parsePath(item.getAttribute('d') ?? '', matrix)};
  if (shape === 'line') return {kind:'Line',points:[[n('x1',0),n('y1',0)],[n('x2',0),n('y2',0)]]};
  if (shape === 'polyline' || shape === 'polygon') {
    const values = numbers(item.getAttribute('points') ?? '');
    if (values.length % 2) throw new Error('Expected coordinate pairs.');
    return {kind:shape==='polyline'?'Polyline':'Polygon',
      points:Array.from({length:values.length/2},(_,i)=>values.slice(i*2,i*2+2))};
  }
  if (shape === 'rect') {
    const x=n('x',0), y=n('y',0), w=n('width'), h=n('height');
    if (w<=0 || h<=0) throw new Error('Rectangle dimensions must be positive.');
    const rx=Math.min(w/2,n('rx',n('ry',0))), ry=Math.min(h/2,n('ry',n('rx',0)));
    if (rx<0 || ry<0) throw new Error('Rectangle corner radii must be non-negative.');
    if (!rx || !ry) return {kind:'Polygon',points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]};
    return {kind:'Path',segments:parsePath(`M ${x+rx} ${y} H ${x+w-rx} A ${rx} ${ry} 0 0 1 ${x+w} ${y+ry}
      V ${y+h-ry} A ${rx} ${ry} 0 0 1 ${x+w-rx} ${y+h} H ${x+rx}
      A ${rx} ${ry} 0 0 1 ${x} ${y+h-ry} V ${y+ry} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`,matrix)};
  }
  const x=n('cx',0), y=n('cy',0), rx=n(shape==='circle'?'r':'rx'), ry=shape==='circle'?rx:n('ry');
  if (rx<=0 || ry<=0) throw new Error('Ellipse radii must be positive.');
  const [a,b,c,d] = matrix;
  const sx=Math.hypot(a,b), sy=Math.hypot(c,d);
  if (shape==='circle' && sx>0 && Math.abs(sx-sy)<1e-9 && Math.abs(a*c+b*d)<1e-9) {
    return {kind:'Circle',points:[[x,y]],radius:rx*sx};
  }
  return {kind:'Path',segments:parsePath(`M ${x+rx} ${y}
    A ${rx} ${ry} 0 0 1 ${x} ${y+ry} A ${rx} ${ry} 0 0 1 ${x-rx} ${y}
    A ${rx} ${ry} 0 0 1 ${x} ${y-ry} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`,matrix)};
}

function fillColour(input) {
  const name = input.toLowerCase().replaceAll(/\s/g,'');
  if (['black','#000','#000000','rgb(0,0,0)'].includes(name)) return 'black';
  if (['white','#fff','#ffffff','rgb(255,255,255)'].includes(name)) return 'white';
  if (name === 'none') return 'none';
  throw new Error(`Unsupported fill "${input}". Use black, white or none.`);
}

export const symbolId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);
export const metadataFields = ['id','name','category','referencePrefix','showsReference','defaultValue',
  'centeredValue','defaultPropertyJustification','paletteVisible','layoutControls'];
const metadata = (source) => Object.fromEntries(metadataFields.filter((key)=>Object.hasOwn(source,key)).map((key)=>[key,source[key]]));

export function readSvg(source) {
  if (/<!DOCTYPE/i.test(source)) throw new Error('SVG document type declarations are unsupported.');
  const parsed = new DOMParser().parseFromString(source,'image/svg+xml');
  const root = parsed.documentElement;
  if (root.localName!=='svg' || ![null,svgNamespace].includes(root.namespaceURI) ||
      parsed.getElementsByTagName('parsererror').length) throw new Error('Expected a well-formed SVG document.');
  const primitives = [], warnings = new Set();
  function walk(item, matrix, inherited, top = false) {
    const tag = item.localName;
    try {
      const styles = new Map((item.getAttribute('style') ?? '').split(';').filter(Boolean).map((declaration)=>{
        const [name,...parts] = declaration.split(':');
        return [name.trim().toLowerCase(),parts.join(':').trim()];
      }));
      const prop = (key) => styles.get(key) ?? item.getAttribute(key);
      if (prop('display')?.trim().toLowerCase() === 'none') return;
      if (!top && (!elements.has(tag) || ![null,svgNamespace].includes(item.namespaceURI))) {
        warnings.add(`Ignored <${tag}> and its contents.`); return;
      }
      for (const key of ['class','clip-path','mask','filter','marker-start','marker-mid','marker-end']) {
        if (item.hasAttribute(key) || styles.has(key)) warnings.add(`Ignored ${key}; referenced styling or clipping is omitted.`);
      }
      if ([...item.attributes].some((attr)=>!attr.namespaceURI && !knownAttributes.has(attr.name)) ||
          [...styles.keys()].some((key)=>!['display','fill','fill-rule'].includes(key))) {
        warnings.add('Some SVG attributes and styling were ignored. The editor supplies the stroke.');
      }
      const transform = multiply(matrix,parseTransform(item.getAttribute('transform') ?? ''));
      const style = { fill:prop('fill') ?? inherited.fill, rule:prop('fill-rule') ?? inherited.rule };
      if (style.fill.trim()==='inherit') style.fill=inherited.fill;
      if (style.rule.trim()==='inherit') style.rule=inherited.rule;
      if (top || tag==='g') {
        for (const child of item.children) walk(child,transform,style);
        return;
      }
      let shape = geometry(item,transform);
      const map = (p) => matrixPoint(transform,p);
      if (shape.points) shape.points=shape.points.map(map);
      else shape.segments=shape.segments.map(([op,...coords])=>[op,
        ...Array.from({length:coords.length/2},(_,i)=>map(coords.slice(i*2,i*2+2))).flat()]);
      if (!['Line','Polyline'].includes(shape.kind)) {
        const colour=fillColour(style.fill);
        if (colour!=='none') shape.filled=true;
        if (colour==='black') shape.fillColor='black';
      }
      const rule=style.rule.trim().toLowerCase();
      if (!['nonzero','evenodd'].includes(rule)) throw new Error('Invalid fill rule.');
      if (shape.kind==='Path' && rule==='evenodd') shape.fillRule=rule;
      primitives.push(shape);
    } catch (error) {
      throw new Error(`<${tag}>: ${error.message}`);
    }
  }
  walk(root,identity,{fill:'black',rule:'nonzero'},true);
  if (!primitives.length) throw new Error('No supported drawable SVG artwork.');
  return {primitives,warnings:[...warnings]};
}

export function convertSymbol(primitives, sidecar) {
  if (!symbolId(sidecar.id)) throw new Error('Enter a symbol ID using ASCII letters, numbers, dots, underscores or hyphens.');
  const {x,y} = sidecar.origin ?? {x:0,y:0};
  if (![x,y].every(Number.isFinite) || !Array.isArray(sidecar.terminals) ||
      !sidecar.terminals.every((pin)=>pin && Number.isFinite(pin.x) && Number.isFinite(pin.y) &&
        (pin.name===undefined || typeof pin.name==='string'))) {
    throw new Error('Enter a finite origin and terminal coordinates, with optional terminal names.');
  }
  const symbol = { ...metadata(sidecar), terminals:sidecar.terminals.map((pin,i)=>({
    name:pin.name ?? String(i+1),x:pin.x-x,y:pin.y-y,
  })), primitives:primitives.map((shape)=>{
    if (shape.points) return {...shape,points:shape.points.map(([a,b])=>[a-x,b-y])};
    return {...shape,segments:shape.segments.map(([op,...coords])=>[op,...coords.map((v,i)=>v-(i%2?y:x))])};
  }) };
  symbolIndex([symbol]);
  return symbol;
}

export function exportSymbol(symbol) {
  symbolIndex([symbol]);
  if (!symbolId(symbol.id)) throw new Error('The symbol ID is unsuitable for SVG filenames.');
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const include = ([x,y]) => {left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);};
  const shapes = symbol.primitives.map((p)=>{
    const fill=p.filled && !['Line','Polyline'].includes(p.kind) ? p.fillColor ?? 'white' : 'none';
    const attr=`fill="${fill}" stroke="black" stroke-width="1"`;
    p.points?.forEach(include);
    if (p.kind==='Path') {
      for (const [, ...coords] of p.segments) for (let i=0;i<coords.length;i+=2) include(coords.slice(i,i+2));
      return `<path ${attr} fill-rule="${p.fillRule ?? 'nonzero'}" d="${pathData(p.segments)}"/>`;
    }
    const [[x,y],end] = p.points;
    if(p.kind==='Line') return `<line ${attr} x1="${x}" y1="${y}" x2="${end[0]}" y2="${end[1]}"/>`;
    if(p.kind==='Circle') {
      include([x-p.radius,y-p.radius]);include([x+p.radius,y+p.radius]);
      return `<circle ${attr} cx="${x}" cy="${y}" r="${p.radius}"/>`;
    }
    return `<${p.kind.toLowerCase()} ${attr} points="${p.points.join(' ')}"/>`;
  });
  const sidecar = {...metadata(symbol),svg:`${symbol.id}.svg`,origin:{x:0,y:0},terminals:symbol.terminals};
  const svg = `<svg xmlns="${svgNamespace}" viewBox="${left-2} ${top-2} ${right-left+4} ${bottom-top+4}">\n${shapes.join('\n')}\n</svg>\n`;
  return {svg,sidecar};
}
