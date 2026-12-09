import type * as T from 'three';
import {createWorldACGlow} from '../../src/world/acGlow.ts';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION} from '../../src/properties/uiEmission.ts';
export function graphAC(renderer:T.WebGLRenderer,mode:'exact'|'preview',spread=12){
 const driver=createWorldACGlow(renderer,mode);
 const palette={version:2 as const,mode:'text' as const,colors:['#ffffff'],uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,glow:{...DEFAULT_AC_GLOW,spread}}};
 const render=driver.render;
 return {...driver,render(r: T.WebGLRenderer,source:T.WebGLRenderTarget,base:T.WebGLRenderTarget,output:T.WebGLRenderTarget|null){driver.configure(palette,base.width,base.height);render(r,source,base,output);}};
}
