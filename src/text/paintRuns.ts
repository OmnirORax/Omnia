/** Shared text-run segmentation for native document text and rendered table cells. */
export const documentEmojiPattern=(()=>{
 try{return new RegExp('\\p{RGI_Emoji}','gv');}
 catch{return /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)/gu;}
})();

export function documentPaintRuns(text:string,visit:(text:string,emoji:boolean)=>void){
 documentEmojiPattern.lastIndex=0;
 let start=0;
 for(const match of text.matchAll(documentEmojiPattern)){
  const at=match.index??0;
  if(start<at)visit(text.slice(start,at),false);
  visit(match[0],true);
  start=at+match[0].length;
 }
 if(start<text.length)visit(text.slice(start),false);
}
