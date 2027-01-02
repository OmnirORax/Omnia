import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderTitles} from '../src/text/builderTitles.ts';

test('world captions track each pairing without changing node names',()=>{
  const titles=createBuilderTitles(),updates=[];
  titles.subscribe(ids=>updates.push(ids));
  titles.set('a','First');
  titles.set('a','First');
  titles.set('b','Other');
  assert.equal(titles.caption('a','Node'),'Node\nFirst');
  assert.equal(titles.caption('b',''),'Other');
  titles.set('a','Renamed');
  assert.equal(titles.caption('a','Node !'),'Node !\nRenamed');
  titles.set('a','');
  assert.equal(titles.caption('a','Node'),'Node');
  assert.deepEqual(updates,[['a'],['b'],['a'],['a']]);
  titles.clear();
  assert.equal(titles.caption('b','Node'),'Node');
  assert.deepEqual(updates.at(-1),['b']);
});

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('rename edits only the linked sidebar row and stops on navigation or lost confirmation',async()=>{
  const path='/g/project/c/one',location={origin:'https://chatgpt.com',pathname:path};
  let input,submitted=0,navigate=false,confirm=true;
  const visible={isConnected:true,getClientRects:()=>[{}],closest:()=>null};
  class Field {
    set value(text){this.text=text;}
    get value(){return this.text;}
    dispatchEvent(event){
      if(event.type==='input'&&navigate)location.pathname='/c/two';
      if(event.type==='keydown'){
        submitted++;
        if(confirm)row.textContent=this.value;
        this.isConnected=false;
      }
    }
  }
  const row={...visible,href:location.origin+'/c/one',textContent:'Old',querySelectorAll:()=>[],
    contains:node=>node===input,dispatchEvent(){input=Object.assign(new Field(),visible);}};
  const other={...row,href:location.origin+'/c/two',dispatchEvent(){assert.fail('wrong conversation');}};
  const document={title:'Old',getElementById:()=>null,querySelectorAll:selector=>
    selector.startsWith('nav a')?[other,row]:selector.startsWith('input')&&input?[input]:[]};
  const context={chrome:{runtime:{onMessage:{addListener(){}}}},document,location,URL,Event,
    MouseEvent:Event,KeyboardEvent:Event,getComputedStyle:()=>({}),HTMLInputElement:Field,setTimeout:fn=>fn()};
  const source=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
  runInNewContext(source.replace(/\}\)\(\);\s*$/,"sync={id:'link',path:location.pathname};globalThis.rename=renameChat;})();"),context);
  const request={binding:'link',path,title:'New'};
  await assert.rejects(context.rename({...request,binding:'stale'}),/changed/);
  await context.rename(request);
  assert.equal(row.textContent,'New');
  navigate=true;
  await assert.rejects(context.rename({...request,title:'Oops'}),/changed/);
  assert.equal(submitted,1);
  location.pathname=path;navigate=confirm=false;
  await assert.rejects(context.rename({...request,title:'Unconfirmed'}),/confirm/);
  assert.equal(row.textContent,'New');
});

test('matching chat and node names share one caption until independently renamed',()=>{
  const titles=createBuilderTitles();
  titles.set('a','Atlas');
  assert.equal(titles.caption('a','Atlas'),'Atlas');
  assert.equal(titles.title('a'),'Atlas');
  titles.set('a','Details');
  assert.equal(titles.caption('a','Atlas'),'Atlas\nDetails');
});

test('website edits require a confirmed title on the same saved conversation',async()=>{
  const path='/c/one',location={origin:'https://chatgpt.com',pathname:path},sent=[];
  const document={title:'Old',getElementById:()=>null,querySelectorAll:()=>[]};
  const context={chrome:{runtime:{onMessage:{addListener(){}},sendMessage:async msg=>sent.push(msg)}},location,document,URL,setTimeout:fn=>fn()};
  const source=readFileSync(new URL('../integrations/chatgpt-web/chatgpt-page.js',import.meta.url),'utf8');
  runInNewContext(source.replace(/\}\)\(\);\s*$/,"sync={id:'link',path:location.pathname};globalThis.edit=captureTitleEdit;})();"),context);
  const target={tagName:'INPUT',value:'New',matches:()=>true,closest:s=>s.startsWith('nav')?{}:null,isConnected:false};
  const event={type:'keydown',key:'Enter',isTrusted:true,target};
  await context.edit(event);
  const stale=context.edit(event);
  location.pathname='/c/two';document.title='New';
  await stale;
  assert.equal(sent.length,0);
  location.pathname=path;document.title='Old';
  const accepted=context.edit(event);document.title='New';await accepted;
  assert.deepEqual({...sent[0]},{type:'omnium-title-edited',binding:'link',path,title:'New'});
});
