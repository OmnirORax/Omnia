// Keep panel visibility independent of Builder pairing and workspace exports.
export function chatPanelSession(documentId:string){
  const key='omnium.chat-panel.1:'+documentId;
  return {
    read():boolean|undefined{
      try{
        const value=sessionStorage.getItem(key);
        if(value==='1'||value==='0')return value==='1';
      }catch{/* Storage may be disabled. */}
      return undefined;
    },
    save(open:boolean){
      try{sessionStorage.setItem(key,open?'1':'0');}catch{/* Toggling still works without storage. */}
    }
  };
}
