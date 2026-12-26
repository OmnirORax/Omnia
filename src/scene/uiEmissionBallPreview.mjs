import {acTextAccumulationScale} from './uiEmissionPropagationMath.mjs';
import {linear,srgb,response} from './bloomLabDot.mjs';
import {acEmissionResponse,acEmissionLayer,limitACEmissionColor} from '../text/uiEmissionACComposite.ts';
import {makeTextKernel,diskKernelSampler} from './bloomLabTextMath.mjs';
import {uiBackgroundPeak,DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,acHueRGB,acRawHueStrength,acRotateHueRGB,acHueShift,resolveACGlow,acCoreMode,acCoreRadiance,acCoreHighlight,acNearTextRadius,resolveUiEmissionBackground} from '../properties/uiEmission.ts';

// Use the text lab's reference blue and 20px disk. A fixed neutral
// reference backdrop is used only for the explicit local backdrop effect.
// The emitted pixels are independent of it.
// The two ends of a row share the same scale; only the selected value varies.
export const PREVIEW_SIZE=49;
const DIAMETER=20,BLUE=[0,102/255,1],BACKGROUND=linear(32/255);
export function endpointSettings(settings,override){
 return {...settings,...override,glow:resolveACGlow({...settings.glow,...override.glow})};
}
// Stable endpoints are real renders of fixed reference settings, not
// frozen screenshots or a second color model. Use the dot lab's 80px
// demonstration spread and +3-stop highlight example when needed.
export function stableEndpointBase(overrides){
 const key=Object.keys(overrides[0]?.glow??{})[0];
 const glow={...DEFAULT_AC_GLOW,highlight:1};
 // Wide examples reveal the radial shape; use the normal 20px lab
 // spread for intensity and pale so a dim endpoint is not a tiny speck.
 if(key==='distribution'||key==='highlight'){glow.spread=80;glow.stops=3;}
 if(key==='uniform')glow.stops=-4;
 return {...DEFAULT_UI_EMISSION,glow};
}
// User-authored reference snapshots, promoted from the archetype editor.
// These are icon configurations, not the numerical limits of the sliders.
const reference=(delta={},glow={},diameter=72)=>({
 enabled:true,backgroundMode:'global',backgroundBrightness:1,backgroundOffset:0,
 fillGain:1.08,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:.98,
 ...delta,glow:{propagation:'joint',stops:-4,uniform:0,spread:180,distribution:-1,highlight:0,cap:false,sharp:true,coreLock:true,...glow},diameter,
});
const minimum=reference();
export const DEFAULT_EMITTER_ENDPOINTS={
 stops:[minimum,reference({},{stops:18,uniform:8,spread:20})],
 uniform:[minimum,reference({},{uniform:8})],
 spread:[reference({fillGain:2,saturation:2},{uniform:3.75,spread:20},10),reference({fillGain:2,saturation:2},{uniform:3.75},11)],
 distribution:[minimum,reference({},{distribution:1})],
 highlight:[minimum,reference({},{highlight:1})],
};
function fixedEndpoint(row,i){
 if(row.customEndpoints?.[i])return row.customEndpoints[i];
 if(row.reference)return;
 const key=Object.keys(row.overrides[0]?.glow??row.overrides[0]??{})[0];
 return DEFAULT_EMITTER_ENDPOINTS[key]?.[i];
}
export function previewRowSettings(settings,row,live){
 const base=row.current||live?settings:row.reference??stableEndpointBase(row.overrides);
 return row.overrides.map((p,i)=>{const fixed=!live&&!row.current&&fixedEndpoint(row,i);return fixed?{...fixed,glow:resolveACGlow(fixed.glow)}:endpointSettings(base,p);});
}
function baseRGB(s){
 const hi=Math.max(...BLUE),lo=Math.min(...BLUE);
 const rgb=BLUE.map(v=>s.saturation<=1?hi+(v-hi)*s.saturation:v+((v-lo)*hi/(hi-lo)-v)*(s.saturation-1));
 const ink=rgb.map(linear),p=Math.max(...ink);
 const peak=Math.min(1,Math.max(0,p*s.fillGain+s.fillOffset));
 const fill=p?ink.map(v=>v*peak/p):[peak,peak,peak];
 return fill;
}
export function sourceRGB(s){const fill=baseRGB(s),shift=acHueShift(s.glow),strength=acRawHueStrength(s.glow);return strength||shift?acRotateHueRGB(acHueRGB(fill.map(srgb),strength),shift).map(linear):fill;}
export function previewEndpointKey(s,extent,size=PREVIEW_SIZE){
 const g=s.glow;
 return JSON.stringify([size,extent,s.diameter??DIAMETER,g.spread,g.distribution,g.stops,g.uniform,g.highlight,g.textAccumulationLimit??null,g.colorLimit?.enabled?g.colorLimit:null,g.sourceMode??'rgb',acRawHueStrength(g),acHueShift(g),s.fillGain,s.fillOffset,s.paleAmount,s.saturation,s.backgroundMode,s.backgroundBrightness,s.backgroundOffset,s.nearTextBrightness,acNearTextRadius(s),g.sharp&&g.coreProtected?{locked:g.coreLock,...acCoreRadiance(g),highlight:acCoreHighlight(g)}:g.sharp&&acCoreMode(g)==='independent'?acCoreRadiance(g):null]);
}
// Same signed-over compositing rule as AC glyphs, encoded as straight
// alpha for Canvas2D. No light means no painted background.
export function emissionOverlay(base,lit){
 let alpha=0;
 for(const v of lit){
  const d=v-base;
  alpha=Math.max(alpha,d>0?(base<1?d/(1-base):0):d<0?(base>0?-d/base:0):0);
 }
 alpha=Math.min(1,alpha);
 if(!alpha)return [0,0,0,0];
 return [...lit.map(v=>255*Math.max(0,Math.min(1,(v-base*(1-alpha))/alpha))),255*alpha];
}
export function createEmissionBallRenderer(){
 // Retain only the kernels actually used by the latest group of endpoints.
 // Geometry is sampled at thumbnail resolution, never convolved at full
 // screen resolution or read back from the document renderer.
 let prior=new Map(),next=new Map();
 function geometry(spread,bias,extent,size,diameter){
  const key=JSON.stringify([spread,bias,extent,size,diameter]);
  let field=next.get(key)??prior.get(key);
  if(!field){
   const {at}=diskKernelSampler(makeTextKernel(spread,bias),diameter);
   const half=(size-1)/2,scale=extent/half;
   field=new Float32Array(size*size);
   // Bilinear reconstruction of the very same discrete disk convolution.
   // Reflection means only one octant of the thumbnail is evaluated.
   const set=(x,y,v)=>{
    for(const [a,b] of [[x,y],[y,x]])for(const sx of [-1,1])for(const sy of [-1,1])field[(half+sy*b)*size+half+sx*a]=v;
   };
   for(let y=0;y<=half;y++)for(let x=y;x<=half;x++){
    const u=x*scale,v=y*scale,i=Math.floor(u),j=Math.floor(v),fx=u-i,fy=v-j;
    set(x,y,(at(i,j)*(1-fx)+at(i+1,j)*fx)*(1-fy)+(at(i,j+1)*(1-fx)+at(i+1,j+1)*fx)*fy);
   }
  }
  next.set(key,field);return field;
 }
 let rendered=new Map();
 return function render(settings,rows,live=true){
  next=new Map();const images=[],used=new Map();
  for(const row of rows){
   const ends=previewRowSettings(settings,row,live),size=row.size??PREVIEW_SIZE;
   const commonSpread=Math.max(...ends.map(s=>s.glow.spread));
   const stableSpread=!live&&!row.current&&Object.hasOwn(row.overrides[0]?.glow??{},'spread');
   for(let i=0;i<ends.length;i++){
    const s=ends[i];
    // Stable spread icons show the solid core versus a wide halo. Frame
    // them individually, but keep the default spread as the minimum view
    // extent so the solid core still looks smaller. Live endpoints retain
    // a common physical scale, and the current ball frames its own halo.
    const custom=!live&&!row.current&&fixedEndpoint(row,i);
    const diameter=s.diameter??DIAMETER;
    const extent=Math.max(DEFAULT_AC_GLOW.spread,stableSpread||custom?s.glow.spread:commonSpread)+diameter/2+1;
    const key=previewEndpointKey(s,extent,size),id=row.id+':'+i;
    let pixels=used.get(key)??rendered.get(key);
    if(!pixels){
     const g=s.glow,field=geometry(g.spread,g.distribution,extent,size,diameter),rgb=sourceRGB(s),p=Math.max(...rgb),gain=2**g.stops;
     const light=rgb.map(v=>gain*v+g.uniform*(p?v/p:1));
     const startingColor=g.colorLimit?.enabled?acEmissionResponse(light,g.highlight).map(srgb):null;
     const accumulationScale=acTextAccumulationScale(g.spread,g.distribution,g.textAccumulationLimit);
     const background=resolveUiEmissionBackground(s),local=(background.nearTextBrightness??1)<1;
     const bg=uiBackgroundPeak(BACKGROUND,background.backgroundBrightness,0,false),compressed=uiBackgroundPeak(bg,background.nearTextBrightness??1,0,true);
     pixels=new Uint8ClampedArray(size*size*4);
     const base=srgb(bg);
     // Restrict paling to the source disk, preserving the original halo.
     const independent=g.sharp&&(acCoreMode(g)==='independent'||!!g.coreProtected);
     const core=independent||s.paleAmount>0?geometry(0,0,extent,size,diameter):null;
     let coreRGB;
     if(independent){
      const fill=baseRGB(s),peak=Math.max(...fill),{gain,uniform}=acCoreRadiance(g);
      const source=fill.map(v=>gain*v+uniform*(peak?v/peak:1));
      coreRGB=(g.coreLock?fill:response(...source,acCoreHighlight(g))).map(v=>linear(srgb(v)*(1-s.paleAmount)+s.paleAmount));
     }
     for(let j=0;j<field.length;j++){
      const coverage=core?Math.min(1,core[j]):0;
      const a=coverage*s.paleAmount;
      const weight=g.textAccumulationLimit==null?field[j]:Math.min(field[j]*accumulationScale,g.textAccumulationLimit);
      const emitting=weight&&(light[0]||light[1]||light[2]);
      const radius=acNearTextRadius(s),scale=2*extent/size;
      const distance=Math.hypot((j%size+.5)*scale-extent,(Math.floor(j/size)+.5)*scale-extent)-diameter/2;
      const localCoverage=local&&radius>0?Math.max(0,Math.min(1,(radius-distance)/scale+.5)):0;
      if(!emitting&&!a&&!(independent&&coverage)&&!localCoverage)continue;
      const localBg=bg+(compressed-bg)*localCoverage;
      let c=emitting?acEmissionResponse([weight*light[0],weight*light[1],weight*light[2]],g.highlight).map(srgb):[0,0,0];
      if(startingColor)c=limitACEmissionColor(c,startingColor,g.colorLimit);
      if(independent&&coverage>0)c=c.map((v,i)=>srgb(linear(v)*(1-coverage)+coreRGB[i]*coverage));
      else if(a>0)c=c.map(v=>v+(1-v)*a);
      const layer=acEmissionLayer(c,independent?coverage:a);
      if(localCoverage>0){
       const behind=emissionOverlay(base,[srgb(localBg),srgb(localBg),srgb(localBg)]);
       const remaining=(1-layer[3])*behind[3]/255;
       for(let i=0;i<3;i++)layer[i]+=behind[i]/255*remaining;
       layer[3]+=remaining;
      }
      const alpha=layer[3];
      if(alpha>0)pixels.set([255*layer[0]/alpha,255*layer[1]/alpha,255*layer[2]/alpha,255*alpha],4*j);
     }
    }else{
     // Reuse cached geometry on a composition-only update as well.
     geometry(s.glow.spread,s.glow.distribution,extent,size,diameter);
     if(s.paleAmount>0||s.glow.sharp&&(acCoreMode(s.glow)==='independent'||!!s.glow.coreProtected))geometry(0,0,extent,size,diameter);
    }
    used.set(key,pixels);images.push({id,key,pixels});
   }
  }
  prior=next;rendered=used;return images;
 };
}
