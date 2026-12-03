import {useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import type {TextPalette} from '../properties/textPalette.ts';

/** Adapt the shared, screen-aligned scene fill to a DOM image consumer. */
export function createSpatialFillSource(publish:(image:string,glow:string)=>void){
  const host=document.createElement('span');
  let subscription='',previous='',previousGlow='';
  const observer=new MutationObserver(()=>{
    const image=host.style.getPropertyValue('--document-image-frame');
    const glow=host.style.getPropertyValue('--document-image-glow');
    if(image!==previous||glow!==previousGlow){previous=image;previousGlow=glow;publish(image,glow);}
  });
  observer.observe(host,{attributes:true,attributeFilter:['style']});
  return {
    update(palette?:TextPalette,glow=false){
      if(palette?.debugPattern)palette=undefined;
      const base=palette&&(palette.centerImagePixels||palette.pixelMotifs
        ?{...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1}:palette);
      const key=base?JSON.stringify([base,glow]):'';
      if(key===subscription)return;
      subscription=key;
      useDocumentWallpaper(host,base,undefined,glow?'spatial-glow':'spatial-fill');
    },
    stop(){
      observer.disconnect();
      useDocumentWallpaper(host);
    },
  };
}
