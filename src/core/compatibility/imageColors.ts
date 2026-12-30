import {DEFAULT_UI_EMISSION} from '../../properties/uiEmission.ts';
import {AUTO_COLOR_CHANNELS} from '../../scene/autoColorChannels.ts';
type RecordValue=Record<string,unknown>;
const record=(value:unknown):value is RecordValue=>!!value&&typeof value==='object'&&!Array.isArray(value);
const settings=['uiEmission','motifMapping','motifChannels','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','pixelCorrectionSmoothness','pixelEndpointFlood'];
const derived=['mode','colors','pixelSources','pixelMotifs','weights','strength','dominantColor','dominantChromaticColor','backgroundColorCandidates'];
export function normalizeImagePalette(paint:unknown){
 if(!record(paint)||!record(paint.palette))return;
 const p=paint.palette;
 if(p.version===2)return;
 if(p.pixelGlowMode!=='field'){delete paint.palette;return;}
 // Only the decided V2 field caches survive. Legacy caches are not executable.
 for(const key of Object.keys(p))if(!settings.includes(key)&&!derived.includes(key))delete p[key];
 p.version=2;
}
function motifSettings(value:unknown){
 if(!record(value))return;
 const tuning=value.motifTuning;
 if(record(tuning))for(const key of ['floor','tolerance','offset'])delete tuning[key];
 if(value.motifCopies==='original'){value.motifCopies='adaptive';value.motifTuning={...(record(tuning)?tuning:{}),limit:0};}
 const contour=value.pixelContourTuning;
 if(record(contour))delete contour.runSize;
}
/** Called within existing validation loops; no runtime rendering fallback. */
export function normalizeImageColorRule(rule:unknown){
 if(!record(rule))return;
 if('useImageV2' in rule){
  if(typeof rule.useImageV2!=='boolean')throw Error('Invalid image colour rule.');
  if(rule.useImageV2===true)rule.imageV2??={};
  else rule.enabled=false;
  delete rule.useImageV2;
 }else if('palette' in rule||'mode' in rule)rule.enabled=false;
 delete rule.palette;delete rule.mode;
 if(rule.imageV2===undefined&&rule.enabled===true)rule.enabled=false;
 if(Array.isArray(rule.manual)&&rule.manual.some(channel=>channel==='node'||channel==='nodeGlow'))
  rule.manual=rule.manual.filter(channel=>channel!=='node'&&channel!=='nodeGlow');
 motifSettings(rule.imageV2);
 if(record(rule.imageV2)){
  const s=rule.imageV2,ac=record(s.uiEmission)?s.uiEmission:undefined,v4=record(s.uiEmissionV4)?s.uiEmissionV4:undefined;
  const legacyMotifs=!ac?.enabled&&!v4?.enabled;
  if(s.motifMapping===undefined)s.motifMapping=legacyMotifs&&rule.enabled===true;
  if(s.motifChannels===undefined){
   const manual=legacyMotifs?rule.manual:record(rule.inactiveManual)?rule.inactiveManual.motifs:undefined;
   if(Array.isArray(manual))s.motifChannels=AUTO_COLOR_CHANNELS.filter(c=>!manual.includes(c));
  }
  // Existing compact hierarchies used one contour target. Split its values once,
  // recognizing the new schema by its explicit participation or manual gate.
  if(Array.isArray(rule.acChannels)&&Array.isArray(rule.manual)&&!rule.manual.includes('buttonBorder')&&!rule.acChannels.includes('buttonBorder')&&!(Array.isArray(s.motifChannels)&&s.motifChannels.includes('buttonBorder'))){
   const extend=(list:unknown[],from:string,to:string)=>{if(list.includes(from)&&!list.includes(to))list.push(to);};
   extend(rule.acChannels,'border','buttonBorder');extend(rule.acChannels,'borderGlow','buttonBorderGlow');
   if(Array.isArray(s.motifChannels)){extend(s.motifChannels,'border','buttonBorder');extend(s.motifChannels,'borderGlow','buttonBorderGlow');}
   if(!rule.acChannels.includes('buttonBorder')&&!(s.motifMapping&&Array.isArray(s.motifChannels)&&s.motifChannels.includes('buttonBorder')))rule.manual.push('buttonBorder');
   if(Array.isArray(rule.paintLocks))for(const source of ['ordinary','motif']){extend(rule.paintLocks,source+':border',source+':buttonBorder');extend(rule.paintLocks,source+':borderGlow',source+':buttonBorderGlow');}
   for(const source of ['ordinary','motif']){
    if(record(s.paintTuning)&&s.paintTuning[source+':border']!==undefined)s.paintTuning[source+':buttonBorder']??=structuredClone(s.paintTuning[source+':border']);
    if(record(s.glowProfiles)&&s.glowProfiles[source+':borderGlow']!==undefined)s.glowProfiles[source+':buttonBorderGlow']??=structuredClone(s.glowProfiles[source+':borderGlow']);
   }
  }
  s.uiEmission={...DEFAULT_UI_EMISSION,...ac,enabled:rule.enabled===true};
  delete s.uiEmissionV4;
 }
 delete rule.inactiveManual;
}
