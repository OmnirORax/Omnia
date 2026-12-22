/** Keep an explicitly granted local folder for this page session only.
 * Chromium exits document fullscreen for its native chooser; reading an existing
 * read-only directory grant does not need to open a native window. */
type ImageFile = Pick<FileSystemFileHandle,'kind'|'name'|'getFile'>;
type DirectoryEntry = ImageFile | {kind:'directory';name:string};
type ImageDirectory = {name:string;values:()=>AsyncIterable<DirectoryEntry>;queryPermission?:(options:{mode:'read'})=>Promise<PermissionState>};
type DirectoryPicker = (options:{mode:'read'})=>Promise<ImageDirectory>;
type Host = {fullscreen:()=>boolean;picker:()=>DirectoryPicker|undefined};
export function createSceneImageFolder(host:Host){
 let folder:ImageDirectory|undefined;
 return {
  get supported(){return !!host.picker();},
  get name(){return folder?.name;},
  async choose(){
   if(host.fullscreen())throw Error('Choose an image folder before entering fullscreen.');
   const pick=host.picker();if(!pick)throw Error('Local image folders are unavailable in this browser.');
   try{folder=await pick({mode:'read'});return true;}
   catch(error){if(error instanceof DOMException&&error.name==='AbortError')return false;throw error;}
  },
  async images(){
   const selected=folder;
   if(!selected)throw Error('Choose an image folder before entering fullscreen, or drop an image onto Import image.');
   if(selected.queryPermission&&await selected.queryPermission({mode:'read'})!=='granted')throw Error('Image folder access expired. Choose the folder again outside fullscreen.');
   const files:ImageFile[]=[];
   for await(const entry of selected.values())if(entry.kind==='file'&&/\.(?:png|jpe?g|webp)$/i.test(entry.name))files.push(entry);
   return files.sort((a,b)=>a.name.localeCompare(b.name));
  }
 };
}
export const sceneImageFolder=createSceneImageFolder({
 fullscreen:()=>!!document.fullscreenElement,
 picker:()=>{
  const browser=window as Window&{showDirectoryPicker?:DirectoryPicker};
  return browser.showDirectoryPicker?.bind(browser);
 }
});
