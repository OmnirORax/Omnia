// Historical colored-region alpha marking (before endpoint flood).
       // The contour prepass carries backdrop light in alpha and restores coverage later.
       if(imageInkColoredContour&&!needsImagePixelContour(ink.rgb)&&needsColoredImagePixelContour(ink.rgb,background,imageInkStrength,imageInkContourThresholds))
        ink.a=.25+.5*contourLight(background);

// Historical pack-pass delta, with its endpoint context.
     bool colored=imagePixelHasColoredContour(colour);
     bool outlined=colored||needsImagePixelContour(colour.rgb);
     bool white=colour.r>.5;
     vec3 outline=vec3(0.0);
     if(outlined){
      ivec2 seed=decodeSeed(texelFetch(previousSeeds,point,0));
      outline=seed.x<0?(colored?colour.rgb:vec3(white?0.0:1.0)):mix(vec3(1.0),texelFetch(ink,seed,0).rgb,strength);
      if(colored&&imagePixelHueContrast(outline,colour.rgb)<contourAdjustment.z)
       outline=readableContourColour(outline,clamp((colour.a-.25)*2.0,0.0,1.0),contourAdjustment.x,contourAdjustment.y);
     }
     vec3 encoded=encodeVisibleImagePixelFill(mix(vec3(1.0),colour.rgb,strength),strength);
     colour=vec4(packImagePixelContour(encoded,encodeVisibleImagePixelFill(outline,strength),outlined,white,colored),1.0);
