import type {ACGlowSettings} from '../properties/uiEmission.ts';
import {AC_BW_DEFAULT} from '../properties/uiEmission.ts';
import type {ACPropagationInput} from './uiEmissionPropagation.ts';

/** Resolve one filter for both exact and interactive emitter sampling.
 * Old saves keep their backdrop classification. New profiles classify the
 * actual raw source used by their own emission. Text shape remains separate. */
export function emitterNeutralFilter(s:ACGlowSettings,u:ACPropagationInput){
 const filter=s.neutralFilter,blackOnly=filter?.blackOnly??u.acNeutralBlackOnly.value;
 const cutoff=filter?.cutoff??u.acEmissionMaterial.value.w;
 const threshold=filter?(cutoff||AC_BW_DEFAULT):u.acNeutralThreshold.value;
 const exclude=filter?.exclude??u.acNeutralNoGlow.value;
 const coupled=u.acTextGlowCoupled.value;
 const material=(coupled?u.acFillMaterial.value:u.acEmissionMaterial.value).clone(),inkMaterial=u.acFillInk.value.clone();
 if(filter)material.w=cutoff;
 return {blackOnly,threshold,exclude,source:!!filter,material,inkMaterial,coupled};
}
