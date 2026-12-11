export function motifMembershipDelta(id:string,selection:boolean|'only',candidates:readonly {id:string;enabled:boolean}[]){
 const overrides:Record<string,boolean>={};
 if(selection==='only'){
  const clicked=candidates.find(candidate=>candidate.id===id);
  if(!clicked)return;
  const isolated=clicked.enabled&&candidates.every(candidate=>!candidate.enabled||candidate.id===id);
  for(const candidate of candidates)overrides[candidate.id]=isolated||candidate.id===id;
 }else{
  if(!candidates.some(candidate=>candidate.id===id?selection:candidate.enabled))throw Error('Keep at least one motif color.');
  overrides[id]=selection;
 }
 return overrides;
}

/** Capture the displayed membership before a user edit, without retaining hidden auto rules. */
export function manualMotifMembership(candidates:readonly {id:string;enabled:boolean}[],delta:Readonly<Record<string,boolean>>={}){
 return {...Object.fromEntries(candidates.map(c=>[c.id,c.enabled])),...delta};
}

/** Rank by original image occupation, with attention order breaking ties. */
export const rankMotifCandidates=<T extends {weight:number}>(candidates:readonly T[])=>candidates.toSorted((a,b)=>b.weight-a.weight);
export function selectedMotifRanks(candidates:readonly {id:string;enabled:boolean;weight:number}[],delta:Readonly<Record<string,boolean>>={}){
 return rankMotifCandidates(candidates).flatMap((c,i)=>(delta[c.id]??c.enabled)?[i+1]:[]);
}
