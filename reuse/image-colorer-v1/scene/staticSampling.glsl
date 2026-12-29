 // The static capture has no wave displacement, bounce or selection feedback.
 vec3 sampleStaticWallpaperDisplay(vec2 screenUV,vec2 footprint){
  vec2 cover=wallpaperCover(),gradient=footprint*cover;
  return displayWallpaperPixel(textureGrad(image,coveredWallpaperUV(screenUV,cover),
   vec2(gradient.x,0.0),vec2(0.0,gradient.y)).rgb);
 }
