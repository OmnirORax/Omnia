import type {RipplePreset,RippleShape,RefractionMotion} from './rippleSettings.ts';
export const RIPPLE_INSTANCE_STRIDE=9,RIPPLE_MAX_WAVES=5;
const end=(shape:RippleShape)=>shape.life+(shape.waves-1)*shape.wavelength/shape.speed;
export function rippleLifetime(p:RipplePreset,ref:RippleShape,emission=true,refraction=true){
 return Math.max(p.emission&&emission?end(p):0,p.refraction&&refraction?end(ref):0);
}
/** Pack a common band when emission and refraction overlap, otherwise two narrow bands.
 * Both bands carry their companion's parameters so overlapping fragments compose as before. */
export function writeRippleBands(data:Float32Array,offset:number,x:number,y:number,kind:number,age:number,power:number,p:RipplePreset,ref:RippleShape,refractionPower=power){
 const emitExtent=p.width*.5+p.spread+2,refExtent=ref.width*.5+2;
 const count=Math.max(p.emission&&power>0?p.waves:0,p.refraction&&refractionPower>0?ref.waves:0);
 for(let wave=0;wave<count;wave++){
  const ea=age-wave*p.wavelength/p.speed,ra=age-wave*ref.wavelength/ref.speed;
  const ef=p.emission&&wave<p.waves&&ea>=0&&ea<p.life?(1-ea/p.life)**p.dissipation*power:0;
  const rf=p.refraction&&wave<ref.waves&&ra>=0&&ra<ref.life?(1-ra/ref.life)**ref.dissipation*refractionPower:0;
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


export type RippleMovementCarry={emission:number;refraction:number};
/** A parameter edit resets only the affected movement stream. The shared
 * pointer sample remains valid unless movement as a whole starts/stops. */
export function resetEditedRippleCarry(previous:RipplePreset,next:RipplePreset,previousRef:RefractionMotion,nextRef:RefractionMotion,carry:RippleMovementCarry){
 if(previous.spacing!==next.spacing||previous.emission!==next.emission)carry.emission=0;
 if(previousRef.spacing!==nextRef.spacing||previous.refraction!==next.refraction)carry.refraction=0;
 if(next.refractionConfig?.mode!=='independent'&&next.emission&&next.refraction){
  // Relinking or reenabling a companion restores one sampling phase.
  if(previous.emission||!previous.refraction)carry.refraction=carry.emission;
  else carry.emission=carry.refraction;
 }
 return previous.enabled!==next.enabled;
}

/** Generate each effect's movement marks, merging coincident marks so the
 * linked path keeps one event and independent powers still compose together. */
export function sampleRippleMovement(distance:number,speed:number,p:RipplePreset,ref:RefractionMotion,carry:RippleMovementCarry,cap:number,add:(offset:number,emissionPower:number,refractionPower:number)=>void){
 const power=(velocity:number)=>1-velocity+velocity*Math.min(1.4,.35+speed/800);
 const emissionPower=p.emission?power(p.velocity):0,refractionPower=p.refraction?power(ref.velocity):0;
 const first=(spacing:number,previous:number)=>{
  const start=spacing-previous;
  return start+Math.max(0,Math.floor((distance-start)/spacing)-cap+1)*spacing;
 };
 let e=p.emission?first(p.spacing,carry.emission):Infinity,r=p.refraction?first(ref.spacing,carry.refraction):Infinity;
 while(Math.min(e,r)<=distance){
  const at=Math.min(e,r),emission=Math.abs(at-e)<1e-8,refraction=Math.abs(at-r)<1e-8;
  add(at,emission?emissionPower:0,refraction?refractionPower:0);
  if(emission)e+=p.spacing;
  if(refraction)r+=ref.spacing;
 }
 if(p.emission)carry.emission=(carry.emission+distance)%p.spacing;
 if(p.refraction)carry.refraction=(carry.refraction+distance)%ref.spacing;
}
