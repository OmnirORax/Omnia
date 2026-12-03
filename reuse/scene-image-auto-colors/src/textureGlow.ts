import {imagePixelFieldContourGLSL} from './scene/imagePixelColorField.ts';
import {imagePixelInnerEdgeGLSL,pixelContourUnpackGLSL,pixelContourValue} from './properties/imagePixelContour.ts';
import {acquireTextWallpaper} from './scene/documentWallpaper.ts';
import {visibleTextCenter} from './text/visibleTextCenter.ts';
import {SCENE_COLOR_SPACE_GLSL} from './scene/pulse.ts';
import {initializeTextureInkProgression,updateTextureInkProgression,inkProgressionShader} from './textureInkProgression.ts';
import {isFocusPalette,focusPattern,focusPeriod,focusPaletteAxis,isImageField} from './properties/focusPalette.ts';
import {TEXT_EMISSION_THRESHOLD} from './properties/textGlow.ts';
import {decodeImagePixelFillGLSL} from './properties/imagePixelContrast.ts';
import {generatedTextPalette,GENERATED_PALETTE_SIZE} from './properties/generatedTextPalette.ts';
import {textPaletteStops,paletteLayout,paletteSpread,paletteInk,paletteFillOpacity,imagePixelContrastFills,imagePixelDensitySuppression,weightedPaletteRGB,PALETTE_STOP_LIMIT,type TextPalette} from './properties/textPalette.ts';
import * as T from 'three';
import {attachMaterialCoverage,declareGlowDetail} from './materialCoverage.ts';
export const TEXT_STEM_PIXELS=3;
export const textPixelRatio={value:1};
/** One existing RGBA texture stores clean coverage and authored halo coverage.
 * Opaque storage avoids canvas premultiplication corrupting the data channels. */
