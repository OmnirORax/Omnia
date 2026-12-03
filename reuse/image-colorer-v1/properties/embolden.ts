/** Bold strength is additional to the browser's native/synthetic weight.
 * A broad centered text stroke closes letter counters and joins neighbours:
 * cap it at 0.09em and make low strengths useful. Normal text stays untouched.
 */
export function emboldenStrokeEm(amount = 0): number {
  const value = Math.max(0, Math.min(10, amount));
  return Math.round(Math.pow(value / 10, 0.8) * 900) / 10000;
}

export const MAX_TEXT_CONTOUR_SCALE=3;
/** Contours inherit native weight and the additional centered CSS stroke.
 * Normalize the stroke to a 16px em so headings keep the same proportions.
 */
export function textContourScale(weight:number,stroke=0,fontSize=16):number{
  return Math.min(MAX_TEXT_CONTOUR_SCALE,Math.max(1,weight/400)+Math.max(0,stroke)*8/Math.max(1,fontSize));
}

