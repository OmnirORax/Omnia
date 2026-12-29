import test from 'node:test';
import assert from 'node:assert/strict';
import {directionalTarget,routeUIArrowKey} from '../src/ui/arrowNavigation.ts';
const rect=(left,top,width=100,height=20)=>({left,right:left+width,top,bottom:top+height});
test('up and down follow the same image action column, while left and right reach adjacent row actions',()=>{
 const current=rect(0,30),choices=[
  {target:'previous image',rect:rect(0,0)},
  {target:'next image',rect:rect(0,60)},
  {target:'download',rect:rect(105,30,20)},
  {target:'delete below',rect:rect(130,55,20)},
 ];
 assert.equal(directionalTarget(current,choices,'ArrowUp'),'previous image');
 assert.equal(directionalTarget(current,choices,'ArrowDown'),'next image');
 assert.equal(directionalTarget(current,choices,'ArrowRight'),'download');
 assert.equal(directionalTarget(current,choices,'ArrowLeft'),undefined);
});
test('UI arrows focus and reveal a target and consume the press without activating it',()=>{
 const calls=[];const event={key:'ArrowDown',preventDefault:()=>calls.push('prevent'),stopImmediatePropagation:()=>calls.push('stop')};
 const target={focus:options=>calls.push(['focus',options]),scrollIntoView:options=>calls.push(['scroll',options]),matches:()=>false,click:()=>assert.fail('ordinary controls must not be activated')};
 assert.equal(routeUIArrowKey(event,()=>({current:rect(0,0),choices:[{target,rect:rect(0,30)}]})),true);
 assert.deepEqual(calls,['prevent','stop',['focus',{preventScroll:true}],['scroll',{block:'nearest',inline:'nearest'}]]);
});
test('vertical arrows immediately apply an image, but horizontal arrows only focus it',()=>{
 const calls=[],target={focus:()=>calls.push('focus'),scrollIntoView:()=>calls.push('scroll'),matches:selector=>selector==='[data-scene-image-action="apply"]',click:()=>calls.push('apply')};
 const resolve=()=>({current:rect(0,0),choices:[{target,rect:rect(120,30)}]});
 for(const key of ['ArrowDown','ArrowRight'])assert.equal(routeUIArrowKey({key,preventDefault(){},stopImmediatePropagation(){}},resolve),true);
 assert.deepEqual(calls,['focus','scroll','apply','focus','scroll']);
});
test('list boundary still owns the arrow, but native or world input and modified arrows are untouched',()=>{
 let consumed=0,resolved=0;
 const key=(extra={})=>({key:'ArrowDown',preventDefault:()=>consumed++,stopImmediatePropagation:()=>consumed++,...extra});
 const list=()=>{resolved++;return {current:rect(0,30),choices:[{target:{},rect:rect(0,0)}]};};
 assert.equal(routeUIArrowKey(key(),list),true);assert.equal(consumed,2);
 for(const extra of [{ctrlKey:true},{metaKey:true},{altKey:true},{shiftKey:true},{isComposing:true},{key:'Enter'},{defaultPrevented:true}])assert.equal(routeUIArrowKey(key(extra),list),false);
 assert.equal(resolved,1);assert.equal(routeUIArrowKey(key(),()=>undefined),false);assert.equal(consumed,2);
});
