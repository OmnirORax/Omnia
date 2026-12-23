import type {RipplePreset,RippleShape} from './rippleSettings.ts';
export const RIPPLE_INSTANCE_STRIDE=9,RIPPLE_MAX_WAVES=5;
const end=(shape:RippleShape)=>shape.life+(shape.waves-1)*shape.wavelength/shape.speed;
export function rippleLifetime(p:RipplePreset,ref:RippleShape){
 return Math.max(p.emission?end(p):0,p.refraction?end(ref):0);
}
/** Pack a common band when emission and refraction overlap, otherwise two narrow bands.
 * Both bands carry their companion's parameters so overlapping fragments compose as before. */
export function writeRippleBands(data:Float32Array,offset:number,x:number,y:number,kind:number,age:number,power:number,p:RipplePreset,ref:RippleShape){
 const emitExtent=p.width*.5+p.spread+2,refExtent=ref.width*.5+2;
 const count=Math.max(p.emission?p.waves:0,p.refraction?ref.waves:0);
 for(let wave=0;wave<count;wave++){
  const ea=age-wave*p.wavelength/p.speed,ra=age-wave*ref.wavelength/ref.speed;
  const ef=p.emission&&wave<p.waves&&ea>=0&&ea<p.life?(1-ea/p.life)**p.dissipation*power:0;
  const rf=p.refraction&&wave<ref.waves&&ra>=0&&ra<ref.life?(1-ra/ref.life)**ref.dissipation*power:0;
  if(!ef&&!rf)continue;
  const er=ef?ea*p.speed:0,rr=rf?ra*ref.speed:0,el=Math.max(0,er-emitExtent),eh=er+emitExtent,rl=Math.max(0,rr-refExtent),rh=rr+refExtent;
  if(ef&&rf&&el<=rh&&rl<=eh){
   data[offset++]=x;data[offset++]=y;data[offset++]=er;data[offset++]=ef;data[offset++]=rr;data[offset++]=rf;data[offset++]=Math.min(el,rl);data[offset++]=Math.max(eh,rh);data[offset++]=kind;
  }else{
   if(ef){data[offset++]=x;data[offset++]=y;data[offset++]=er;data[offset++]=ef;data[offset++]=rr;data[offset++]=rf;data[offset++]=el;data[offset++]=eh;data[offset++]=kind;}
   if(rf){data[offset++]=x;data[offset++]=y;data[offset++]=er;data[offset++]=ef;data[offset++]=rr;data[offset++]=rf;data[offset++]=rl;data[offset++]=rh;data[offset++]=kind;}
  }
 }
 return offset;
}
