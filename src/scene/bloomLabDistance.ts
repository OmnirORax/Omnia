/** Lab-only exact Euclidean nearest covered pixel, in O(width*height).
 * Geometry only: no image colors, intensity or spread in the result.
 * Input rows use Canvas top-left origin. Output uses WebGL bottom-left origin.
 * RG = nearest source UV, B = distance in pixels, A = validity.
 */
export function nearestCoveredPixels(rgba:Uint8ClampedArray,width:number,height:number){
 const result=new Float32Array(width*height*4);
 const rowX=new Int32Array(width*height);rowX.fill(-1);
 const rowDistance=new Float64Array(width*height);rowDistance.fill(Infinity);
 // Each row: nearest nonzero coverage on either side.
 for(let y=0;y<height;y++){
  let last=-1;
  for(let x=0;x<width;x++){
   const i=y*width+x;
   if(rgba[4*i]>0)last=x;
   if(last>=0){rowX[i]=last;rowDistance[i]=(x-last)**2;}
  }
  last=-1;
  for(let x=width-1;x>=0;x--){
   const i=y*width+x;
   if(rgba[4*i]>0)last=x;
   if(last>=0&&(x-last)**2<rowDistance[i]){rowX[i]=last;rowDistance[i]=(x-last)**2;}
  }
 }
 // Lower envelope of parabolas d_row(y)+(queryY-y)^2 for each column.
 const sites=new Int32Array(height),edges=new Float64Array(height+1);
 for(let x=0;x<width;x++){
  let end=-1;
  for(let y=0;y<height;y++){
   const cost=rowDistance[y*width+x];
   if(!Number.isFinite(cost))continue;
   let boundary=-Infinity;
   while(end>=0){
    const prev=sites[end];
    boundary=(cost+y*y-rowDistance[prev*width+x]-prev*prev)/(2*(y-prev));
    if(boundary>edges[end])break;
    end--;
   }
   end++;sites[end]=y;edges[end]=end===0?-Infinity:boundary;edges[end+1]=Infinity;
  }
  if(end<0)continue;
  let k=0;
  for(let y=0;y<height;y++){
   while(k<end&&edges[k+1]<y)k++;
   const sy=sites[k],sx=rowX[sy*width+x],i=4*((height-1-y)*width+x);
   result[i]=(sx+.5)/width;result[i+1]=1-(sy+.5)/height;
   result[i+2]=Math.sqrt(rowDistance[sy*width+x]+(y-sy)**2);result[i+3]=1;
  }
 }
 return result;
}
