export const AUTO_COLOR_CHANNELS=['text','textGlow','border','background','button'] as const;
export type AutoColorChannel=typeof AUTO_COLOR_CHANNELS[number];
