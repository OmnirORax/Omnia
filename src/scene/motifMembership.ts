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
