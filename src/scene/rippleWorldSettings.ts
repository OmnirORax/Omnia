import type {World} from '../core/model.ts';
import {defaultScene} from './state.ts';
import {normalizeRipples,type RippleSettings} from './rippleSettings.ts';

/** Ripple and refraction share a single authored settings owner. The same
 * transaction is used by controls, previews and persistence tests. */
export const worldRipples=(world:World)=>normalizeRipples(world.scene?.vfx.ripples);
export function editWorldRipples(world:World,edit:(settings:RippleSettings)=>void){
 const next=worldRipples(world);edit(next);
 const scene=world.scene??defaultScene();
 world.scene={...scene,vfx:{...scene.vfx,ripples:normalizeRipples(next)}};
}
