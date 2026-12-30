import test from 'node:test';
import assert from 'node:assert/strict';
import {keepDocumentInViewport,resizeWindowGeometry,trackWindowViewport} from '../src/ui/windowViewport.ts';

test('pixel-sized panels grow with fullscreen and restore on exit',()=>{
 const before={left:0,top:0,width:1200,height:800},full={...before,height:1000};
 const panel={left:'0px',top:'0px',width:'300px',height:'800px'};
 const grown=resizeWindowGeometry(panel,before,full);
 assert.equal(grown.height,'1000px');
 assert.deepEqual(resizeWindowGeometry(grown,full,before),panel);
});
test('responsive CSS lengths remain responsive',()=>{
 const before={left:0,top:0,width:1200,height:800},full={...before,height:1000};
 const panel={left:'',top:'0px',width:'25vw',height:'100dvh'};
 assert.deepEqual(resizeWindowGeometry(panel,before,full),panel);
});
test('resize listener updates connected windows and is removed on disposal',()=>{
 const handlers=new Map();
 const oldWindow=globalThis.window,oldViewport=globalThis.visualViewport;
 globalThis.window={addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:(name,fn)=>{if(handlers.get(name)===fn)handlers.delete(name);}};
 globalThis.visualViewport={offsetLeft:0,offsetTop:0,width:1200,height:800};
 try{
  const root={isConnected:true,classList:{contains:()=>false},style:{left:'0px',top:'0px',width:'300px',height:'800px'}};
  const stop=trackWindowViewport(root);
  globalThis.visualViewport.height=1000;handlers.get('resize')();
  assert.equal(root.style.height,'1000px');
  globalThis.visualViewport.height=800;handlers.get('resize')();
  assert.equal(root.style.height,'800px');
  stop();assert.equal(handlers.has('resize'),false);
 }finally{globalThis.window=oldWindow;globalThis.visualViewport=oldViewport;}
});

test('revealing a clipped document preserves responsive dimensions that already fit',()=>{
 const root={
  style:{width:'33vw',height:'100dvh'},
  getBoundingClientRect:()=>({left:600,top:25,width:220,height:500}),
 };
 keepDocumentInViewport(root,{left:0,top:0,width:700,height:500});
 assert.deepEqual(root.style,{width:'33vw',height:'100dvh',left:'480px',right:'auto',top:'0px',bottom:'auto'});
});
