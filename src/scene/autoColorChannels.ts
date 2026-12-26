export const AUTO_COLOR_CHANNELS=['text','textGlow','border','buttonBorder','background','button','icon','nodes','binders'] as const;
export type AutoColorChannel=typeof AUTO_COLOR_CHANNELS[number];

/** Motif source routing can be more specific than the AC participation switches. */
export const MOTIF_GLOW_CHANNELS=['glyphGlow','borderGlow','nodeGlow','binderGlow','buttonBorderGlow','trailGlow'] as const;
export const MOTIF_COLOR_CHANNELS=[...AUTO_COLOR_CHANNELS,'textContour','checkbox','ripple',...MOTIF_GLOW_CHANNELS] as const;
export type MotifColorChannel=typeof MOTIF_COLOR_CHANNELS[number];
export function expandedMotifChannels(channels:readonly MotifColorChannel[] = MOTIF_COLOR_CHANNELS.filter(c=>c!=='textContour')):MotifColorChannel[]{
 return [...new Set(channels.flatMap(c=>c==='textGlow'?[...MOTIF_GLOW_CHANNELS]:[c]))];
}
export function motifChannelSelected(channels:readonly MotifColorChannel[]|undefined,channel:MotifColorChannel|PaintLeaf){
 if(isNativePaintLeaf(channel))return false;
 if(!channels)return channel!=='ripple'&&channel!=='textContour';
 if(channel==='textGlow')return channels.includes('textGlow')||channels.includes('glyphGlow');
 return channels.includes(channel)||(MOTIF_GLOW_CHANNELS.some(c=>c===channel)&&channels.includes('textGlow'));
}

// Motifs select the source of automatic paint, not a second paint layer.
// Glow routes share one existing AC participation gate.
export function motifAutoChannel(channel:MotifColorChannel|PaintLeaf):AutoColorChannel|undefined{
 if(isNativePaintLeaf(channel))return undefined;
 if(channel==='checkbox'||channel==='ripple'||channel==='textContour')return undefined;
 return MOTIF_GLOW_CHANNELS.some(c=>c===channel)?'textGlow':channel as AutoColorChannel;
}
export const AUTO_COLOR_LABELS:Record<AutoColorChannel,string>={
 text:'Text',textGlow:'Glow',border:'Window borders',buttonBorder:'Button contours',background:'Window backgrounds',
 button:'Button surfaces',icon:'Icons',nodes:'Node surfaces',binders:'Binder surfaces',
};
export const MOTIF_GLOW_LABELS:Record<typeof MOTIF_GLOW_CHANNELS[number],string>={
 glyphGlow:'Text / icon glow',borderGlow:'Window contour glow',buttonBorderGlow:'Button contour glow',nodeGlow:'Node / Omnic glow',binderGlow:'Binder glow',trailGlow:'Mouse trail glow',
};

// Browser-owned value glyphs consume the shared response editor, not the wallpaper field.
export const NATIVE_PAINT_LEAVES=['sliderText','sliderTextGlow'] as const;
export type NativePaintLeaf=typeof NATIVE_PAINT_LEAVES[number];
export function isNativePaintLeaf(leaf:MotifColorChannel|PaintLeaf):leaf is NativePaintLeaf{return NATIVE_PAINT_LEAVES.some(c=>c===leaf);}
export const GLOW_LEAVES=[...MOTIF_GLOW_CHANNELS,'sliderTextGlow'] as const;
export type GlowLeaf=typeof GLOW_LEAVES[number];
export type PaintLeaf=Exclude<MotifColorChannel,'textGlow'>|NativePaintLeaf;
export type PaintSource='ordinary'|'motif';
export type PaintLeafKey=`${PaintSource}:${PaintLeaf}`;
export type GlowLeafKey=`${PaintSource}:${GlowLeaf}`;
export const PAINT_SOURCES=['ordinary','motif'] as const;
export const PAINT_LEAVES:readonly PaintLeaf[]=[...MOTIF_COLOR_CHANNELS.filter((c):c is Exclude<MotifColorChannel,'textGlow'>=>c!=='textGlow'),...NATIVE_PAINT_LEAVES];
/** Node-scoped AC omits global-only mouse-trail and ripple carriers. */
export const NODE_PAINT_LEAVES:readonly PaintLeaf[]=PAINT_LEAVES.filter(leaf=>leaf!=='trailGlow'&&leaf!=='ripple'&&!isNativePaintLeaf(leaf));
/** User-facing carriers group the ink and glow leaves edited by one AC target. */
export const PAINT_CARRIERS=[
 {id:'text',label:'Text and icons',icon:'T',leaves:['text','icon','glyphGlow']},
 {id:'textContour',label:'Text edge',icon:'T◌',leaves:['textContour']},
 {id:'windowContours',label:'Window contours',icon:'□',leaves:['border','borderGlow']},
 {id:'backgrounds',label:'Backgrounds',icon:'■',leaves:['background']},
 {id:'buttonContours',label:'Button contours',icon:'▭',leaves:['buttonBorder','buttonBorderGlow']},
 {id:'buttonSurfaces',label:'Button surfaces',icon:'▬',leaves:['button']},
 {id:'sliderText',label:'Slider text',icon:'123',leaves:['sliderText','sliderTextGlow']},
 {id:'checkboxFill',label:'Checkbox fill',icon:'▣',leaves:['checkbox']},
 {id:'nodes',label:'Node and Omnic',icon:'●',leaves:['nodes','nodeGlow']},
 {id:'binder',label:'Binder',icon:'━',leaves:['binders','binderGlow']},
 {id:'mouseTrail',label:'Mouse trail',icon:'∿',leaves:['trailGlow']},
 {id:'ripple',label:'Ripple color',icon:'◎',leaves:['ripple']},
] as const satisfies readonly {id:string;label:string;icon:string;leaves:readonly PaintLeaf[]}[];
/** Return the selected subleaves grouped by their visible AC carrier. */
export function selectedPaintCarrierGroups(leaves:readonly PaintLeaf[]):PaintLeaf[][]{
 const selected=new Set(leaves);
 return PAINT_CARRIERS.flatMap(carrier=>{
  const group=carrier.leaves.filter(leaf=>selected.has(leaf));
  return group.length?[group]:[];
 });
}
export function paintSourceLeaves(source:PaintSource):PaintLeaf[]{
 return PAINT_LEAVES.filter(leaf=>source==='ordinary'||!isNativePaintLeaf(leaf));
}
export function paintLeafKey(source:PaintSource,leaf:PaintLeaf):PaintLeafKey{return `${source}:${leaf}`;}
export function validPaintLeafKey(key:string):key is PaintLeafKey{
 return PAINT_SOURCES.some(source=>paintSourceLeaves(source).some(leaf=>paintLeafKey(source,leaf)===key));
}
export function glowLeafKey(source:PaintSource,leaf:GlowLeaf):GlowLeafKey{return `${source}:${leaf}`;}
export function isGlowLeaf(leaf:PaintLeaf):leaf is GlowLeaf{return GLOW_LEAVES.some(c=>c===leaf);}

/** Scalar paint controls use the same source/target keys as activation and locks. */
export type InkLeaf=Exclude<PaintLeaf,GlowLeaf>;
export type InkLeafKey=`${PaintSource}:${InkLeaf}`;
export function isInkLeaf(leaf:PaintLeaf):leaf is InkLeaf{return !isGlowLeaf(leaf);}
export function validInkLeafKey(key:string):key is InkLeafKey{return validPaintLeafKey(key)&&isInkLeaf(key.split(':')[1] as PaintLeaf);}
