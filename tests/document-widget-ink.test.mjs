import test from 'node:test';
import assert from 'node:assert/strict';
import {widgetDisplayText} from '../src/text/responseWidgets.ts';
import {createDocumentPixelPainter} from '../src/text/imagePixelPresentation.ts';

test('widget ink tracks the displayed slider value and yields to native editors',()=>{
 const field={type:'button',value:'1.00',placeholder:'Type here',matches:()=>true};
 assert.equal(widgetDisplayText(field),'1.00');
 field.value='1.25';
 assert.equal(widgetDisplayText(field),'1.25');
 field.type='text';
 assert.equal(widgetDisplayText(field),'');
 field.matches=()=>false;
 assert.equal(widgetDisplayText(field),'1.25');
 field.type='password';
 assert.equal(widgetDisplayText(field),'');
 field.value='';
 assert.equal(widgetDisplayText(field),'Type here');
 field.type='date';
 assert.equal(widgetDisplayText(field),'');
});

test('measure exact widget text ranges alongside prose and omit clipped controls',()=>{
 const rect={left:0,top:0,width:40,height:18};
 const element=name=>({classList:{contains:c=>c===name},getClientRects:()=>[rect],getBoundingClientRect:()=>rect,
  clientWidth:40,scrollWidth:40,clientHeight:18,scrollHeight:18});
 const prose=element(''),mirror=element('document-value-ink'),dropdown=element('omnium-dropdown-value');
 mirror.parentElement=element('');
 const painter=createDocumentPixelPainter(),view={contentDOM:{getBoundingClientRect:()=>rect,
  querySelectorAll:selector=>selector==='.cm-image-palette'?[prose,mirror,dropdown]:[]}};
 assert.deepEqual(painter.read(view).runs.map(run=>run.wrapped),[false,true,true]);
 mirror.parentElement.scrollHeight=36;dropdown.scrollWidth=80;
 assert.deepEqual(painter.read(view).runs.map(run=>run.element),[prose]);
});

test('date ink respects the browser locale and keeps the selected calendar day',()=>{
 const date=new Date('2027-01-02T00:00:00Z'),field={type:'date',valueAsDate:date,matches:()=>false};
 assert.equal(widgetDisplayText(field),date.toLocaleDateString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}));
 field.matches=()=>true;
 assert.equal(widgetDisplayText(field),'');
});
