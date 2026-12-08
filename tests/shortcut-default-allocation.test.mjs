import test from 'node:test';import assert from 'node:assert/strict';
test('the free-key allocator reserves saved bindings belonging to unloaded shortcut catalogs',async()=>{const {createShortcutStore,assignAvailableDefault}=await import('../src/ui/shortcuts.ts'),definition={category:'Omnium',id:'test:allocator',defaultKey:'F6',scope:'application'},store=createShortcutStore();store.initialize({getItem:()=>JSON.stringify({Omnic:{unloaded:'F6'}}),setItem(){}});assert.equal(assignAvailableDefault(store,definition,['F6','F7'],[definition]),'F7');assert.equal(store.getSnapshot().Omnic.unloaded,'F6');});

test('Scene UI reserves U only if available, preserving existing bindings',async()=>{
 const {createShortcutStore,assignAvailableDefault}=await import('../src/ui/shortcuts.ts');
 const scene={category:'Omnium',id:'world:U',label:'Scene · UI',defaultKey:'U'};
 const other={category:'Omnium',id:'world:S',label:'Search',defaultKey:'S'};
 const catalog=[scene,other];
 const free=createShortcutStore();
 assert.equal(assignAvailableDefault(free,scene,['U'],catalog),'U');
 const busy=createShortcutStore();busy.initialize({getItem:()=>JSON.stringify({Omnium:{'world:S':'U'}}),setItem(){}});
 assert.equal(assignAvailableDefault(busy,scene,['U'],catalog),'');
 assert.equal(busy.get(other),'U');assert.equal(busy.get(scene),'');
 const custom=createShortcutStore();custom.initialize({getItem:()=>JSON.stringify({Omnium:{'world:U':'Shift+U'}}),setItem(){}});
 assert.equal(assignAvailableDefault(custom,scene,['U'],catalog),'Shift+U');
});
