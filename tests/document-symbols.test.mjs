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
