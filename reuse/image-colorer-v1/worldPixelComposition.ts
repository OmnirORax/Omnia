import {inkProgressionShader} from './textureInkProgression.ts';
import {PALETTE_STOP_LIMIT} from './properties/textPalette.ts';
import {TEXT_EMISSION_THRESHOLD} from './properties/textGlow.ts';
export const paletteShader=inkProgressionShader+`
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
export function pixelCoverageGLSL(){const imagePixels=true,field=false;
const coverage=true?`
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
   return coverage;
}