export function packGlowCoverage(clean:Uint8ClampedArray,halo:Uint8ClampedArray){
 if(clean.length!==halo.length||clean.length%4)throw Error('Mismatched glow coverage');
 for(let i=0;i<halo.length;i+=4){const shadow=halo[i+3];halo[i]=clean[i+3];halo[i+1]=shadow;halo[i+2]=0;halo[i+3]=255;}
}
const wallpaperViewport={value:new T.Vector2(1,1)};
const wallpaperTextBounds={value:new T.Vector4(0,0,1,1)};
export function bindTextWallpaper(width:number,height:number){
 wallpaperViewport.value.set(width,height);
 if(visibleTextCenter.enabled){const {left,top,right,bottom}=visibleTextCenter.bounds;wallpaperTextBounds.value.set(left,1-bottom,right-left,bottom-top);}
}
const sizes=new WeakMap<T.Material,{imagePixels:boolean;imageFrame?:ReturnType<typeof acquireTextWallpaper>;imagePixelFrame:{value:T.Texture|null};imagePixelFrameReady:{value:number};fillOpacity:{value:number};contourV2:{value:boolean};contourFullFill:{value:boolean};contourColorFullFill:{value:boolean};contourStrength:{value:number};contourWidth:{value:number};densitySuppression:{value:number};densityFlatInk:{value:T.Vector3};fixedGlow:{value:boolean};fieldSize:{value:T.Vector2};field:{value:number};scale:{value:number};debug:{value:number};detail:{value:number};color:{value:T.Color};count:{value:number};stops:{value:T.Vector4[]};layout:{value:number};spread:{value:number};strength:{value:number};generated:{value:number};focus:{value:number};axis:{value:number};period:{value:number};pattern:{value:T.Texture};releasePattern?:()=>void;paletteKey?:string}>();
export function updateTextureGlowSize(material:T.MeshBasicMaterial){
 const state=sizes.get(material),image=material.map?.image as {width:number;height:number}|undefined;
 if(state&&image)state.detail.value=TEXT_STEM_PIXELS/Math.max(1,image.height);
}
export function updateTextureGlowColor(material:T.Material,color:T.ColorRepresentation){sizes.get(material)?.color.value.set(color);}
const emptyPaletteStops=Array.from({length:PALETTE_STOP_LIMIT},()=>new T.Vector4()),paletteData=new WeakMap<TextPalette,{key:string;stops:ReturnType<typeof textPaletteStops>}>();
const emptyPattern=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);emptyPattern.needsUpdate=true;
const patternTextures=new Map<string,{texture:T.DataTexture;refs:number}>();
function acquirePattern(p:TextPalette){const focus=isFocusPalette(p),data=focus?focusPattern(p):generatedTextPalette(p);let entry=patternTextures.get(data.key);if(!entry){const pattern=focus?focusPattern(p):undefined;const texture=new T.DataTexture(data.glow,pattern?.width??GENERATED_PALETTE_SIZE,pattern?.height??GENERATED_PALETTE_SIZE);texture.minFilter=texture.magFilter=T.LinearFilter;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.needsUpdate=true;entry={texture,refs:0};patternTextures.set(data.key,entry);}entry.refs++;const owned=entry;return {texture:owned.texture,release(){if(!--owned.refs){owned.texture.dispose();patternTextures.delete(data.key);}}};}
export function updateTextureTextPalette(material:T.Material,palette?:TextPalette,fixedGlow=false){
 const state=sizes.get(material);if(!state)return;
 state.fixedGlow.value=fixedGlow;
 const imagePixels=palette?.distribution==='pixels';
 if(state.imagePixels!==imagePixels){state.imagePixels=imagePixels;material.needsUpdate=true;}
 state.contourV2.value=imagePixels&&!!palette?.pixelContourV2;
 const contourFills=imagePixelContrastFills(palette);
 state.contourFullFill.value=contourFills.blackWhite;
 state.contourColorFullFill.value=contourFills.color;
 state.contourStrength.value=palette?.pixelContrastStrength??1;
 state.contourWidth.value=pixelContourValue('width',palette?.pixelContourTuning);
 state.densitySuppression.value=imagePixelDensitySuppression(palette);
 if(palette&&state.densitySuppression.value===1)state.densityFlatInk.value.set(...weightedPaletteRGB(palette));
 state.fillOpacity.value=contourFills.blackWhite&&contourFills.color?1:paletteFillOpacity(palette);let data=palette&&paletteData.get(palette);if(palette&&!data){data={key:JSON.stringify({...palette,fillOpacity:undefined}),stops:palette.colors.length>1?textPaletteStops(palette):[]};paletteData.set(palette,data);}const key=data?.key??'';if(state.paletteKey===key)return;
 const previousFrame=state.imageFrame;
 const field=imagePixels&&palette.pixelGlowMode==='field';
 state.imageFrame=imagePixels?acquireTextWallpaper(palette,field,field):undefined;
 if(!!previousFrame?.colorField!==field)material.needsUpdate=true;
 previousFrame?.release();
 updateTextureInkProgression(material,imagePixels?undefined:palette);state.field.value=Number(isImageField(palette));state.scale.value=palette?.scale??1;if(isImageField(palette)){const f=focusPattern(palette!);state.fieldSize.value.set(f.width,f.height);}state.debug.value=Number(!!palette?.debugPattern&&(imagePixels||palette.colors.length>1));state.paletteKey=key;const release=state.releasePattern;state.releasePattern=undefined;state.pattern.value=emptyPattern;state.generated.value=0;state.focus.value=0;state.axis.value=palette?focusPaletteAxis(palette):0;state.strength.value=palette?paletteInk(palette):.25;if(palette&&(isFocusPalette(palette)||palette.pattern==='generated')&&palette.colors.length>1){const pattern=acquirePattern(palette);state.pattern.value=pattern.texture;state.releasePattern=pattern.release;state.generated.value=isFocusPalette(palette)?0:1;state.focus.value=isFocusPalette(palette)?1:0;state.period.value=isFocusPalette(palette)?focusPeriod(palette):1;}
 release?.();const stops=data?.stops??[];state.count.value=stops.length;state.layout.value=palette?paletteLayout(palette):0;state.spread.value=palette?paletteSpread(palette):1;
 if(!stops.length){state.stops.value=emptyPaletteStops;return;}if(state.stops.value===emptyPaletteStops)state.stops.value=Array.from({length:PALETTE_STOP_LIMIT},()=>new T.Vector4());for(let i=0;i<PALETTE_STOP_LIMIT;i++){const stop=stops[i]??stops.at(-1)!;state.stops.value[i].set(...stop.rgb as [number,number,number],stop.at);}
}
const paletteShader=inkProgressionShader+`
uniform float textFillOpacity;
uniform bool textFixedGlow;
uniform bool textPaletteField;
uniform vec2 textFieldSize;
uniform float textFieldScale;
uniform bool textPatternDebug;
uniform int textPaletteCount;
uniform vec4 textPaletteStops[${PALETTE_STOP_LIMIT}];
uniform int textPaletteLayout;
uniform float textPaletteSpread;
uniform float textPaletteInk;
uniform bool textPaletteGenerated;
uniform bool textPaletteFocus;
uniform int textPaletteAxis;
uniform float textPalettePeriod;
uniform float textPixelRatio;
uniform sampler2D textPalettePattern;
vec3 paletteLinear(vec3 c){return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));}
vec3 paletteGlow(vec2 uv,vec4 coverage){
 if(textPaletteField)return texture2D(textPalettePattern,fract(textFieldPosition(uv,textPixelRatio)/textFieldSize/textFieldScale)).rgb;
 if(textPaletteFocus){if(textStream)return texture2D(textPalettePattern,vec2(fract(textStreamPosition(uv)),0.5)).rgb;float along=textPaletteAxis==1?1.0-uv.y:uv.x;float pixel=along/max(length(vec2(dFdx(along),dFdy(along))),0.000001)/textPixelRatio;if(textInkScan)pixel=inkScanPosition(uv,coverage,textPixelRatio);return texture2D(textPalettePattern,vec2(fract(pixel/textPalettePeriod),0.5)).rgb;}
 if(textPaletteGenerated)return texture2D(textPalettePattern,vec2(uv.x,1.0-uv.y)).rgb;
 float x=uv.x;if(textPaletteLayout==1)x=1.0-uv.y;else if(textPaletteLayout==2)x=(uv.x+1.0-uv.y)*0.5;else if(textPaletteLayout==3)x=length((uv-0.5)*1.414213562);
 x=clamp(x,0.0,1.0);if(textPaletteSpread>1.0)x=fract(x*textPaletteSpread);
 vec4 a=textPaletteStops[0];vec3 color=a.rgb;
 for(int i=1;i<${PALETTE_STOP_LIMIT};i++){if(i>=textPaletteCount)break;vec4 b=textPaletteStops[i];if(x<b.a){float t=clamp((x-a.a)/max(0.000001,b.a-a.a),0.0,1.0);color=mix(a.rgb,b.rgb,t);break;}a=b;color=b.rgb;}
 return color;
}
`;
/** Monochrome text keeps its ink in material.color. Both base and emission
 * inherit the same coverage decoder. The authored halo follows filtered texture
 * coverage at every zoom, just as document shadows follow their text. */
