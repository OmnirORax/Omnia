import test from 'node:test';
import assert from 'node:assert/strict';
import {createSceneImageFolder} from '../src/scene/imageFolder.ts';
function fixture(){
 let fullscreen=false,picks=0,reads=0,permission='granted',cancel=false;
 const file=name=>({kind:'file',name,getFile:async()=>{reads++;return new File(['image'],name);}});
 const directory={name:'Pictures',queryPermission:async()=>permission,async *values(){yield file('z.webp');yield file('a.PNG');yield file('ignore.txt');yield {kind:'directory',name:'nested.jpg'};}};
 const source=createSceneImageFolder({fullscreen:()=>fullscreen,picker:()=>async options=>{picks++;assert.deepEqual(options,{mode:'read'});if(cancel)throw new DOMException('Canceled','AbortError');return directory;}});
 return {source,fullscreen:value=>{fullscreen=value;},permission:value=>{permission=value;},cancel:()=>{cancel=true;},picks:()=>picks,reads:()=>reads};
}
test('choose a folder outside fullscreen, then select and read images without another native picker',async()=>{
 const f=fixture();assert.equal(await f.source.choose(),true);assert.equal(f.source.name,'Pictures');
 f.fullscreen(true);const files=await f.source.images();assert.deepEqual(files.map(file=>file.name),['a.PNG','z.webp']);
 assert.equal(f.reads(),0);assert.equal((await files[1].getFile()).name,'z.webp');assert.equal((await files[0].getFile()).name,'a.PNG');
 assert.equal(f.picks(),1);assert.equal(f.reads(),2);
});
test('fullscreen never opens a native folder picker, including without a folder grant',async()=>{
 const f=fixture();f.fullscreen(true);await assert.rejects(f.source.choose(),/before entering fullscreen/);await assert.rejects(f.source.images(),/before entering fullscreen/);assert.equal(f.picks(),0);
});
test('cancel keeps the prior folder and expired permissions fail without prompting',async()=>{
 const f=fixture();await f.source.choose();f.cancel();assert.equal(await f.source.choose(),false);assert.equal(f.source.name,'Pictures');
 f.fullscreen(true);f.permission('prompt');await assert.rejects(f.source.images(),/access expired/);assert.equal(f.picks(),2);assert.equal(f.reads(),0);
});
