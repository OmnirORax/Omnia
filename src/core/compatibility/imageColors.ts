type RecordValue=Record<string,unknown>;
const record=(value:unknown):value is RecordValue=>!!value&&typeof value==='object'&&!Array.isArray(value);
const settings=['paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','pixelEndpointFlood'];
const derived=['mode','colors','pixelSources','pixelMotifs','weights','strength','dominantColor'];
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
}
