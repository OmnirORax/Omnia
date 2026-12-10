export const AUTO_COLOR_CHANNELS=['text','textGlow','border','buttonBorder','background','button','icon','nodes','binders'] as const;
export type AutoColorChannel=typeof AUTO_COLOR_CHANNELS[number];

/** Motif source routing can be more specific than the AC participation switches. */
export const MOTIF_GLOW_CHANNELS=['glyphGlow','borderGlow','nodeGlow','binderGlow','buttonBorderGlow','trailGlow'] as const;
export const MOTIF_COLOR_CHANNELS=[...AUTO_COLOR_CHANNELS,'checkbox',...MOTIF_GLOW_CHANNELS] as const;
export type MotifColorChannel=typeof MOTIF_COLOR_CHANNELS[number];
export function expandedMotifChannels(channels:readonly MotifColorChannel[] = MOTIF_COLOR_CHANNELS):MotifColorChannel[]{
 return [...new Set(channels.flatMap(c=>c==='textGlow'?[...MOTIF_GLOW_CHANNELS]:[c]))];
}
export function motifChannelSelected(channels:readonly MotifColorChannel[]|undefined,channel:MotifColorChannel){
 if(!channels)return true;
 if(channel==='textGlow')return channels.includes('textGlow')||channels.includes('glyphGlow');
 return channels.includes(channel)||(MOTIF_GLOW_CHANNELS.some(c=>c===channel)&&channels.includes('textGlow'));
}

// Motifs select the source of automatic paint, not a second paint layer.
// Glow routes share one existing AC participation gate.
export function motifAutoChannel(channel:MotifColorChannel):AutoColorChannel|undefined{
 if(channel==='checkbox')return undefined;
 return MOTIF_GLOW_CHANNELS.some(c=>c===channel)?'textGlow':channel as AutoColorChannel;
}
export const AUTO_COLOR_LABELS:Record<AutoColorChannel,string>={
 text:'Text',textGlow:'Glow',border:'Window borders',buttonBorder:'Button contours',background:'Window backgrounds',
 button:'Button surfaces',icon:'Icons',nodes:'Node surfaces',binders:'Binder surfaces',
};
export const MOTIF_GLOW_LABELS:Record<typeof MOTIF_GLOW_CHANNELS[number],string>={
 glyphGlow:'Text / icon glow',borderGlow:'Window contour glow',buttonBorderGlow:'Button contour glow',nodeGlow:'Node / Omnic glow',binderGlow:'Binder glow',trailGlow:'Mouse trail glow',
};

export type GlowLeaf=typeof MOTIF_GLOW_CHANNELS[number];
export type PaintLeaf=Exclude<MotifColorChannel,'textGlow'>;
export type PaintSource='ordinary'|'motif';
export type PaintLeafKey=`${PaintSource}:${PaintLeaf}`;
// Legacy arrays list locked targets; explicit new decisions list unlocked targets.
// A new paint capability can never become editable just by joining the hierarchy.
export type PaintLocks=readonly PaintLeafKey[]|{unlocked:readonly PaintLeafKey[]};
export type GlowLeafKey=`${PaintSource}:${GlowLeaf}`;
export const PAINT_SOURCES=['ordinary','motif'] as const;
export const PAINT_LEAVES:readonly PaintLeaf[]=MOTIF_COLOR_CHANNELS.filter((c):c is PaintLeaf=>c!=='textGlow');
export function paintSourceLeaves(_source:PaintSource):PaintLeaf[]{
 return [...PAINT_LEAVES];
}
export function paintLeafKey(source:PaintSource,leaf:PaintLeaf):PaintLeafKey{return `${source}:${leaf}`;}
export function validPaintLeafKey(key:string):key is PaintLeafKey{
 return PAINT_SOURCES.some(source=>paintSourceLeaves(source).some(leaf=>paintLeafKey(source,leaf)===key));
}
export function validPaintLocks(value:unknown):value is PaintLocks{
 const keys=Array.isArray(value)?value:value&&typeof value==='object'&&Object.keys(value).length===1&&'unlocked' in value?value.unlocked:undefined;
 return Array.isArray(keys)&&new Set(keys).size===keys.length&&keys.every(key=>typeof key==='string'&&validPaintLeafKey(key));
}
export function glowLeafKey(source:PaintSource,leaf:GlowLeaf):GlowLeafKey{return `${source}:${leaf}`;}
export function isGlowLeaf(leaf:PaintLeaf):leaf is GlowLeaf{return MOTIF_GLOW_CHANNELS.some(c=>c===leaf);}

/** Scalar paint controls use the same source/target keys as activation and locks. */
export type InkLeaf=Exclude<PaintLeaf,GlowLeaf>;
export type InkLeafKey=`${PaintSource}:${InkLeaf}`;
export function isInkLeaf(leaf:PaintLeaf):leaf is InkLeaf{return !isGlowLeaf(leaf);}
export function validInkLeafKey(key:string):key is InkLeafKey{return validPaintLeafKey(key)&&isInkLeaf(key.split(':')[1] as PaintLeaf);}
