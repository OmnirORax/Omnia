/** CSS layout coordinates of the visible browser surface, including page zoom. */
export function windowViewport(){
 const v=globalThis.visualViewport;
 return {left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??innerWidth,height:v?.height??innerHeight};
}