export function packedTextureGlow(material:T.MeshBasicMaterial){
 const inkUniforms=initializeTextureInkProgression(material);
 const state={imagePixels:false,imageFrame:undefined as ReturnType<typeof acquireTextWallpaper>|undefined,imagePixelFrame:{get value():T.Texture|null{return state.imageFrame?.texture.value??emptyPattern;}},imagePixelFrameReady:{get value():number{const frame=state.imageFrame;return Number(!!frame?.texture.value&&(!frame.baseTexture||!!frame.baseTexture.value));}},fillOpacity:{value:1},contourV2:{value:false},contourFullFill:{value:false},contourColorFullFill:{value:false},contourStrength:{value:1},contourWidth:{value:pixelContourValue('width')},densitySuppression:{value:0},densityFlatInk:{value:new T.Vector3()},fixedGlow:{value:false},field:{value:0},fieldSize:{value:new T.Vector2(1,1)},scale:{value:1},debug:{value:0},detail:{value:0},color:{value:material.color.clone()},count:{value:0},stops:{value:emptyPaletteStops},layout:{value:0},spread:{value:1},strength:{value:.25},generated:{value:0},focus:{value:0},axis:{value:0},period:{value:1},pattern:{value:emptyPattern},releasePattern:undefined as (()=>void)|undefined};material.addEventListener('dispose',()=>{state.releasePattern?.();state.releasePattern=undefined;state.imageFrame?.release();state.imageFrame=undefined;});sizes.set(material,state);updateTextureGlowSize(material);declareGlowDetail(material,state.detail);
 attachMaterialCoverage(material,target=>{
  const before=target.onBeforeCompile;
  target.onBeforeCompile=(shader,renderer)=>{
   before.call(target,shader,renderer);Object.assign(shader.uniforms,inkUniforms);shader.uniforms.textFillOpacity=state.fillOpacity;shader.uniforms.textFixedGlow=state.fixedGlow;shader.uniforms.textPaletteField=state.field;shader.uniforms.textFieldSize=state.fieldSize;shader.uniforms.textFieldScale=state.scale;shader.uniforms.textPatternDebug=state.debug;shader.uniforms.glowInkColor=state.color;shader.uniforms.textPaletteCount=state.count;shader.uniforms.textPaletteStops=state.stops;shader.uniforms.textPaletteLayout=state.layout;shader.uniforms.textPaletteSpread=state.spread;shader.uniforms.textPaletteInk=state.strength;shader.uniforms.textPaletteGenerated=state.generated;shader.uniforms.textPaletteFocus=state.focus;shader.uniforms.textPaletteAxis=state.axis;shader.uniforms.textPalettePeriod=state.period;shader.uniforms.textPixelRatio=textPixelRatio;shader.uniforms.textPalettePattern=state.pattern;
   const imagePixels=target===material&&state.imagePixels;
   const field=imagePixels&&state.imageFrame?.colorField;
   if(imagePixels)Object.assign(shader.uniforms,{textPixelContourV2:state.contourV2,textPixelContourFullFill:state.contourFullFill,textPixelContourColorFullFill:state.contourColorFullFill,textPixelContourStrength:state.contourStrength,textPixelContourWidth:state.contourWidth,textPixelDensitySuppression:state.densitySuppression,textPixelDensityFlatInk:state.densityFlatInk,wallpaperViewport,wallpaperTextBounds,imagePixelFrame:state.imagePixelFrame,imagePixelFrameReady:state.imagePixelFrameReady,imagePixelCentered:{get value(){return !!state.imageFrame?.centered;}},imagePixelLayered:{get value(){return !!state.imageFrame?.layered;}},imagePixelBaseFrame:{get value(){return state.imageFrame?.baseTexture?.value??emptyPattern;}}});
   if(field){
    const fieldTexture=(index:number,base=false)=>({get value(){
     const frame=state.imageFrame;
     return (base?frame?.baseColorTextures:frame?.colorTextures)?.[index]??frame?.colorTextures?.[index]??emptyPattern;
    }});
    Object.assign(shader.uniforms,{
     imagePixelFrameReady:{get value(){
      const frame=state.imageFrame;
      return Number(!!frame?.colorTextures&&(!frame.layered||!!frame.baseColorTextures));
     }},
     fieldFill:fieldTexture(0),fieldContour:fieldTexture(1),fieldGlow:fieldTexture(2),
     baseFieldFill:fieldTexture(0,true),baseFieldContour:fieldTexture(1,true),baseFieldGlow:fieldTexture(2,true),
    });
   }
   const coverage=target===material?`
    float clean=coverage.r;
    float halo=max(0.0,coverage.g-clean);
    vec3 ink=diffuseColor.rgb,glow=glowInkColor;
    ${imagePixels?`vec3 pixelHue=vec3(1.0);
    bool localContrast=false,localContour=false,localFullFill=false;
    vec3 contourColour=vec3(0.0);
    float pixelCoverage=1.0;
    ${field?`vec4 fieldOutline=vec4(0.0);
    if(imagePixelFrameReady>.5){
     vec2 screenUV=gl_FragCoord.xy/wallpaperViewport;
     vec2 motifUV=imagePixelCentered?(screenUV-wallpaperTextBounds.xy)/wallpaperTextBounds.zw:screenUV;
     bool inside=all(greaterThanEqual(motifUV,vec2(0.0)))&&all(lessThanEqual(motifUV,vec2(1.0)));
     bool useMotif=!imagePixelLayered||inside&&texture2D(fieldFill,motifUV).a>0.0;
     vec3 fieldInk=useMotif?texture2D(fieldFill,motifUV).rgb:texture2D(baseFieldFill,screenUV).rgb;
     fieldOutline=useMotif?texture2D(fieldContour,motifUV):texture2D(baseFieldContour,screenUV);
     localContour=imagePixelFieldHasContour(fieldOutline);
     contourColour=fieldOutline.rgb;
     ink=linearColour(fieldInk);
     if(!textFixedGlow){
      vec4 fieldEmission=useMotif?texture2D(fieldGlow,motifUV):texture2D(baseFieldGlow,screenUV);
      glow=linearColour(fieldEmission.rgb)*fieldEmission.a;
     }
    }`:`if(imagePixelFrameReady>.5){
     vec2 screenUV=gl_FragCoord.xy/wallpaperViewport;
     vec2 pixelUV=screenUV;
     if(imagePixelCentered)pixelUV=(pixelUV-wallpaperTextBounds.xy)/wallpaperTextBounds.zw;
     vec4 pixel=texture2D(imagePixelFrame,pixelUV);
     if(imagePixelLayered)pixelCoverage=all(greaterThanEqual(pixelUV,vec2(0.0)))&&all(lessThanEqual(pixelUV,vec2(1.0)))?pixel.a:0.0;
     vec3 motifEncoded=imagePixelLayered?pixel.rgb/max(pixel.a,.00001):pixel.rgb;
     vec3 baseEncoded=imagePixelLayered&&!textPatternDebug?texture2D(imagePixelBaseFrame,screenUV).rgb:motifEncoded;
     // The motif alpha selects the ink, while glyph coverage owns visibility.
     pixelHue=mix(baseEncoded,motifEncoded,pixelCoverage);
     if(textPixelContourV2&&!textPatternDebug){
      float baseMark=imagePixelContourMask(baseEncoded.r)*(1.0-pixelCoverage);
      float motifMark=imagePixelContourMask(motifEncoded.r)*pixelCoverage;
      float marked=baseMark+motifMark;
      localContrast=textPixelContourStrength>0.0&&marked>=.5;
      if(localContrast){
       float colored=imagePixelColoredContourMask(baseEncoded.r)*baseMark+imagePixelColoredContourMask(motifEncoded.r)*motifMark;
       localFullFill=colored>=marked*.5?textPixelContourColorFullFill:textPixelContourFullFill;
       localContour=!localFullFill;
      }
      if(textPixelDensitySuppression==1.0){
       pixelHue=textPaletteInk==1.0?textPixelDensityFlatInk:imagePixelFillSplit+(1.0-imagePixelFillSplit)*textPixelDensityFlatInk;
       contourColour=imagePixelFill(pixelHue,textPaletteInk);
      }else{
       if(localContrast)contourColour=(imagePixelFill(unpackImagePixelOutline(baseEncoded),textPaletteInk)*baseMark+imagePixelFill(unpackImagePixelOutline(motifEncoded),textPaletteInk)*motifMark)/marked;
       pixelHue=mix(unpackFilteredImagePixelContour(baseEncoded,textPaletteInk,textPixelDensitySuppression),
        unpackFilteredImagePixelContour(motifEncoded,textPaletteInk,textPixelDensitySuppression),pixelCoverage);
      }
     }
     if(!textFixedGlow){
      vec3 glowColour=imagePixelGlow(pixelHue,textPaletteInk);
      if(localContrast)glowColour=mix(glowColour,contourColour,textPixelContourStrength);
      glow=linearColour(glowColour);
     }
     vec3 visibleInk=imagePixelFill(pixelHue,textPaletteInk);
     if(localFullFill){
      visibleInk=mix(visibleInk,contourColour,textPixelContourStrength);
     }
     ink=linearColour(visibleInk);
    }`}`:''}
    float outline=0.0,fill=1.0;
    ${imagePixels?'float innerContour=0.0;':''}
    if((textFillOpacity<1.0${imagePixels?'||localContour':''})&&!textPatternDebug${imagePixels?'&&!localFullFill':''}){
     ${imagePixels?'float width=localContour?textPixelContourWidth:1.0;':''}
     vec2 radius=1.5${imagePixels?'*width':''}/vec2(textureSize(map,0));
     vec2 dx=vec2(radius.x,0.0),dy=vec2(0.0,radius.y);
     float left=texture2D(map,vMapUv-dx,-0.5).r,right=texture2D(map,vMapUv+dx,-0.5).r;
     float below=texture2D(map,vMapUv-dy,-0.5).r,above=texture2D(map,vMapUv+dy,-0.5).r;
     if(textFillOpacity<1.0)outline=max(0.0,max(max(left,right),max(below,above))-clean);
     fill=textFillOpacity;
     ${imagePixels?`if(localContour){
      // Remove the eroded core from the original filtered glyph coverage.
      float core=min(min(left,right),min(below,above));
      ${field?`innerContour=imagePixelInnerEdge(clean,core);
      outline=0.0;
      halo*=imagePixelFieldHalo(fieldOutline,clean);`:`innerContour=imagePixelInnerEdge(clean,core)*textPixelContourStrength;
      fill*=1.0-textPixelContourStrength;
      outline*=1.0-textPixelContourStrength;`}
     }${field?' fill=imagePixelFieldFill(fieldOutline,1.0);':''}`:''}
     halo=min(halo,1.0-clean-outline);
    }
    float inkCoverage=clean*fill+outline;
    if(${imagePixels?'imagePixelFrameReady<=.5&&':''}textPaletteCount>1&&inkCoverage+halo>0.0){vec3 hue=paletteGlow(vMapUv,coverage);ink=paletteLinear(mix(vec3(1.0),hue,textPaletteInk));if(!textFixedGlow)glow=paletteLinear(hue);}
    halo*=step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b)));
    float total=inkCoverage+halo${imagePixels?'+innerContour':''};
    ${imagePixels?`if(innerContour>0.0)
     diffuseColor.rgb=(ink*inkCoverage+linearColour(contourColour)*innerContour+glow*halo)/max(total,.00001);
    else`:''}
    diffuseColor.rgb=(ink*inkCoverage+glow*halo)/max(total,.00001);
    diffuseColor.a*=total;
    if(textPatternDebug&&(textPaletteCount>1${imagePixels?'||imagePixelFrameReady>.5':''})){diffuseColor.rgb=${imagePixels?'imagePixelFrameReady>.5?linearColour(pixelHue):':''}paletteLinear(paletteGlow(vMapUv,coverage));diffuseColor.a=max(diffuseColor.a,0.4*opacity)${imagePixels?'*pixelCoverage':''};}
   `:'diffuseColor.a*=coverage.r;';
   const wallpaperShader=imagePixels?SCENE_COLOR_SPACE_GLSL+'uniform vec2 wallpaperViewport; uniform vec4 wallpaperTextBounds; uniform bool imagePixelCentered, imagePixelLayered, textPixelContourV2, textPixelContourFullFill, textPixelContourColorFullFill; uniform sampler2D imagePixelFrame, imagePixelBaseFrame; uniform float imagePixelFrameReady, textPixelContourStrength, textPixelContourWidth, textPixelDensitySuppression; uniform vec3 textPixelDensityFlatInk;\n':'';
   const fieldShader=field?'uniform sampler2D fieldFill,fieldContour,fieldGlow,baseFieldFill,baseFieldContour,baseFieldGlow;\n'+imagePixelFieldContourGLSL:'';
   shader.fragmentShader=wallpaperShader+fieldShader+paletteShader+(imagePixels?decodeImagePixelFillGLSL+pixelContourUnpackGLSL+imagePixelInnerEdgeGLSL:'')+'uniform vec3 glowInkColor;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
    #ifdef USE_MAP
    // Keep text's fine strokes instead of blending too early into a coarser
    // mip. Half a level retains minification filtering without enlarging the
    // texture, adding taps or sharpening the authored coverage itself.
    vec4 coverage=texture2D(map,vMapUv,${target===material?'-0.5':'0.0'});
    ${coverage}
    #endif
   `);
  };target.customProgramCacheKey=()=>target===material?`omnium.packed-text-glow.base.v37.${Number(state.imagePixels)}.${Number(!!state.imageFrame?.colorField)}`:'omnium.packed-text-glow.mask.v3';
 });
}
