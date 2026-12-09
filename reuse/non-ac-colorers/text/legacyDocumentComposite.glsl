// Extracted from src/text/documentColorComposite.ts at 234a06b7963d166c3fcc6f5de5d6873c0412280d
// Legacy input setup:
vec3 haloCover=hasGlow&&acMode==0?texture(halo,geometry).rgb*glowOpacity:vec3(0.0);
   float haloAlpha=spatialHaloAlpha(haloCover);
   float shadowCoverage=shadowOpacity>0.0?textureLod(mask,geometry,shadowLod).r*shadowOpacity:0.0;
   if(acMode==0&&max(max(max(cover,fillCoverage),haloAlpha),shadowCoverage)<=0.0)return;

   vec2 screen=panel+surface.xy;
   vec2 backdrop=spatialFieldUV(screen,backdropSize);
   vec4 fill=texture(baseFill,backdrop);
   vec2 motif=(screen-motifBounds.xy)/motifBounds.zw;
   bool inside=layered&&all(greaterThanEqual(motif,vec2(0.0)))&&all(lessThan(motif,vec2(1.0)));
   motif=flip(motif);
   bool useMotif=inside&&texture(motifFill,motif).a>0.0;
   if(useMotif)fill=texture(motifFill,motif);

   if(useUnpaledFill)fill=texture(unpaledFill,backdrop);
   if(manualFill)fill=vec4(manualFillColor,1.0);
   vec4 outline=hasContour?(useMotif?texture(motifContour,motif):texture(baseContour,backdrop)):vec4(0.0);
   bool contoured=imagePixelFieldHasContour(outline);
   
// Legacy final composition:
if(uiEmission){
    if(fillCoverage>=1.0||haloAlpha<=0.0){outColor=vec4(fill.rgb*fillCoverage,fillCoverage);return;}
    vec3 original=texture(baseContour,backdrop).rgb;
    if(uiV4Mode>0){
     vec3 radiance=fixedGlow?v4Source(linearColour(fixedColor),uiV4Intensity):v4DecodeRadiance(texture(baseGlow,backdrop).rgb);
     outColor=uiEmissionV4Composite(fill,fillCoverage,original,radiance,haloCover,uiBackgroundTuning,uiV4Mode==2);
    }else{
     vec4 emission=fixedGlow?vec4(linearColour(fixedColor),1.0):texture(baseGlow,backdrop);
     outColor=uiEmissionComposite(fill,fillCoverage,original,emission,haloCover,uiBackgroundTuning);
    }
    return;
   }
   vec4 glowLayer=vec4(0.0);
   if(haloAlpha>0.0){
    vec4 ink=fixedGlow?vec4(fixedColor,1.0):useMotif?texture(motifGlow,motif):texture(baseGlow,backdrop);
    // Keep the halo from obscuring small gaps around hollow glyphs.
    if(contoured)haloAlpha=min(haloAlpha,.25);
    float glowCoverage=haloAlpha*(glowAboveFill?1.0:imagePixelFieldHalo(outline,cover));
    // The halo is a colored layer, not physical light. Premultiplied over
    // can decrease or increase any channel of the actual DOM backdrop.
    glowLayer=ink*glowCoverage;
    if(!glowAboveFill)outColor=glowLayer;
   }
   if(shadowCoverage>0.0){
    // Separate, narrow readability shadow; no coupling to luminous glow strength or spread.
    vec4 shadow=useMotif?texture(motifContour,motif):texture(baseContour,backdrop);
    outColor=over(vec4(shadow.rgb,1.0)*(shadowCoverage*shadow.a),outColor);
   }
   outColor=over(vec4(fill.rgb,1.0)*imagePixelFieldFill(outline,fillCoverage),outColor);
   if(outlineCoverage>0.0&&contoured)outColor=over(vec4(outline.rgb,1.0)*outlineCoverage,outColor);
   if(glowAboveFill&&haloAlpha>0.0)outColor=over(glowLayer,outColor);
