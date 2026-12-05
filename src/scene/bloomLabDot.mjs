// Single point-source benchmark. Continuous Gaussian approximation to the
// five-level Three.js UnrealBloomPass; variance adds across consecutive mips.
// Source: https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/UnrealBloomPass.js
// This is not a pixel-exact port of the GPU pass (no downsample or truncation).
const factors=[1,.8,.6,.4,.2];
const sigmas=[];let variance=0;
for(let i=0;i<5;i++){variance+=((6+4*i)/3*2**(i+1))**2;sigmas.push(Math.sqrt(variance));}
export function srgb(v){return v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;}
export function linear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
// One radial profile, not three unrelated distributions. The reference
// Gaussian mixture supplies the shape, normalized to unit peak radiance.
// Positive bias mirrors the interior radius, not area, and the magnitude
// controls contrast. Zero is flat before the common boundary taper. Intensity is peak radiance,
// not conserved integrated power; changing area or bias may change power.
const ratios=sigmas.map(v=>v/sigmas[4]);
const amplitudes=ratios.map((v,i)=>factors[i]/(v*v*(-Math.expm1(-.5/(v*v)))));
const amplitudeSum=amplitudes.reduce((a,b)=>a+b,0);
export function radialShape(t){
 let v=0;
 for(let i=0;i<ratios.length;i++)v+=amplitudes[i]*Math.exp(-.5*(t/ratios[i])**2);
 return v/amplitudeSum;
}
// Keep the signed distribution as an exact reversal of the interior
// profile. A finite, smooth common aperture is applied separately.
// Use the existing second-broadest Gaussian's relative width as the
// transition width (no additional control or overlap-dependent rule).
// A C-infinity taper is flat at both ends, including the zero boundary.
export function distributionRadiance(t,bias){
 if(t<0||t>1)return 0;
 if(bias===0)return 1;
 return radialShape(bias<0?t:1-t)**Math.abs(bias);
}
const taperWidth=ratios[ratios.length-2];
export function apertureEnvelope(t){
 if(t>=1)return 0;
 if(t<=1-taperWidth)return 1;
 const u=(1-t)/taperWidth;
 const a=Math.exp(-1/u),b=Math.exp(-1/(1-u));
 return a/(a+b);
}
export function boundedRadiance(t,bias){
 if(t<0||t>=1)return 0;
 // A rising profile must reach its peak before the shared boundary fade.
 // Preserve the original peak and center values without boosting its tail.
 const position=bias>0?Math.min(1,t/(1-taperWidth)):t;
 return distributionRadiance(position,bias)*apertureEnvelope(t);
}
const quadratureX=[-.4305681557970263,-.1699905217924281,.1699905217924281,.4305681557970263];
const quadratureW=[.1739274225687269,.3260725774312731,.3260725774312731,.1739274225687269];
export function dotProfile(size,spread,bias=-1){
 const half=(size-1)/2,field=new Float32Array(size*size);
 if(spread<=0){field[half*size+half]=1;return field;}
 // Approximate the continuous profile at 32 samples per narrowest
 // Gaussian sigma, then integrate each square pixel with 4x4 quadrature.
 // Evaluate just one octant and reflect it; all profiles share the aperture.
 const steps=Math.ceil(32/ratios[0]),table=Float64Array.from({length:steps+1},(_,i)=>boundedRadiance(i/steps,bias));
 const extent=Math.min(half,Math.ceil(spread+Math.SQRT1_2));
 const sample=r=>{
  if(r>spread)return 0;
  const z=r/spread*steps,i=Math.floor(z);
  return i>=steps?table[steps]:table[i]+(table[i+1]-table[i])*(z-i);
 };
 const set=(x,y,v)=>{
  field[(half+y)*size+half+x]=field[(half-y)*size+half+x]=field[(half+y)*size+half-x]=field[(half-y)*size+half-x]=v;
  field[(half+x)*size+half+y]=field[(half-x)*size+half+y]=field[(half+x)*size+half-y]=field[(half-x)*size+half-y]=v;
 };
 for(let y=0;y<=extent;y++)for(let x=y;x<=extent;x++){
  const r=Math.hypot(x,y);
  if(r>spread+Math.SQRT1_2)continue;
  if(bias===0&&r+Math.SQRT1_2<=spread*(1-taperWidth)){set(x,y,1);continue;}
  let v=0;
  for(let j=0;j<4;j++)for(let i=0;i<4;i++)v+=quadratureW[i]*quadratureW[j]*sample(Math.hypot(x+quadratureX[i],y+quadratureX[j]));
  set(x,y,v);
 }
 return field;
}
// Optional outward spectral desaturation. The rejected distance-based
// white-core profile is deliberately absent. Hot white highlights come
// exclusively from the radiance-dependent display response below.
export function spectralRetention(distance,spread,amount){
 if(spread<=0)return 1;
 return 1-amount*Math.min(1,distance/spread);
}
// Khronos PBR Neutral highlight shoulder and desaturation, without its
// material black-point correction. Desaturation strength interpolates
// between chromaticity-preserving compression and the Khronos highlight
// response. Exposure and compression threshold are independent of gain.
// https://github.com/KhronosGroup/ToneMapping/blob/main/PBR_Neutral/pbrNeutral.glsl
export function response(r,g,b,highlightDesaturation=0){
 const p=Math.max(r,g,b);if(p<.76)return [r,g,b];
 const d=.24,n=1-d*d/(p+d-.76),f=n/p;
 r*=f;g*=f;b*=f;
 const a=highlightDesaturation*(1-1/(1+.15*(p-n)));
 return [r+(n-r)*a,g+(n-g)*a,b+(n-b)*a];
}
// Same source field, same response; translate each emitter independently
// and sum its linear radiance. No overlap-specific color or shape rules.
export function paintDots(field,emitters,stops,highlightDesaturation,output,spread=0,outerDesaturation=0,scratch){
 const gain=2**stops,size=Math.sqrt(field.length),half=(size-1)/2;
 const sources=emitters.map(({x,y,color})=>{
  const [r,g,b]=color.map(v=>linear(v/255));
  return {x,y,r,g,b,peak:Math.max(r,g,b)};
 });
 const extent=spread>0?Math.min(half,Math.ceil(spread+Math.SQRT1_2)):half;
 const radiance=scratch??new Float64Array(field.length*3);
 radiance.fill(0);
 for(const {x,y,r,g,b,peak} of sources){
  for(let dy=Math.max(-extent,-y);dy<=Math.min(extent,size-1-y);dy++){
   for(let dx=Math.max(-extent,-x);dx<=Math.min(extent,size-1-x);dx++){
    const v=field[(dy+half)*size+dx+half]*gain;if(!v)continue;
    const retain=outerDesaturation&&spread>0?spectralRetention(Math.hypot(dx,dy),spread,outerDesaturation):1;
    const neutral=peak*(1-retain),j=3*((y+dy)*size+x+dx);
    radiance[j]+=(r*retain+neutral)*v;
    radiance[j+1]+=(g*retain+neutral)*v;
    radiance[j+2]+=(b*retain+neutral)*v;
   }
  }
 }
 for(let i=0;i<field.length;i++){
  const k=3*i,j=4*i,r=radiance[k],g=radiance[k+1],b=radiance[k+2];
  if(r||g||b){
   const c=response(r,g,b,highlightDesaturation);
   output[j]=255*srgb(c[0]);output[j+1]=255*srgb(c[1]);output[j+2]=255*srgb(c[2]);
  }else output[j]=output[j+1]=output[j+2]=0;
  output[j+3]=255;
 }
 return output;
}
export function paintDot(field,color,stops,highlightDesaturation,output,spread=0,outerDesaturation=0){
 // Preserve the single-source API, including callers that omit spread.
 const half=(Math.sqrt(field.length)-1)/2;
 return paintDots(field,[{x:half,y:half,color}],stops,highlightDesaturation,output,spread,outerDesaturation);
}
// Test-scene motion only: this never modifies emission, color response,
// propagation, or overlap behavior. Positions are continuous in simulation
// and rounded only at the existing integer-pixel renderer boundary.
export function randomDots(count,size,random=Math.random){
 return Array.from({length:count},()=>{
  const hue=random()*6,k=Math.floor(hue),f=hue-k,q=Math.round(255*f),p=255-q;
  const color=[[255,q,0],[p,255,0],[0,255,q],[0,p,255],[q,0,255],[255,0,p]][k];
  return {x:random()*(size-1),y:random()*(size-1),color,heading:random()*2*Math.PI,turn:random()*2-1,rate:.5+random(),phase:random()*2*Math.PI};
 });
}
export function moveDots(dots,size,seconds,speed,random=Math.random){
 const limit=size-1;
 for(const d of dots){
  d.phase+=seconds*d.rate;
  // Smooth stochastic steering; independently changing paths, no forces
  // between emitters. Bounce at canvas boundaries, not at halo edges.
  d.turn=Math.max(-1,Math.min(1,d.turn+(random()*2-1)*Math.sqrt(seconds)*2));
  d.heading+=(d.turn*2+Math.sin(d.phase))*seconds;
  d.x+=Math.cos(d.heading)*speed*seconds*d.rate;
  d.y+=Math.sin(d.heading)*speed*seconds*d.rate;
  if(d.x<0||d.x>limit){d.x=Math.max(0,Math.min(limit,d.x));d.heading=Math.PI-d.heading;}
  if(d.y<0||d.y>limit){d.y=Math.max(0,Math.min(limit,d.y));d.heading=-d.heading;}
 }
 return dots;
}
export function mountDotLab(root){
 root.innerHTML='<div class="controls"><label>Experiment <select id="dotExperiment"><option value="pair">Two dots</option><option value="swarm">Many dots</option></select></label><span id="dotPairColors" style="display:contents"><label>Dot A <input id="dotColor" type="color" value="#0066ff"></label><label>Dot B <input id="dotColorB" type="color" value="#ffb000"></label><label><input id="dotEnabledB" type="checkbox" checked> Show B</label><label>Drag either dot on the canvas</label></span><label>Peak intensity (stops) <input id="dotIntensity" type="range" min="-4" max="18" step=".1" value="3"><output></output></label><label>Spread (px) <input id="dotSpread" type="range" min="0" max="180" step="1" value="80"><output></output></label><label title="−1: core-dominant · 0: uniform peak · +1: mirrored edge-dominant">Intensity distribution <input id="dotIntensityDistribution" type="range" min="-1" max="1" step=".05" value="-1"><output></output></label><label title="Optional outward desaturation, zero preserves inherited color">Outer desaturation <input id="dotOuterDesaturation" type="range" min="0" max="1" step=".05" value="0"><output></output></label><label title="Zero preserves RGB ratios; one applies the Khronos highlight desaturation curve">Highlight desaturation <input id="dotHighlightDesaturation" type="range" min="0" max="1" step=".01" value="0"><output></output></label></div><div id="dotSwarmControls" class="controls" hidden style="display:none"><label>Dots <input id="dotCount" type="range" min="2" max="40" step="1" value="12"><output></output></label><label><input id="dotAnimate" type="checkbox" checked> Chaotic motion</label><label>Speed <input id="dotSpeed" type="range" min="0" max="200" step="1" value="55"><output></output></label><button id="dotRandomize" type="button">Randomize</button></div><div id="dotPairPositions" class="controls"><label>A X <input id="dotAX" type="range" min="0" max="512" step="1" value="176"><output></output></label><label>A Y <input id="dotAY" type="range" min="0" max="512" step="1" value="256"><output></output></label><label>B X <input id="dotBX" type="range" min="0" max="512" step="1" value="336"><output></output></label><label>B Y <input id="dotBY" type="range" min="0" max="512" step="1" value="256"><output></output></label></div><div id="dotStatus" role="status"></div><canvas id="dotView" width="513" height="513" style="touch-action:none;cursor:grab"></canvas><p style="color:#a6afbf">Point emitters on black, all sharing the same emission settings. Many dots adds randomized colors and continuously changing paths. Intensity sets peak HDR radiance in photographic stops; spread is the shared circular radius. Distribution mirrors the interior falloff; every profile fades smoothly to zero at the same spread boundary. Integrated power is not fixed. Outer desaturation optionally changes the emitted spectrum with distance. Highlight desaturation changes only sufficiently bright HDR highlights; no distance-based white core. No text or overlap-specific rules; contributions add in HDR before the existing display response.</p>';
 const by=id=>root.querySelector('#'+id),canvas=by('dotView'),ctx=canvas.getContext('2d',{alpha:false}),out=ctx.createImageData(canvas.width,canvas.height);let lastSpread=-1,lastBias,field,scheduled=false,builds=0,swarm=[],lastMotion=null;
 const scratch=new Float64Array(canvas.width*canvas.height*3);
 function syncSwarm(){const count=+by('dotCount').value;if(swarm.length<count)swarm.push(...randomDots(count-swarm.length,canvas.width));else swarm.length=count;}
 const swarmMode=()=>by('dotExperiment').value==='swarm';
 function animated(){return swarmMode()&&by('dotAnimate').checked&&+by('dotSpeed').value>0;}
 function render(timestamp){scheduled=false;const begin=performance.now(),spread=+by('dotSpread').value,stops=+by('dotIntensity').value,highlight=+by('dotHighlightDesaturation').value,bias=+by('dotIntensityDistribution').value,outer=+by('dotOuterDesaturation').value;
  by('dotIntensity').nextElementSibling.value=stops;by('dotSpread').nextElementSibling.value=spread;
  by('dotIntensityDistribution').nextElementSibling.value=bias;by('dotOuterDesaturation').nextElementSibling.value=outer;by('dotHighlightDesaturation').nextElementSibling.value=highlight;
  if(spread!==lastSpread||bias!==lastBias){field=dotProfile(canvas.width,spread,bias);lastSpread=spread;lastBias=bias;builds++;}
  for(const id of ['dotAX','dotAY','dotBX','dotBY'])by(id).nextElementSibling.value=by(id).value;
  const color=id=>[1,3,5].map(i=>parseInt(by(id).value.slice(i,i+2),16));
  const many=swarmMode();
  by('dotSwarmControls').hidden=!many;by('dotSwarmControls').style.display=many?'flex':'none';
  by('dotPairPositions').style.display=many?'none':'flex';by('dotPairColors').style.display=many?'none':'contents';
  by('dotCount').nextElementSibling.value=by('dotCount').value;by('dotSpeed').nextElementSibling.value=by('dotSpeed').value;
  let emitters;
  if(many){
   syncSwarm();
   if(animated()&&Number.isFinite(timestamp)){
    const dt=lastMotion===null?0:Math.min(.1,Math.max(0,(timestamp-lastMotion)/1000));
    lastMotion=timestamp;if(dt)moveDots(swarm,canvas.width,dt,+by('dotSpeed').value);
   }else lastMotion=null;
   emitters=swarm.map(d=>({x:Math.round(d.x),y:Math.round(d.y),color:d.color}));
  }else{
   lastMotion=null;
   emitters=[{x:+by('dotAX').value,y:+by('dotAY').value,color:color('dotColor')}];
   if(by('dotEnabledB').checked)emitters.push({x:+by('dotBX').value,y:+by('dotBY').value,color:color('dotColorB')});
  }
  paintDots(field,emitters,stops,highlight,out.data,spread,outer,scratch);ctx.putImageData(out,0,0);
  by('dotStatus').textContent=`${(performance.now()-begin).toFixed(1)} ms · ${Math.round(2**stops*100)/100}× radiance · ${emitters.length} dots · Kernel builds ${builds}`;
  if(animated())schedule();
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(render);}}
 for(const id of ['dotExperiment','dotCount','dotAnimate','dotSpeed','dotColor','dotColorB','dotEnabledB','dotAX','dotAY','dotBX','dotBY','dotIntensity','dotSpread','dotIntensityDistribution','dotOuterDesaturation','dotHighlightDesaturation'])by(id).addEventListener('input',schedule);
 by('dotRandomize').addEventListener('click',()=>{swarm=randomDots(+by('dotCount').value,canvas.width);lastMotion=null;schedule();});
 // Pointer capture permits continuous dragging outside the canvas.
 let drag=null;
 const point=e=>{const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(canvas.width-1,Math.round((e.clientX-r.left)*canvas.width/r.width))),Math.max(0,Math.min(canvas.height-1,Math.round((e.clientY-r.top)*canvas.height/r.height)))];};
 function move(e){const [x,y]=point(e);if(typeof drag==='number'){if(swarm[drag]){swarm[drag].x=x;swarm[drag].y=y;}}else{by('dot'+drag+'X').value=x;by('dot'+drag+'Y').value=y;}schedule();}
 canvas.addEventListener('pointerdown',e=>{
  if(drag!==null||e.button!==0)return;
  const [x,y]=point(e),distance=id=>Math.hypot(x-+by('dot'+id+'X').value,y-+by('dot'+id+'Y').value);
  if(swarmMode()){syncSwarm();drag=0;for(let i=1;i<swarm.length;i++)if(Math.hypot(swarm[i].x-x,swarm[i].y-y)<Math.hypot(swarm[drag].x-x,swarm[drag].y-y))drag=i;}
  else drag=by('dotEnabledB').checked&&distance('B')<distance('A')?'B':'A';
  canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';move(e);
 });
 canvas.addEventListener('pointermove',e=>{if(drag!==null&&canvas.hasPointerCapture(e.pointerId))move(e);});
 canvas.addEventListener('lostpointercapture',()=>{drag=null;canvas.style.cursor='grab';});
 render();return {render};
}
