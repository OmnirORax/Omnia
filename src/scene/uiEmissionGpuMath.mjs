// The GPU performs the same discrete circular convolution on padded
// overlap-save tiles as the CPU reference. DIF forward / DIT inverse
// share bit-reversed frequency order, avoiding a separate permutation.
export const acGpuSeedGLSL=`
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D rawSource;
uniform ivec2 sourceSize,tileOrigin;
uniform int radius,kind;
uniform bool capped,withUniform;
uniform float gain,uniformIntensity;
layout(location=0) out vec4 mainField;
layout(location=1) out vec4 uniformField;
vec3 linearRGB(vec3 x){
 return mix(x/12.92,pow((x+0.055)/1.055,vec3(2.4)),greaterThan(x,vec3(0.04045)));
}
void main(){
 ivec2 at=ivec2(gl_FragCoord.xy)+tileOrigin-ivec2(radius);
 bool outside=any(lessThan(at,ivec2(0)))||any(greaterThanEqual(at,sourceSize));
 mainField=uniformField=vec4(0.0);
 if(kind!=2&&kind!=3&&kind!=5&&outside)return;
 vec4 raw=texelFetch(rawSource,clamp(at,ivec2(0),sourceSize-1),0);
 // The world comparison uses the already blended linear emission RGB.
 // Do not linearize it again, multiply by alpha or apply a gain.
 // Premultiplied world ink already contains AC gain and coverage. Keep
 // the coverage channel for the document accumulation and color limits.
 // Separate AC uses edge-clamped wallpaper RGB and zero-padded coverage.
 if(kind==5){mainField=vec4(max(raw.rgb,vec3(0.0)),outside?0.0:raw.a);return;}
 if(kind==4){mainField=max(raw,vec4(0.0));return;}
 if(kind==3){mainField=vec4(max(raw.rgb,vec3(0.0)),0.0);return;}
 float a=kind==2?1.0:raw.a;
 if(a<=0.0)return;
 vec3 rgb=kind==1?vec3(1.0):linearRGB(raw.rgb);
 float peak=max(rgb.r,max(rgb.g,rgb.b));
 vec3 direction=peak>0.0?rgb/peak:vec3(1.0);
 vec3 light=kind!=1&&capped?direction*min(1.0,gain*peak+uniformIntensity):rgb;
 // Each vec2 is a complex number; two independent real channels can share
 // a complex transform because the kernel is real and centrosymmetric.
 // The fourth real channel carries coverage through the same FFT.
 mainField=vec4(light*a,a);
 if(withUniform)uniformField=vec4(direction*a,0.0);
}
`;
export const acGpuKernelSeedGLSL=`
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D kernel;
uniform ivec2 fftSize;
uniform int radius;
layout(location=0) out vec4 mainField;
layout(location=1) out vec4 uniformField;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 ivec2 d=ivec2(p.x>fftSize.x/2?p.x-fftSize.x:p.x,p.y>fftSize.y/2?p.y-fftSize.y:p.y);
 float weight=0.0;
 if(all(lessThanEqual(abs(d),ivec2(radius))))weight=texelFetch(kernel,d+radius,0).r;
 mainField=vec4(weight,0.0,0.0,0.0);uniformField=vec4(0.0);
}
`;
const reliableRGB=`vec3 reliableRGB(vec3 rgb){
 float peak=max(rgb.r,max(rgb.g,rgb.b));
 // Preserve channel ratios; leave all reliably resolved signals untouched.
 if(peak<=roundoffFloor)return vec3(0.0);
 return rgb;
}
`;
export const acGpuButterflyGLSL=`
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D mainSource,uniformSource,spectrum;
uniform int span,axis;
#ifdef FINAL_TILE
uniform ivec2 tileOrigin;
uniform int radius;
uniform float roundoffFloor;
${reliableRGB}
#endif
uniform bool inverse,withUniform,firstInverse;
layout(location=0) out vec4 mainField;
layout(location=1) out vec4 uniformField;
vec2 complexMul(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
vec4 twiddle(vec4 a,vec2 phase){return vec4(complexMul(a.xy,phase),complexMul(a.zw,phase));}
vec4 combine(vec4 a,vec4 b,bool upper,vec2 phase){
 if(inverse){
  b=twiddle(b,phase);
  return (upper?a-b:a+b)*0.5;
 }
 return upper?twiddle(a-b,phase):a+b;
}
vec4 stage(sampler2D source,ivec2 lo,ivec2 hi,bool upper,vec2 phase){
 vec4 a=texelFetch(source,lo,0),b=texelFetch(source,hi,0);
 if(firstInverse){a*=texelFetch(spectrum,lo,0).r;b*=texelFetch(spectrum,hi,0).r;}
 return combine(a,b,upper,phase);
}
#ifdef PACKED_PAIR
// The second butterfly consumes two outputs of the preceding span.
// Evaluate those directly, retaining the original order of operations.
vec4 previousStage(ivec2 p){
 int size=inverse?span/2:span*2;
 int n=axis==0?p.x:p.y;
 int halfSize=size/2,j=n&(halfSize-1);
 bool upper=(n&halfSize)!=0;
 ivec2 delta=axis==0?ivec2(halfSize,0):ivec2(0,halfSize);
 ivec2 lo=upper?p-delta:p;
 float angle=(inverse?1.0:-1.0)*6.283185307179586*float(j)/float(size);
 return stage(mainSource,lo,lo+delta,upper,vec2(cos(angle),sin(angle)));
}
#endif
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 #ifdef FINAL_TILE
 p=p-tileOrigin+radius;
 #endif
 int n=axis==0?p.x:p.y;
 // Each span is a power of two. Clearing its half-span bit selects
 // the lower member without an integer division per fragment.
 int halfSpan=span/2,j=n&(halfSpan-1);
 bool upper=(n&halfSpan)!=0;
 int low=n&~halfSpan;
 ivec2 lo=axis==0?ivec2(low,p.y):ivec2(p.x,low);
 ivec2 hi=lo+(axis==0?ivec2(halfSpan,0):ivec2(0,halfSpan));
 float angle=(inverse?1.0:-1.0)*6.283185307179586*float(j)/float(span);
 vec2 phase=vec2(cos(angle),sin(angle));
 #ifdef PACKED_PAIR
 mainField=combine(previousStage(lo),previousStage(hi),upper,phase);
 uniformField=vec4(0.0);
 #else
 mainField=stage(mainSource,lo,hi,upper,phase);
 uniformField=withUniform?stage(uniformSource,lo,hi,upper,phase):vec4(0.0);
 #endif
 #ifdef FINAL_TILE
 vec4 field=max(vec4(0.0),mainField);
 mainField=vec4(reliableRGB(field.rgb),field.a>roundoffFloor?field.a:0.0);
 #endif
}
`;
// Source samples are bounded by one, so kernel mass bounds a real
// convolution's magnitude. Each of the two forward FFTs and the inverse
// has log2(W)+log2(H) stages. Estimate their roundoff scale in FP32;
// this is a numerical uncertainty floor, not a display/intensity threshold.
export function acGpuRoundoffFloor(W,H,radius,kernelMass){
 if(!radius)return 0;
 const u=2**-24,n=3*(Math.log2(W)+Math.log2(H))+1;
 return kernelMass*(n*u)/(1-n*u);
}
export const acGpuCropGLSL=`
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D mainSource,uniformSource;
uniform ivec2 tileOrigin;
uniform int radius;
uniform bool withUniform;
uniform float roundoffFloor;
layout(location=0) out vec4 mainField;
layout(location=1) out vec4 uniformField;
${reliableRGB}
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy)-tileOrigin+radius;
 vec4 field=max(vec4(0.0),texelFetch(mainSource,p,0));
 mainField=vec4(reliableRGB(field.rgb),field.a>roundoffFloor?field.a:0.0);
 uniformField=withUniform?vec4(reliableRGB(max(vec3(0.0),texelFetch(uniformSource,p,0).rgb)),1.0):vec4(0.0);
}
`;
// Match the CPU overlap-save block size, but do not allocate a 512-wide
// FFT for a tiny pane. Extra padding can be filled from the same source.
export function acGpuTilePlan(w,h,radius,textureLimit){
 const block=Math.min(2**Math.floor(Math.log2(textureLimit)),Math.max(512,2**Math.ceil(Math.log2(2*radius+128))));
 if(block<=2*radius)throw Error('GPU FFT cannot fit the kernel support');
 const dimension=n=>2**Math.ceil(Math.log2(Math.min(block,n+2*radius)));
 const W=dimension(w),H=dimension(h);
 return {W,H,coreW:W-2*radius,coreH:H-2*radius};
}
