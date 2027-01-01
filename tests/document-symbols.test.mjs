import test from 'node:test';
import assert from 'node:assert/strict';
import {visitDocumentSymbols} from '../src/ui/spatialPaintDiscovery.ts';

test('role and nested action SVGs share discovery on mount, feedback swap and removal',t=>{
 class Element {
  constructor(attrs={},...children){this.attrs=attrs;this.children=children;}
  hasAttribute(key){return Object.hasOwn(this.attrs,key);}
  getAttribute(key){return this.attrs[key]??null;}
  matches(){return false;}
 }
 class SVG extends Element {}
 const original={Element:globalThis.Element,SVGSVGElement:globalThis.SVGSVGElement};
 Object.assign(globalThis,{Element,SVGSVGElement:SVG});
 t.after(()=>{for(const [key,value] of Object.entries(original))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
 const owner={'data-ui-paint-owner':'document'},role=new SVG(),icons=[new SVG(),new SVG(),new SVG()];
 const actions=icons.map(svg=>new Element({...owner,disabled:''},svg));
 const header=new Element({},role,new Element({},...actions));
 const root=new Element(owner,header,...['data-ui-paint-owner','data-spatial-exclude','data-spatial-presentation'].map(key=>new Element({[key]:''},new SVG())));
 const collect=node=>{const found=[];visitDocumentSymbols(node,svg=>found.push(svg));return found;};
 assert.deepEqual(collect(root),[role,...icons]);
 assert.deepEqual(collect(header),[role,...icons]);
 const feedback=new SVG(),old=actions[1].children.splice(0,1,feedback)[0];
 assert.equal(collect(old)[0],icons[1]);
 assert.equal(collect(feedback)[0],feedback);
 assert.equal(collect(root)[2],feedback);
 assert.deepEqual(collect({nodeType:3}),[]);
});

import {createPathIcon,pathIconCoverage} from '../src/ui/pathIcon.ts';
import {builderIconPath} from '../src/text/builderIcon.ts';

test('role and action paths paint on first read and reuse geometry across feedback and remounts',t=>{
 const saved={document:globalThis.document,Path2D:globalThis.Path2D};
 t.after(()=>{for(const [key,value] of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
 globalThis.document={createElementNS:()=>({style:{},children:[],append(node){this.children.push(node)},setAttribute(k,v){this[k]=v}})};
 const compiled=[],painted=[];
 globalThis.Path2D=class{constructor(d){this.d=d;compiled.push(d)}};
 const ctx={save(){},restore(){},translate(){},scale(){},beginPath(){},rect(){},clip(){},stroke(p){painted.push(['stroke',p.d])},fill(p){painted.push(['fill',p.d])}};
 const arrow=['M21 16A10 10 0 0 0 5 5','M4 1V7H10Z'],ok=['M5 12l4 4L19 6'];
 for(const paths of [[builderIconPath],arrow,ok,arrow]){
  const svg=createPathIcon(paths,paths===arrow);
  assert.deepEqual(svg.children.map(node=>node.d),paths);
  pathIconCoverage(svg)(ctx,10,20,18,18);
 }
 assert.deepEqual(compiled,[builderIconPath,...arrow,...ok]);
 assert.deepEqual(painted.map(([mode])=>mode),['stroke','stroke','fill','stroke','stroke','fill']);
 assert.equal(pathIconCoverage(createPathIcon(arrow,true,false)),undefined);
});
