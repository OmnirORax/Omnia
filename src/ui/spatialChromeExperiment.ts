import './spatialChromeExperiment.css';
import {createSpatialFillSource} from './spatialFillSource.ts';
import type {ResolvedPaint} from '../properties/visual.ts';

export function spatialChromeExperiment(root:HTMLElement,paint:()=>ResolvedPaint){
  if(!CSS.supports('background-clip','border-area, border-box')||
     !CSS.supports('background-image','-webkit-cross-fade(linear-gradient(transparent, transparent), linear-gradient(red, red), 50%)'))return;
  const options=new URLSearchParams(location.search);
  function manual(channel:string){
    const value=options.get(channel);
    return value&&/^#[\da-f]{6}$/i.test(value)?`linear-gradient(${value}, ${value})`:'';
  }
  const border=manual('spatial-border-manual'),button=manual('spatial-button-manual');
  // Panel history snapshots its inline style as geometry. Keep paint out of it.
  const paintRule=document.createElement('style');
  document.head.append(paintRule);
  root.dataset.spatialChrome='';
  function publish(image:string){
    paintRule.textContent=`[data-spatial-chrome]{--spatial-border-image:${border||image||'none'};--spatial-button-image:${button||image||'none'}}`;
    root.toggleAttribute('data-spatial-border',!!(border||image));
    root.toggleAttribute('data-spatial-button',!!(button||image));
  }
  const field=createSpatialFillSource(publish);
  publish('');
  function update(){field.update(border&&button?undefined:paint().palette);}
  update();
  return {update,stop(){
    field.stop();
    paintRule.remove();
    for(const name of ['data-spatial-chrome','data-spatial-border','data-spatial-button'])root.removeAttribute(name);
  }};
}
