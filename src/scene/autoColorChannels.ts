export const AUTO_COLOR_CHANNELS=['text','textGlow','border','background','button','icon','nodes','binders'] as const;
export type AutoColorChannel=typeof AUTO_COLOR_CHANNELS[number];

/** Motif source routing can be more specific than the AC participation switches. */
export const MOTIF_GLOW_CHANNELS=['glyphGlow','borderGlow','nodeGlow','binderGlow'] as const;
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
