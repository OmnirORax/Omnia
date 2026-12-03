import {useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import type {TextPalette} from '../properties/textPalette.ts';

/** Adapt the shared, screen-aligned scene fill to a DOM image consumer. */
export function createSpatialFillSource(publish:(image:string)=>void){
  const host=document.createElement('span');
  let subscription='',previous='';
  const observer=new MutationObserver(()=>{
    const image=host.style.getPropertyValue('--document-image-frame');
    if(image!==previous){previous=image;publish(image);}
  });
  observer.observe(host,{attributes:true,attributeFilter:['style']});
  return {
    update(palette?:TextPalette){
      if(palette?.debugPattern)palette=undefined;
      const base=palette&&(palette.centerImagePixels||palette.pixelMotifs
        ?{...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1}:palette);
      const key=base?JSON.stringify(base):'';
      if(key===subscription)return;
      subscription=key;
      useDocumentWallpaper(host,base,undefined,'spatial-fill');
    },
    stop(){
      observer.disconnect();
      useDocumentWallpaper(host);
    },
  };
}
