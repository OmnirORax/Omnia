import {AC_BW_DEFAULT,acCoreMode,type ACGlowSettings} from '../properties/uiEmission.ts';
import type {ACPropagationInput} from './uiEmissionPropagation.ts';

/** Resolve one filter for both exact and interactive emitter sampling.
 * Old saves keep their backdrop classification. New profiles classify the
 * actual raw source used by their own emission. Text shape remains separate. */
export function emitterNeutralFilter(s:ACGlowSettings,u:ACPropagationInput){
 const filter=s.neutralFilter,blackOnly=filter?.blackOnly??u.acNeutralBlackOnly.value;
 const cutoff=filter?.cutoff??u.acEmissionMaterial.value.w;
 const threshold=filter?(cutoff||AC_BW_DEFAULT):u.acNeutralThreshold.value;
 const exclude=filter?.exclude??u.acNeutralNoGlow.value;
 const coreCoupled=acCoreMode(s)==='coupled'&&u.acRawSource.value;
 const material=u.acEmissionMaterial.value.clone();
 if(coreCoupled)material.z=u.acFillMaterial.value.z;
 if(filter)material.w=cutoff;
 return {blackOnly,threshold,exclude,source:!!filter,material,coreCoupled,
  saturationOffset:coreCoupled?u.acCoreOffsets.value.x:0,
  saturationConditional:coreCoupled&&u.acCoreSaturationConditional.value,
  saturationCutoff:coreCoupled?u.acFillMaterial.value.w:0,
  saturationBlackOnly:coreCoupled?u.acFillBlackOnly.value:false,
  excludeSaturationBW:coreCoupled&&u.acEdgeExcludeBW.value};
}
