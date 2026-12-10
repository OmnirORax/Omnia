export function editWorkspaceAppearance(world, origin, writePaint){
 writePaint(world,'nodeText',[origin],{color:'#123456',glow:2,glowSpread:10,font:'electric'});
 writePaint(world,'background',[],{translucency:.4});
}

export function authoredWorkspaceFixtures(addStructure,writePaint){
 const appearance=world=>editWorkspaceAppearance(world,addStructure(world,[0,0,0],1).origin,writePaint);
 return [
  {id:'authored-appearance',edit:appearance},
  {id:'authored-document-v3',edit:world=>{
   appearance(world);
   world.version=3;
   world.nodes[0].text={version:1,content:['Synthetic **workspace**.']};
  }},
 ];
}
