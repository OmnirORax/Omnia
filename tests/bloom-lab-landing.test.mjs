import test from 'node:test';
import assert from 'node:assert/strict';
import {toLinear,toDisplay,irradiance,preparePropagation,radialField,packEmitters,compose} from '../src/scene/bloomLabLanding.mjs';
function suite(test,assert){
 const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
 const fixture=(w,h,sites,colors)=>{
  const raw=new Uint8ClampedArray(w*h*4),mask=new Float32Array(w*h);
  for(let i=0;i<mask.length;i++)raw.set([0,255,0,255],i*4);
  sites.forEach((s,i)=>{mask[s]=1;raw.set([...colors[i],255],s*4);});
  return {w,h,raw,mask,emit:packEmitters(raw,mask)};
 };
 const rgb=(p,i)=>Array.from(p.slice(i*4,i*4+3));
 const render=(f,settings)=>{const s={spread:80,intensity:8,background:0,saturation:100,...settings};return compose(f.raw,f.mask,radialField(f.emit.source,f.w,f.h,s.spread),s,new Uint8ClampedArray(f.raw.length),radialField(f.emit.extra,f.w,f.h,s.spread));};
 test("sRGB transfer is reversible; radiance field is linear",()=>{for(const x of [0,.02,.1,.5,1])near(toDisplay(toLinear(x)),x);near(toDisplay(.5),.73535698);});
 test("radial PSF is monotonic, nonnegative, and widens without weakening local light",()=>{
  for(const s of [1,20,50,80,160,240]){let prev=Infinity;for(let d=1;d<=480;d++){const v=irradiance(d,s);assert.ok(v>0&&v<prev);prev=v;}}
  for(const d of [1,10,40,120])for(const s of [20,50,80,160])assert.ok(irradiance(d,s+1)>irradiance(d,s));
  assert.equal(irradiance(1,0),0);
 });
 test("FFT matches direct 2D convolution, including boundaries, and source cache is exact",()=>{
  const w=11,h=7,f=fixture(w,h,[1,23,58],[[255,0,0],[0,255,0],[0,0,255]]),a=f.emit.source,p=preparePropagation(a,w,h);
  for(const s of [1,20,240]){const field=radialField(a,w,h,s,p);for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
   let v=0;for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)v+=a[3*(yy*w+xx)+c]*irradiance(Math.hypot(x-xx,y-yy),s);
   near(field[3*(y*w+x)+c],v);
  }}
 });
 test("all primaries have the same kernel and a single hue cannot turn milky",()=>{
  const colors=[[255,0,0],[0,255,0],[0,0,255]],frames=colors.map(c=>render(fixture(41,9,[184],[c]),{spread:240}));
  for(let i=0;i<369;i++){assert.equal(frames[0][4*i],frames[1][4*i+1]);assert.equal(frames[0][4*i],frames[2][4*i+2]);assert.equal(frames[0][4*i+1],0);assert.equal(frames[0][4*i+2],0);}
 });
 test("actual adjacent light is additive; complementary and white sources behave physically",()=>{
  const sites=[137,141],w=31,h=9,a=fixture(w,h,[137],[[255,0,0]]),b=fixture(w,h,[141],[[0,0,255]]),both=fixture(w,h,sites,[[255,0,0],[0,0,255]]);
  const aa=radialField(a.emit.source,w,h,80),bb=radialField(b.emit.source,w,h,80),cc=radialField(both.emit.source,w,h,80);
  for(let i=0;i<cc.length;i++)near(cc[i],aa[i]+bb[i]);
  const m=render(both,{});assert.ok(m[138*4]>m[138*4+2]&&m[138*4+2]>0);assert.equal(m[139*4],m[139*4+2]);
  const n=rgb(render(fixture(w,h,sites,[[255,255,0],[0,0,255]]),{}),139);assert.ok(n[0]>0&&n[0]===n[1]&&n[1]===n[2]);
  const pale=rgb(render(fixture(w,h,sites,[[255,255,255],[0,0,255]]),{}),139);assert.ok(pale[2]>pale[0]&&pale[0]===pale[1]&&pale[0]>0);
  assert.ok(render(fixture(w,h,sites,[[255,0,0],[255,0,0]]),{})[139*4]>render(a,{})[139*4]);
 });
 test("actual display reach grows through the upper spread range",()=>{
  const w=401,h=31,sites=[];for(let y=5;y<26;y++)for(let x=15;x<75;x++)if(x%10<4)sites.push(y*w+x);
  const f=fixture(w,h,sites,sites.map(()=>[0,255,0]));let prev=0;
  for(const spread of [20,50,80,160,240]){const p=render(f,{spread});let reach=0;for(let x=75;x<w;x++)if(p[(15*w+x)*4+1]>=16)reach=x;assert.ok(reach>prev,`${spread}: ${reach} <= ${prev}`);prev=reach;}
 });
 test("intensity changes glow after the saturated core reaches display ceiling",()=>{
  const f=fixture(101,9,[454],[[0,255,0]]);let last=-1;
  for(const intensity of [0,2,4,6,8]){const p=render(f,{intensity});assert.equal(p[454*4+1],255);assert.ok(p[455*4+1]>last);last=p[455*4+1];}
  assert.equal(render(f,{spread:0})[455*4+1],0);
 });
 test("source hue, exact original core at zero, no wallpaper emissions, background and saturation",()=>{
  const f=fixture(15,9,[67],[[56,207,98]]);const raw=render(f,{intensity:0});assert.deepEqual(rgb(raw,67),[56,207,98]);
  const p=rgb(render(f,{}),68);assert.ok(p[1]>p[2]&&p[2]>p[0]&&p[0]>0);
  const red=fixture(21,3,[31],[[255,0,0]]),r=render(red,{});assert.ok(r[32*4]>0&&r[32*4+1]===0&&r[32*4+2]===0);
  const n=render(red,{saturation:0});for(let i=0;i<n.length;i+=4)assert.ok(n[i]===n[i+1]&&n[i+1]===n[i+2]);
  assert.equal(render(red,{intensity:0,spread:0,background:.5})[1],128);
 });
}
suite(test,assert);
