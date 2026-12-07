import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
import {createStore} from '../src/core/store.ts';
import {captureAutoColorPreset,readLegacyAutoColorPresets,recoverAutoColorPresets,encodeAutoColorPresets,importAutoColorPresets} from '../src/scene/autoColorPresets.ts';
import {validAutoColorPresets} from '../src/scene/autoColorPresetData.ts';

test('named auto-color presets survive workspace serialization and replacement',()=>{
 const world=emptyWorld(),preset=captureAutoColorPreset(world,undefined,'image','Neon');
 recoverAutoColorPresets(world,{image:[preset]});
 const restored=checkedWorld(JSON.parse(JSON.stringify(world)));
 const store=createStore({getItem:()=>null,setItem(){}});
 store.replace(restored);
 assert.deepEqual(store.world.scene.autoColorPresets,restored.scene.autoColorPresets);
 assert.equal(store.world.scene.autoColorPresets.image[0].name,'Neon');
 assert.equal(validAutoColorPresets({image:[preset,preset]}),false);
 assert.throws(()=>checkedWorld({...restored,scene:{...restored.scene,autoColorPresets:{image:[{}]}}}),/Invalid auto-color presets/);
});

test('legacy recovery preserves both same-name versions, is idempotent and keeps current paint',()=>{
 const world=emptyWorld(),first=captureAutoColorPreset(world,undefined,'image','Neon');
 const second={...first,paint:{...first.paint,fontSize:20}};
 const legacy=readLegacyAutoColorPresets({getItem:key=>key==='omnia.autoColorPresets.image'?JSON.stringify([second]):null});
 recoverAutoColorPresets(world,{image:[first]});
 const appearance=structuredClone(world.appearance);
 recoverAutoColorPresets(world,legacy);recoverAutoColorPresets(world,legacy);
 assert.deepEqual(world.scene.autoColorPresets.image.map(p=>p.name),['Neon','Neon (recovered)']);
 assert.equal(world.scene.autoColorPresets.image[1].paint.fontSize,20);
 assert.deepEqual(world.appearance,appearance);
 assert.throws(()=>readLegacyAutoColorPresets({getItem:()=>'{broken'}));
});

test('preset-only transfer reads legacy browser data and preserves unrelated workspace state',()=>{
 const source=emptyWorld(),target=emptyWorld();
 const preset=captureAutoColorPreset(source,undefined,'image','Neon');
 const payload=encodeAutoColorPresets(source,'image',{getItem:key=>key==='omnia.autoColorPresets.image'?JSON.stringify([preset]):null});
 target.scene.prompt='Independent target';
 const before=structuredClone(target);
 importAutoColorPresets(target,'image',payload);
 assert.equal(target.scene.autoColorPresets.image[0].name,'Neon');
 const {autoColorPresets,...scene}=target.scene;
 assert.deepEqual({...target,scene},before);
 assert.throws(()=>importAutoColorPresets(target,'image-v4',payload),/Incompatible/);
});
