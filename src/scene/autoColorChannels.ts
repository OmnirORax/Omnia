export const AUTO_COLOR_CHANNELS=['text','textGlow','border','background','button','icon','nodes','binders'] as const;
export type AutoColorChannel=typeof AUTO_COLOR_CHANNELS[number];
