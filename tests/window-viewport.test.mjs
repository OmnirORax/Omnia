import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptWindowPixels} from '../src/ui/windowViewport.ts';
test('pixel geometry follows fullscreen viewport and reverses on exit',()=>{
 const a={left:0,top:0,width:1200,height:800},b={left:0,top:0,width:1200,height:1000};
 const initial={left:'600px',top:'400px',width:'600px',height:'400px'};
 const expanded=adaptWindowPixels(initial,a,b);
 assert.deepEqual(expanded,{left:'600px',top:'500px',width:'600px',height:'500px'});
 assert.deepEqual(adaptWindowPixels(expanded,b,a),initial);
});
test('responsive CSS dimensions remain responsive',()=>{
 const a={left:0,top:0,width:1200,height:800},b={...a,height:1000};
 assert.deepEqual(adaptWindowPixels({left:'',top:'0px',width:'25vw',height:'100dvh'},a,b),{left:'',top:'0px',width:'25vw',height:'100dvh'});
});
