export const FLOOR_Y = -1.02;
export const FRUIT_Y = 0.55;
export const CUT_Y = 0.46;
export const PETAL_BOTTOM = -0.575;
export const BASE_BOTTOM = -0.975;
export const SECTORS = 6;
export const SECTOR_SPAN = (Math.PI * 2) / SECTORS;
export const SECTOR_OFFSET = Math.PI / 6;
/** Half of each petal's azimuth span. A small gap keeps neighbours from clipping. */
export const SECTOR_HALF = SECTOR_SPAN * 0.4985;
export const FLOOR_LOCAL = FLOOR_Y - FRUIT_Y;
