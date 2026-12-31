import {registerNodeBody} from './world/nodeBatches.ts';
import {createXRWorldPanel} from './world/xrWorkspacePanel.ts';
import {createWorldSpatialPaint,worldPaintConsumerInputs} from './world/spatialMaterialPaint.ts';
import {worldLabelEmission} from './textureGlow.ts';
import {effectiveMotifGlow,effectivePaintTuning} from './scene/imageV2Settings.ts';
import {patternSourceTargets,ruleAuto,ruleAutoGlow} from './scene/autoColors.ts';
import {WORLD_TEXT_LAYER} from './world/textPass.ts';
import {nodeVisible} from './world/nodeVisibility.ts';
import {pointCoveredByWindow} from './world/windowOcclusion.ts';
import {createHierarchyIsolation} from './core/hierarchy.ts';
import {createRenderScheduler} from './world/renderScheduler.ts';
import {hasOriginDirections} from './core/originDirections.ts';
import {ARROW_NUDGES,axisNudgeDirection} from './world/axisNudge.ts';
import {createNodeOverlap,createNodeVolumeOverlap} from './world/selectionOverlap.ts';
import {selectionLatch} from './ui/selectionLatch.ts';
import {nodeCenter,nodeEdge} from './world/nodeBoundary.ts';
import {previewActivation} from './ui/pointerBindings.ts';
import {originPlacement,createOriginSetSession,intersectDrawingPlane,type OriginSetPlan} from './world/originPlacement.ts';
import {pickAxisSegment} from './world/axisHit.ts';
import {pickupSelection} from './core/selection';
import {cameraHistoryMatches} from './world/cameraHistory.ts';
import {beginRange,releaseRange,selectionDimension} from './world/rangeSelection.ts';
import {sameValue} from './core/equality.ts';
import {validateCameraState,type CameraState} from './core/cameraState.ts';
import {worldConnections,type Edge} from './core/connections.ts';
export type {Edge} from './core/connections.ts';
import {worldBinding,matchesShortcut} from './ui/shortcuts';
import {userPositionPlan} from './world/userPosition';
import {createUserReference} from './world/userReference';
import {createSharedReference} from './core/sharedReference';
import {orientNodeContent} from './world/nodeOrientation';
import {createBoundRotation,type NodeRotationState} from './world/boundRotation';
import {selectionCenter,groupTargets,alignmentTargets,validGroupTargets} from './core/groupPlacement';
import {createOccupancy} from './graph/occupancy.ts';
import {axisPose} from './world/axisPose.ts';
import {createPaintSession} from './core/painting.ts';
import {createAxisView} from './world/axisView.ts';
import {projectionAxis,operationSlot,activeWorldAxes,nodeOriginView,axisCenter,axisPoint,axisAnchor,planAxis,planSlotNode,endpointView,dot,minus,type AxisFrame} from './core/axes.ts';
import {startsConnector,connectorDragged} from './world/connectorGesture.ts';
import {resolveNodeAppearance,nodePaint,connectorPaintReader,nodeTextPaint,paintPreview,worldTextPaint,type VisualTarget} from './core/appearance.ts';
import {brightHex} from './composer/runtime/appearance/resolve.ts';
import {createContentContour,collectContentHull} from './world/contentContour.ts';
import {contentEnvelope,convexHull} from './world/contentEnvelope.ts';
import {pushContours,type ContourBody} from './world/contourPush.ts';
import {universalHistory} from './core/universalHistory.ts';
import {createNudgeGesture} from './navigation/nudgeGesture.ts';
import type {NudgeActionId} from './composer/runtime/workspaceActions.ts';
import {createNavigationGesture} from './navigation/gesture.ts';
import {NAV_DEFAULTS} from './navigation/options.ts';
import {rebindOrbitControls} from './navigation/orbit.ts';
import {DEFAULT_CAMERA_POSITION,DEFAULT_CAMERA_FOV} from './cameraGuideState.ts';
import {type CameraAction} from './world/cameraHUD.ts';
import {frontOnPose} from './navigation/model.ts';
import {guardCameraPointer} from './cameraPointer.ts';
import {prepareLatticeTransform} from './graph/lattice.ts';
import type {Rotation} from './navigation/transforms.ts';
import { createSecondaryRelease } from './composer/runtime/ui/secondaryRelease.ts';
import {glyphSurfacePoint,type OmnicSurface} from './omnic/surface.ts';
import {createGlyphPresentation} from './omnic/presentation.ts';
import {RENDER_BUDGET} from './renderBudget.ts';
import * as T from 'three';
import {pointerPlane} from './navigation/pointerPlane.ts';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { prepareWorld, sameOrigin, type Origin, type Structure, type Vec3, type World } from './core/model.ts';
import { geometry, lattice, createInheritanceReader,prepareTranslation, address as key, point, vector } from './core/lattice.ts';
import { cellPoint } from './graph/lattice.ts';
import { atomicCarrierGeometry, atomicCarrierMaterial, updateAtomicCarrier } from './atomicCarrier.ts';
import { SPHERE_VISUAL_DEFAULTS as defaults } from './properties/sphereVisualDefaults.ts';
import { createWorldNavigator } from './navigation/worldNavigator.ts';
import { createNavigatorDrive } from './navigation/navigatorDrive.ts';
import { expansionState, nodeContentVisible } from './graph/nodePresentation.ts';
import { latticeFrame } from './latticeField.ts';
import { visualObject, disposeVisual } from './visualScene.ts';
import { paintSamples } from './omnic/paintStroke.ts';
import { createPipeline } from './world/render.ts';
import { label, disposeLabel, labelGeometryKey, updateLabelPaint } from './world/labels.ts';
import { createSceneSession } from './scene/session.ts';
import type { Document } from './graph/geometryTypes.ts';
import { type Paint } from './properties/visual.ts';
import {connectedChatIndicators,type ConnectedChatIndicators} from './text/connectedChatVisuals.ts';

type Point = { x: number; y: number };
type Input = {originChord:()=>boolean;hierarchy:(roots:readonly Origin[],nextOnly:boolean,contentOnly:boolean)=>Origin[];toggleAllContent:()=>void;degreeActive?:()=>boolean;committedSelection:()=>readonly Origin[];hover:(origin?:Origin,edge?:Edge)=>readonly Origin[];cameraChanged:(state:CameraState)=>void;saveMainCamera?:(state:CameraState)=>void; pick: (origin: Origin, extend: boolean, toggle: boolean) => void;
  placeOrigin:(plan:OriginSetPlan)=>void;
  origin:(id:string,position:Vec3)=>void;
  nodeOrigin:(origin:Origin)=>void;
  selectionOrigin:(ids:readonly Origin[],position:Vec3)=>void;
  range: (origins: Origin[], extend: boolean) => void; clear: () => void;
  menu: (origin: Origin | undefined, point: Point, edge?: Edge) => void;
  groupMove:(targets:ReadonlyMap<string,Vec3>)=>void;
  move: (origins: readonly Origin[], delta: Vec3) => void;
  connectDrag:(source:Origin,target:Origin|undefined,position:Vec3)=>void;
  adopt: (origins: readonly Origin[], owner: Origin, delta: Vec3) => void;
  park: (origin: Origin, position: Vec3, origins:readonly Origin[]) => World;
  paint: (positions: Vec3[], source?: Origin, axis?:string,parent?:Origin) => void;
  axis:(first:Origin,second:Origin,up:Vec3)=>void;
  slot:(origins:readonly Origin[],axis:string,point:Vec3)=>void;
  focusAxis:(id:string)=>void;
  connect: (origin: Origin)=>void;
  subtree: (origin: Origin,nextOnly?:boolean) => void;
  edge: (edge: Edge) => void;
  rotateCommit:(nodes:Map<string,NodeRotationState>,frame?:{id:string;state:{origin:Vec3;x:Vec3;y:Vec3;z:Vec3}})=>void;
  transform: (origins:readonly Origin[],rotation:Rotation,pivot: {x:number;y:number;z:number},layout:boolean)=>void;
  navigationSettings:()=>void;
  feedback: (message: string) => void; picking: () => boolean; aiReviewCounts:(origin:Origin,source?:Origin)=>{owner:number;source:number}; subscribeAIReviews?:(listener:()=>void)=>()=>void };
type Visual = { node: Structure; actual: Structure; anchor: T.Vector3; group: T.Group; host:T.Group; presentation:T.Group; contour:ReturnType<typeof createContentContour>;contourKey:string;contourShapeKey:string;
  body: T.Mesh<T.SphereGeometry, T.MeshPhongMaterial>; slot: T.Mesh; text: ReturnType<typeof label>; caption: string; textKey?:string; object?: T.Group; visualKey?: string; aiBadge?:ReturnType<typeof label>; aiBadgeText?:string; aiBadgeGeometryKey?:string };
const xyz = (v: T.Vector3): Vec3 => [v.x, v.y, v.z];

export function createWorld(host: HTMLElement, input: Input) {
  const renderer = new T.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }); renderer.setClearColor('#101927');
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Omnium lattice world');canvas.setAttribute('data-context-menu-owner',''); host.append(canvas);
  canvas.addEventListener('pointerdown',()=>{if(document.activeElement!==canvas)canvas.focus({preventScroll:true});},true);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, .05, 100000);
  camera.position.copy(DEFAULT_CAMERA_POSITION);camera.near=.001;
  let controls = new OrbitControls(camera, canvas); controls.enableDamping = false; controls.minDistance = .2; controls.maxDistance = 100000;
  controls.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.DOLLY, RIGHT: null! }; controls.update();
  scene.add(new T.AmbientLight('#ffffff',2.1));
  const light = new T.DirectionalLight('#ffffff', 2.2); light.position.set(5, 12, 9); scene.add(light);
  const sphere = atomicCarrierGeometry(), slotMaterial = new T.MeshBasicMaterial({ visible: false });
  const visuals = new Map<string, Visual>(), ray = new T.Raycaster(), edges = new T.Group(); scene.add(edges);ray.layers.enable(WORLD_TEXT_LAYER);
  const axisView=createAxisView(scene,host,camera);
  let nodeViewDepth:number|undefined;
  let pointOfView:Origin|undefined,userView:{position:number[];target:number[];up:number[];pov?:Origin;depth?:number;returnView?:{position:number[];target:number[];up:number[]}}|undefined;
  let axisPlanCache:{world:World;first:string;second:string;plan:ReturnType<typeof planAxis>}|undefined;
  let axisPicking:{first?:Origin;up:Vec3;pointer?:number}|undefined;
  const userReference=createUserReference(()=>userView??{position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray()});
  const sharedReference=createSharedReference(()=>world,()=>{const pose=userReference.read(),matrix=new T.Matrix4().lookAt(new T.Vector3(...pose.position),new T.Vector3(...pose.target),new T.Vector3(...pose.up));return {origin:xyz(new T.Vector3(...pose.target).divideScalar(scale)),x:xyz(new T.Vector3(1,0,0).transformDirection(matrix)),y:xyz(new T.Vector3(0,1,0).transformDirection(matrix)),z:xyz(new T.Vector3(0,0,1).transformDirection(matrix))};});
  const activeAxis=()=>sharedReference.read();
  const operationWorld=(value=world)=>sharedReference.world(value,activeAxis());
  let contentViewChanging=false;
  const isolation=createHierarchyIsolation();
  const retained = expansionState(), variants = new Set<string>(), navigator = createWorldNavigator();
  const rectangle = document.createElement('div'); rectangle.className = 'marquee'; rectangle.hidden = true; host.append(rectangle);
  let spaceIndex:ReturnType<typeof createOccupancy>,pointerInside=false,ghostCameraStamp='';
  let world: World, doc: Document, prepared: ReturnType<typeof prepareWorld>, grid: ReturnType<typeof lattice>, worldReady=false;
  let selectedKeys=new Set<string>(),rangePreview:Set<string>|undefined;
  const selectionMarked=(id:string)=>rangePreview?.has(id)??selectedKeys.has(id);
  let selected: readonly Origin[] = [], selectedEdges: readonly Edge[] = [], filter: ReadonlySet<string> | undefined;
  let fullRenderPending=false;
  let xrPanel:ReturnType<typeof createXRWorldPanel>|undefined;
  let xrInputTask:(()=>void)|undefined;
  const queuePointerFrame=(run:()=>void)=>{if(!xrPanel?.active)return requestAnimationFrame(run);xrInputTask=run;return -1;};
  const cancelPointerFrame=(id:number)=>{if(id===-1)xrInputTask=undefined;else cancelAnimationFrame(id);};
  const scheduler=createRenderScheduler(now=>{if(xrPanel?.active)return;const full=fullRenderPending;fullRenderPending=false;if(full||!pipeline.renderWallpaperOnly())renderFrame(now);});
  const renderScheduler={request(interactive=false){fullRenderPending=true;if(!xrPanel?.active)scheduler.request(interactive);},cancel(){fullRenderPending=false;scheduler.cancel();}};
  let scale = 1, inputFrame = 0, hover: string | undefined, lastPoint: Point | undefined, picks: T.Object3D[] = [];
  let mountedWorld: World | undefined,omnic:OmnicSurface|undefined,omnicGesture:{surface:OmnicSurface;id:number;bounds:OmnicSurface['bounds']}|undefined;
  const omnicPoint=new T.Vector3(),omnicCenter=new T.Vector3(),omnicQuaternion=new T.Quaternion(),omnicScale=new T.Vector3();
  function editPoint(event:PointerEvent|MouseEvent,surface:OmnicSurface,inside=false){
    if(surface.worldInput===false)return;
    const origin=surface.origin,visual=origin&&visuals.get(key(origin));if(!visual?.group.visible||!visual.object?.visible)return;
    pointer({x:event.clientX,y:event.clientY});visual.object.getWorldPosition(omnicCenter);visual.object.getWorldQuaternion(omnicQuaternion);visual.object.getWorldScale(omnicScale);
    if(!ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(0,0,1).applyQuaternion(omnicQuaternion),omnicCenter),omnicPoint))return;
    omnicPoint.sub(omnicCenter).applyQuaternion(omnicQuaternion.invert()).divide(omnicScale);if(inside&&(Math.abs(omnicPoint.x)>.5||Math.abs(omnicPoint.y)>.5))return;const bounds=omnicGesture?.bounds??surface.bounds,point=glyphSurfacePoint(bounds,omnicPoint),depth=omnicCenter.clone().applyMatrix4(camera.matrixWorldInverse).z;return {...point,scenePerPixel:Math.abs(2*depth*Math.tan(camera.fov*Math.PI/360)/canvas.clientHeight/omnicScale.y)*Math.max(bounds.width,bounds.height)};
  }
  function cancelOmnic(){if(!omnicGesture)return false;const surface=omnicGesture.surface;omnicGesture=undefined;surface.cancel();controls.enabled=!drive.active;request();return true;}
  let glyphs:ReturnType<typeof createGlyphPresentation>,glyphFrame=0;
  function glyph(visual:Visual,now=0){
    const editing=omnic?.origin&&sameOrigin(omnic.origin,visual.node.origin)?omnic.preview:undefined;
    if(visual.object?.userData.omnic&&visual.object.userData.glyphKey&&!visual.object.userData.motion&&!editing)return false;
    const result=glyphs?.(visual.actual,now/1000,editing);if(!result){if(visual.object?.userData.omnic){visual.presentation.remove(visual.object);disposeVisual(visual.object);visual.object=undefined;}return false;}
    if(visual.object?.userData.glyphKey!==result.key){
      const previousPosition=visual.object?.position.clone();
      if(visual.object){visual.presentation.remove(visual.object);disposeVisual(visual.object);}
      visual.object=visualObject({...visual.actual.visual,assetId:result.asset.id,character:undefined},[result.asset],text=>label(text),request,{},RENDER_BUDGET.omnicTextureEdge);
      if(previousPosition)visual.object.position.copy(previousPosition);
      visual.object.userData.glyphKey=result.key;visual.object.userData.omnic=true;visual.object.userData.motion=result.motion;visual.object.userData.origin=visual.node.origin;visual.object.scale.setScalar(visual.actual.visual?.size??1.4);visual.presentation.add(visual.object);
      if(!editing&&!result.motion){
        for(const child of visual.object.children)if(child.userData.vectorGlyph)for(const mesh of child.children)if(mesh instanceof T.Mesh&&!Array.isArray(mesh.material)){
          visual.object.userData.omnicGlowMaterial=mesh.material;
          spatialPaint.applyGlow(mesh.material,ruleAutoGlow(world.appearance?.imageColors?.default,'nodeGlow'));
        }
      }
    }
    visual.object.quaternion.identity();return result.motion;
  }
  let drivingOrigins:readonly Origin[]=[];
  const drive = createNavigatorDrive({ hosts: () => visuals,
    constrain:(_id,p)=>{const frame=activeAxis();if(!frame)return p;if(!hasOriginDirections(frame))return;const position=axisPoint(world,frame,operationSlot(world,frame,[p.x/scale,p.y/scale,p.z/scale]));return {x:position[0]*scale,y:position[1]*scale,z:position[2]*scale};},
    commit(id, position) { const result = input.park(visuals.get(id)!.node.origin, vector({x:position.x / scale,y:position.y / scale,z:position.z / scale}),drivingOrigins); return geometry(result); },
  });
  const connectors:{key:string;source:Origin;line:T.Line<T.BufferGeometry,T.LineBasicMaterial>;arrow:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>}[]=[];
  const pipeline=createPipeline(renderer,scene,camera,()=>renderScheduler.request(),()=>{if(xrPanel?.active)fullRenderPending=true;else scheduler.request();}),session=createSceneSession(pipeline.wallpaper,input.feedback);
  if(import.meta.env.DEV)Object.assign(window,{omniumRippleAudit:()=>pipeline.wallpaper.rippleMetrics()});
  let fontRevision=0,pushDirty=false,pushSignature='',pushRevision=0,relocationPin:string|undefined;const relocating=new Set<string>();
  document.fonts.addEventListener('loadingdone',()=>{fontRevision++;if(world)update(world,selected,filter,selectedEdges);});
  const displayed=(v:Visual)=>v.group.getWorldPosition(new T.Vector3());
  function refreshContours(){
    for(const v of visuals.values()){
      const content=v.group.visible&&(v.text.visible||!!v.object?.visible);
      if(!content){v.contour.outline.visible=v.contour.hit.visible=false;continue;}
      const signature=JSON.stringify([v.text.visible,v.text.material.map?.uuid,v.text.scale.toArray(),v.text.position.toArray(),v.object?.visible,v.object?.userData.glyphKey,v.object?.userData.contourVersion,v.object?.scale.toArray(),scale]);
      if(signature!==v.contourKey){
        v.contourKey=signature;const points=convexHull([...(v.text.visible?collectContentHull(v.text):[]),...(v.object?.visible?collectContentHull(v.object):[])]);
        const shapeKey=JSON.stringify([scale,points.map(p=>[Math.round(p.x*1e6),Math.round(p.y*1e6)])]);if(shapeKey!==v.contourShapeKey){v.contourShapeKey=shapeKey;v.contour.update(points,scale);pushDirty=true;}
      }
      v.contour.outline.visible=v.contour.hit.visible=v.contour.points.length>=3;

    }
  }
  function resolveContentPush(windowMove=false){
    if(!pushDirty||gesture||navigation.active||drive.active||nudging.active||connectorDrag||boundRotation.active)return;
    pushDirty=false;camera.updateMatrixWorld();
    const width=canvas.clientWidth,height=canvas.clientHeight;if(!width||!height)return;
    // With only spheres there is no contour collision to solve. Avoid
    // building a 32-point envelope per node. Clear any previous offsets.
    let content=!windowMove;
    if(windowMove)for(const v of visuals.values())if(v.group.visible&&v.contour.outline.visible){content=true;break;}
    if(!content){
      for(const v of visuals.values())v.host.position.set(0,0,0);
      pushRevision++;relocationPin=undefined;
      connections();rebuildPicks();return true;
    }
    const unit=(v:Visual)=>Math.max(.00001,-v.group.position.clone().applyMatrix4(camera.matrixWorldInverse).z)*2*Math.tan(T.MathUtils.degToRad(camera.fov/2))/height;
    const bodies:ContourBody[]=[],units=new Map<string,number>(),fixed=new Set([...input.committedSelection().map(key),...(world.axes??[]).flatMap(frame=>frame.ends.map(key))]);
    for(const [id,v]of visuals){if(!v.group.visible)continue;const p=v.group.position.clone().project(camera);if(p.z< -1||p.z>1)continue;
      const u=unit(v),points=v.contour.outline.visible?v.contour.points:contentEnvelope([{x:0,y:0}],scale*.5,32);
      bodies.push({id,fixed:fixed.has(id),passive:!v.contour.outline.visible,x:(p.x+1)*width/2,y:(1-p.y)*height/2,points:points.map(q=>({x:q.x/u,y:-q.y/u}))});units.set(id,u);
    }
    // Expansion is anchored to the selected node's canonical position. A
    // previous display offset or an unrelated hovered node cannot move its root.
    const activeId=relocationPin??(input.committedSelection().length?key(input.committedSelection().at(-1)!):undefined),active=activeId?visuals.get(activeId):undefined,pinned=active?.group.visible?active.group.position.clone().project(camera):undefined;
    const pin=active&&pinned&&units.has(activeId!)?{id:activeId!,x:(pinned.x+1)*width/2,y:(1-pinned.y)*height/2}:undefined;
    const hasContent=bodies.some(b=>visuals.get(b.id)!.contour.outline.visible),positions=hasContent?pushContours(bodies,pin,0):new Map();
    const right=new T.Vector3(1,0,0).applyQuaternion(camera.quaternion),up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion);
    for(const v of visuals.values())v.host.position.set(0,0,0);
    for(const body of bodies){const point=positions.get(body.id);if(!point)continue;const v=visuals.get(body.id)!,u=units.get(body.id)!;v.host.position.copy(right).multiplyScalar((point.x-body.x)*u).addScaledVector(up,(body.y-point.y)*u);}
    pushRevision++;relocationPin=undefined;
    connections();rebuildPicks();return true;
  }
  let contentsFaceCamera=false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function request(){pipeline.refreshTextCenter();renderScheduler.request();}
  function renderFrame(now:number){
      if(pendingAppearance){const next=pendingAppearance;pendingAppearance=undefined;applyAppearance(next);}
      if(gesture?.mode==='move'||drive.active||relocating.size)refreshWindowOcclusionAndPresent();
      const carrierPulse=reduced.matches?0:(Math.sin(now/1000*Math.PI*1.5)+1)/2;
      for (const [id,visual] of visuals) {orientNodeContent(visual.presentation.quaternion,camera.quaternion,visual.group.quaternion,contentsFaceCamera);const marked=selectionMarked(id);if(marked||visual.body.userData.selectionPulse){visual.body.scale.setScalar(scale*(marked?1+carrierPulse*.08:1));visual.body.material.color.set(visual.actual.color).multiplyScalar(marked?(.8+carrierPulse*.4):1);visual.body.userData.selectionPulse=marked;}}
      for (const child of edges.children) if (child instanceof T.Mesh && child.userData.isLabel && child.userData.ends) {
        const [a,b] = child.userData.ends as T.Vector3[], p = a.clone().project(camera), q = b.clone().project(camera);
        let angle = Math.atan2((q.x - p.x) * camera.aspect, q.y - p.y); const reversed = angle > Math.PI / 2 || angle < -Math.PI / 2;
        if (reversed) angle += angle > 0 ? -Math.PI : Math.PI; child.quaternion.copy(camera.quaternion).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),angle));
      }
      axisView.orient(camera);
      camera.updateMatrixWorld();
      navigator.orientation.copy(camera.quaternion);
      let animated=false;if(omnic?.origin){const visual=visuals.get(key(omnic.origin));if(visual?.group.visible&&visual.object?.visible)glyph(visual,now);}
      if(now-glyphFrame>=1000/RENDER_BUDGET.omnicFps){glyphFrame=now;let sources=0;for(const visual of visuals.values())if(visual.group.visible&&visual.object?.visible&&visual.object.userData.motion){if(visual.object?.userData.omnic&&sources++>=RENDER_BUDGET.omnicSceneSources)continue;animated= glyph(visual,now)||animated;}}
      for(const visual of visuals.values())if(visual.object?.userData.omnic&&visual.object.visible)visual.object.quaternion.identity();
      refreshContours();resolveContentPush();
      const outlinePulse=reduced.matches?.5:(Math.sin(now/1000*Math.PI*1.5)+1)/2;
      for(const [id,visual]of visuals)if(visual.contour.outline.visible){const outline=visual.contour.outline;outline.quaternion.identity();outline.scale.setScalar(selectionMarked(id)?1+outlinePulse*.1:1);}
      boundRotation.render();
      edges.visible=!navigation.active&&!(gesture?.dragged&&gesture.mode==='move');
      const cameraStamp=`${camera.matrixWorld.elements.join(',')}/${camera.aspect}/${scale}`;if(cameraStamp!==ghostCameraStamp){ghostCameraStamp=cameraStamp;pipeline.refreshTextCenter();if(pointerInside&&!gesture&&!navigation.active&&!drive.active&&!axisPicking&&lastPoint)processPointer();}
      if(!world.activeAxis)axisView.update(operationWorld(),scale);if(xrPanel?.active)xrPanel.drawWorld();else pipeline.render();
      if((animated||[...visuals.values()].some(v=>v.group.visible&&v.object?.visible&&v.object.userData.motion))&&!document.hidden)renderScheduler.request();
      if ((selected.length||rangePreview?.size) && !reduced.matches && !document.hidden) renderScheduler.request();
  }
  const resizeWorld=()=>{const box=host.getBoundingClientRect();if(!xrPanel?.active)pipeline.resize(box.width,box.height);camera.aspect=box.width/Math.max(1,box.height);camera.updateProjectionMatrix();request();};
  const resize=new ResizeObserver(resizeWorld);resize.observe(host);
  xrPanel=createXRWorldPanel(renderer,scene,camera,{
   start(){scheduler.cancel();fullRenderPending=true;if(inputFrame){cancelPointerFrame(inputFrame);inputFrame=0;}},
   frame(time){const task=xrInputTask;xrInputTask=undefined;task?.();if(fullRenderPending){fullRenderPending=false;renderFrame(time);}},
   end(){xrInputTask=undefined;if(inputFrame){cancelPointerFrame(inputFrame);inputFrame=0;}resizeWorld();},
   feedback:input.feedback,
  });
  controls.addEventListener('change', () => { navigator.orientation.copy(camera.quaternion);refreshWindowOcclusionAndPresent();request(); });
  function pointer(p: Point) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((p.x-r.left)/r.width*2-1, -(p.y-r.top)/r.height*2+1), camera); }
  function pointed(p: Point, exclude?: ReadonlySet<string>, nodesOnly=false): { origin?: Origin; edge?: Edge;axis?:string;axisIndex?:number } {
    pointer(p); ray.params.Line!.threshold = scale * .15;
    if(!nodesOnly){const axis=pickAxisSegment(p,axisView.picks,camera,canvas.getBoundingClientRect());if(axis)return axis;}
    let axis:string|undefined,axisIndex:number|undefined,marker:string|undefined;
    for (const hit of ray.intersectObjects(picks, true)) {
      if(!hit.object.visible)continue;
      if(hit.object instanceof T.Line&&hit.object.userData.axisIndex!==undefined)continue;
      if(nodesOnly&&hit.object.userData.axis)continue;
      if(hit.object.userData.originMarker){marker=hit.object.userData.axis;continue;}
      if(hit.object.userData.axis){if(hit.object.userData.axisIndex===undefined)return {axis:hit.object.userData.axis};if(axis===undefined){axis=hit.object.userData.axis;axisIndex=hit.object.userData.axisIndex;}continue;}
      let owner: T.Object3D | null = hit.object;
      while (owner && !owner.userData.origin && !owner.userData.edge) owner = owner.parent;
      if (owner?.userData.origin) { if (exclude?.has(key(owner.userData.origin))) continue; return { origin: owner.userData.origin }; }
      if (owner?.userData.edge && !exclude) return { edge: owner.userData.edge };
    }
    return axis||marker?{axis:axis??marker,axisIndex}:{};
  }
  function at(p: Point, anchor = controls.target) {
    pointer(p); const result = ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()), anchor), new T.Vector3()); return result ?? anchor.clone();
  }
  function locatePosition(origin:Origin){return world.nodes.find(node=>sameOrigin(node.origin,origin))?.position;}
  const projectionRejection='Cannot project onto the drawing plane. Press P to face it.';let projectionIssue:string|undefined;
  function axisPlanePoint(p:Point,frame:AxisFrame){
    pointer(p);const index=projectionAxis(frame,xyz(camera.getWorldDirection(new T.Vector3()))),normal=new T.Vector3(...[frame.x,frame.y,frame.z][index]),center=new T.Vector3(...axisCenter(world,frame));if(pointOfView)center.addScaledVector(normal,-(nodeViewDepth??0));center.multiplyScalar(scale);const hit=intersectDrawingPlane(ray.ray,normal,center);projectionIssue=hit?undefined:projectionRejection;return hit??center;
  }
  function nearAxis(_p:Point,position:Vec3){const frame=activeAxis();if(!frame||!hasOriginDirections(frame))return;return {frame,point:axisPoint(world,frame,operationSlot(world,frame,position))};}

  function creationPoint(p: Point) {
    const frame=activeAxis();if(frame){const position=xyz(axisPlanePoint(p,frame).divideScalar(scale));if(projectionIssue)throw Error(projectionIssue);return axisPoint(world,frame,operationSlot(world,frame,position));}
    pointer(p); const orientation = latticeFrame(camera.quaternion), normal = new T.Vector3(0,0,1).applyQuaternion(orientation);
    const hit = ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(normal, controls.target), new T.Vector3());
    return xyz((hit ?? controls.target).clone().divideScalar(scale));
  }
  function rebuildPicks() {
    picks = [...axisView.picks];
    for (const [id, visual] of visuals) if (visual.group.visible && !drive.owns(id)) { picks.push(visual.contour.hit.visible?visual.contour.hit:visual.slot); }
    for (const child of edges.children) if (child.userData.edge) picks.push(child);
  }
  function hoverPresentation(){const edgeKey=selectedEdges[0]?JSON.stringify(selectedEdges[0]):undefined;for(const connector of connectors){const active=edgeKey===connector.key;if(connector.line.userData.highlighted!==active){connector.line.userData.highlighted=active;connector.line.material.opacity=connector.arrow.material.opacity=active?1:connector.line.userData.baseOpacity;connector.line.material.color.set(active?'#ffb000':connector.line.userData.baseColor);for(const mesh of [connector.line,connector.arrow])spatialPaint.apply(mesh.material,!active&&connector.line.userData.spatialAutomatic,connector.line.userData.spatialBrightness,'binders');}}request();}
  let movementVisible=false;
  let visibleGraph=false;
  const windowOccludedNodes=new Set<string>();
  function refreshNodeVisibility(){movementVisible=drive.active||relocating.size>0;axisView.setVisible(!isolation.hidesAll||movementVisible);visibleGraph=false;for(const visual of visuals.values()){visual.group.visible=visibility(visual.node);visibleGraph||=visual.group.visible;}}
  function refreshWindowOcclusion(){
    camera.updateMatrixWorld();
    const canvasRect=canvas.getBoundingClientRect();
    const windows=Array.from(document.querySelectorAll<HTMLElement>('[data-registered-window]')).flatMap(root=>{
      const style=getComputedStyle(root),rect=root.getBoundingClientRect();
      return style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0||!root.getClientRects().length||rect.width<=0||rect.height<=0?[]:[{left:rect.left,top:rect.top,width:rect.width,height:rect.height}];
    });
    const next=new Set<string>();
    if(windows.length){
      const projected=new T.Vector3(),viewport={left:canvasRect.left,top:canvasRect.top,width:canvasRect.width,height:canvasRect.height};
      for(const [id,visual] of visuals){
        visual.body.getWorldPosition(projected).project(camera);
        if(pointCoveredByWindow(projected,viewport,windows))next.add(id);
      }
    }
    if(next.size===windowOccludedNodes.size&&[...next].every(id=>windowOccludedNodes.has(id)))return false;
    windowOccludedNodes.clear();for(const id of next)windowOccludedNodes.add(id);
    return true;
  }
  function refreshWindowOcclusionAndPresent(){
    if(!worldReady||!refreshWindowOcclusion())return false;
    refreshNodeVisibility();
    if(document.documentElement.hasAttribute('data-window-repositioning'))presentation(true);
    else{connections();presentation();}
    return true;
  }
  const observedWindowRoots=new Map<HTMLElement,MutationObserver>();
  const windowBoundsObserver=new ResizeObserver(()=>refreshWindowOcclusionAndPresent());
  function syncRegisteredWindows(){
    const current=new Set(document.querySelectorAll<HTMLElement>('[data-registered-window]'));
    for(const [root,observer] of observedWindowRoots)if(!current.has(root)){observer.disconnect();windowBoundsObserver.unobserve(root);observedWindowRoots.delete(root);}
    for(const root of current)if(!observedWindowRoots.has(root)){
      const observer=new MutationObserver(()=>refreshWindowOcclusionAndPresent());
      observer.observe(root,{attributes:true,attributeFilter:['style','class','hidden']});
      observedWindowRoots.set(root,observer);windowBoundsObserver.observe(root);
    }
    refreshWindowOcclusionAndPresent();
  }
  const windowRegistryObserver=new MutationObserver(syncRegisteredWindows);
  windowRegistryObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-registered-window']});
  syncRegisteredWindows();
  window.addEventListener('resize',refreshWindowOcclusionAndPresent);
  window.addEventListener('scroll',refreshWindowOcclusionAndPresent,true);
  window.visualViewport?.addEventListener('resize',refreshWindowOcclusionAndPresent);
  window.visualViewport?.addEventListener('scroll',refreshWindowOcclusionAndPresent);
  refreshWindowOcclusion();
  let aiContextStates=new Map<string,ConnectedChatIndicators>();
  let aiBadgeTexts=new Map<string,string>();
  let aiStatusWorld:World|undefined;
  let aiDependencies=new Map<string,Set<string>>();
  function updateAIIndicators(candidate:World,changedNodes?:ReadonlySet<string>){
    if(aiStatusWorld!==candidate){
      const owners=new Map<string,Origin>();
      for(const relation of candidate.relationships??[])if((relation.kind==='ai-delta'||relation.kind==='ai-delta-frozen')&&relation.from.mode==='follow')owners.set(key(relation.from.origin),relation.from.origin);
      const states=new Map<string,ConnectedChatIndicators>(),dependencies=new Map<string,Set<string>>();
      const nodes=new Map(candidate.nodes.map(node=>[key(node.origin),node]));
      for(const [ownerKey,owner] of owners){
        const previous=aiDependencies.get(ownerKey);
        if(changedNodes&&previous&&![...changedNodes].some(id=>previous.has(id))){const state=aiContextStates.get(ownerKey);if(state){states.set(ownerKey,state);dependencies.set(ownerKey,previous);continue;}}
        const state=connectedChatIndicators(candidate,owner);if(!state)continue;states.set(ownerKey,state);
        const ids=new Set<string>();
        for(const source of state.sources){let node=nodes.get(key(source.origin));while(node&&!ids.has(key(node.origin))){ids.add(key(node.origin));node=node.variantOf?nodes.get(key(node.variantOf)):undefined;}}
        for(const relation of candidate.relationships??[])if((relation.kind==='ai-delta'||relation.kind==='ai-delta-frozen')&&relation.from.mode==='follow'&&sameOrigin(relation.from.origin,owner)&&relation.to.mode==='follow')ids.add(key(relation.to.origin));
        dependencies.set(ownerKey,ids);
      }
      aiContextStates=states;aiDependencies=dependencies;aiStatusWorld=candidate;
    }
    const badges=new Map<string,string>(),aggregate=new Map<string,{included:number;partial:number;excluded:number;marked:number;stale:number;pending:number}>();
    for(const [ownerKey,state] of aiContextStates){
      const owner=JSON.parse(ownerKey) as Origin;
      let included=0,partial=0,excluded=0,marked=0,stale=0,pending=0;
      for(const source of state.sources){
        if(source.inclusion==='included')included++;else if(source.inclusion==='partial')partial++;else excluded++;
        if(source.cacheTtl&&source.inclusion!=='excluded')marked++;if(source.stale)stale++;
        const count=input.aiReviewCounts(owner,source.origin).owner;pending+=count;
        const sourceKey=key(source.origin),counts=aggregate.get(sourceKey)??{included:0,partial:0,excluded:0,marked:0,stale:0,pending:0};
        counts[source.inclusion]++;if(source.cacheTtl&&source.inclusion!=='excluded')counts.marked++;if(source.stale)counts.stale++;counts.pending+=count;
        aggregate.set(sourceKey,counts);
      }
      const parts=[state.frozen?'Frozen':'Live',state.invalid?'Invalid Delta':'',included?'●'+included:'',partial?'◐'+partial:'',excluded?'○'+excluded:'',marked?'◷'+marked:'',stale?'!'+stale:'',pending?'✎'+pending:''].filter(Boolean);
      badges.set(ownerKey,'AI '+parts.join(' '));
    }
    for(const [sourceKey,counts] of aggregate){
      const parts=[counts.included?'●'+counts.included:'',counts.partial?'◐'+counts.partial:'',counts.excluded?'○'+counts.excluded:'',counts.marked?'◷'+counts.marked:'',counts.stale?'!'+counts.stale:'',counts.pending?'✎'+counts.pending:''].filter(Boolean);
      if(parts.length)badges.set(sourceKey,[badges.get(sourceKey),'Source '+parts.join(' ')].filter(Boolean).join(' · '));
    }
    aiBadgeTexts=badges;
  }
  function updateAIBadge(id:string,visual:Visual,textPaint:Paint){
    const text=aiBadgeTexts.get(id)??'',geometryKey=labelGeometryKey(textPaint,fontRevision);
    if(visual.aiBadgeText!==text||visual.aiBadgeGeometryKey!==geometryKey){
      if(visual.aiBadge){visual.presentation.remove(visual.aiBadge);disposeLabel(visual.aiBadge);visual.aiBadge=undefined;}
      if(text){visual.aiBadge=label(text,textPaint);visual.aiBadge.scale.multiplyScalar(.45);visual.aiBadge.userData.requestRender=request;visual.presentation.add(visual.aiBadge);}
      visual.aiBadgeText=text;visual.aiBadgeGeometryKey=geometryKey;
    }
    if(visual.aiBadge){updateLabelPaint(visual.aiBadge,textPaint);visual.aiBadge.position.set(0,scale*1.35,0);visual.aiBadge.visible=visual.group.visible;}
  }
  function presentation(occlusionChanged=false) {
    if(movementVisible!==(drive.active||relocating.size>0)){refreshNodeVisibility();connections();}
    for (const [id,v] of visuals) {
      const chosen=selectedKeys.has(id),show=nodeContentVisible(retained,id,world.settings?.names,chosen,hover===id,relocating.has(id)||drive.owns(id));
      v.text.visible=!!v.caption.trim()&&show&&v.actual.visual?.showText!==false;
      if(v.aiBadge)v.aiBadge.visible=!!v.aiBadgeText&&v.group.visible;
      if(v.group.visible&&show)glyph(v,performance.now());
      if(v.object)v.object.visible=show;
      if(!show&&v.object?.userData.omnic){v.presentation.remove(v.object);disposeVisual(v.object);v.object=undefined;}
      const glyphVisible=!!v.object?.visible,textVisible=v.text.visible;
      v.text.position.y=glyphVisible&&textVisible?-((v.actual.visual?.size??1.4)+.3)/2:0;
      if(v.object)v.object.position.y=glyphVisible&&textVisible?(v.text.scale.y+.3)/2:0;
      v.body.visible=!(textVisible||glyphVisible);v.contour.outline.material.color.set(v.actual.color);
    }
    const signature=JSON.stringify([world.activeAxis,(world.axes??[]).map(frame=>frame.ends),input.committedSelection().map(key),[...visuals].map(([id,v])=>[id,v.group.visible,v.group.position.toArray(),v.text.visible,!!v.object?.visible,v.caption,v.textKey,v.visualKey])]);
    if(signature!==pushSignature){pushSignature=signature;pushDirty=true;}
    refreshContours();
    // Occlusion can move content. Build connectors once at their final
    // endpoints, or use the current endpoints while a gesture defers layout.
    if(!occlusionChanged||!resolveContentPush(true)){
      if(occlusionChanged)connections();
      rebuildPicks();
    }
    request();
  }
  const edgeCaptions=new Map<string,{mesh:ReturnType<typeof label>;geometryKey:string}>();
  function clearEdges() {
    connectors.length=0;
    for (const child of [...edges.children]) {
      if (!(child instanceof T.Mesh && child.userData.isLabel)) { const item = child as T.Line; item.geometry?.dispose(); for (const m of Array.isArray(item.material) ? item.material : [item.material]) m.dispose(); }
      edges.remove(child);
    }
  }
  const spatialPaint=createWorldSpatialPaint();
  const manualSurface=(node:Structure)=>!!(node.colorOverride||node.variantOf&&node.overrides?.includes('color')||node.color!==defaults.color);
  const automaticSurface=(candidate:World,node:Structure)=>
    ruleAuto(candidate.appearance?.imageColors?.default,'nodes')&&!manualSurface(node);
  function updateSpatialField(candidate:World){
    const rule=candidate.appearance?.imageColors?.default;
    pipeline.setGlowPalette(rule?.enabled?candidate.appearance?.text?.palette:undefined,ruleAutoGlow(rule,'nodeGlow')||ruleAutoGlow(rule,'binderGlow'),ruleAutoGlow(rule,'nodeGlow'));
    const selectedPatterns=patternSourceTargets(rule,candidate.appearance?.text?.palette,['nodes','binders','nodeGlow','binderGlow']);
    spatialPaint.update(ruleAuto(rule,'nodes')||ruleAuto(rule,'binders')||ruleAuto(rule,'textGlow')?candidate.appearance?.text?.palette:undefined,selectedPatterns,{nodeGlow:ruleAutoGlow(rule,'nodeGlow'),binderGlow:ruleAutoGlow(rule,'binderGlow')});
  }
  function connection(source: Structure, target: Structure, text: string, edge: Edge,readPaint:ReturnType<typeof connectorPaintReader>,textPaint:ReturnType<typeof worldTextPaint>) {
    const aVisual = visuals.get(key(source.origin)), bVisual = visuals.get(key(target.origin));
    if (!aVisual?.group.visible || !bVisual?.group.visible) return;
    const active = selectedEdges.some(value => JSON.stringify(value) === JSON.stringify(edge));
    const ac=nodeCenter(aVisual),bc=nodeCenter(bVisual),direction=bc.clone().sub(ac).normalize(),a=nodeEdge(aVisual,bc),b=nodeEdge(bVisual,ac),length=b.clone().sub(a).dot(direction);if(length<1e-6)return;
    const paint=readPaint(source);
    const sourcePaint=paint;
    const automatic=sourcePaint.spatialAutomatic;
    const material = new T.LineBasicMaterial({ color:active?'#ffb000':paint.color,opacity:active?1:paint.opacity,transparent:true,depthWrite:false,linewidth: active ? 2 : 1 });
    const arrowSize=Math.min(scale*.2,length*.4),side = direction.clone().cross(camera.position.clone().sub(b)).normalize().multiplyScalar(arrowSize*.5), back = b.clone().addScaledVector(direction,-arrowSize);
    const line = new T.Line(new T.BufferGeometry().setFromPoints([a,back]), material);line.userData.edge=edge;line.userData.glowIntensity=paint.glow;edges.add(line);
    const arrow = new T.Mesh(new T.BufferGeometry().setFromPoints([back.clone().add(side),b,back.clone().sub(side)]),new T.MeshBasicMaterial({color:material.color,opacity:material.opacity,transparent:true,side:T.DoubleSide,depthWrite:false})); arrow.userData.edge = edge;arrow.userData.glowIntensity=paint.glow; edges.add(arrow);
    spatialPaint.apply(material,!active&&automatic,sourcePaint.brightness,'binders');
    spatialPaint.apply(arrow.material,!active&&automatic,sourcePaint.brightness,'binders');
    const autoGlow=ruleAutoGlow(world.appearance?.imageColors?.default,'binderGlow');
    spatialPaint.applyGlow(material,autoGlow,'binderGlow');spatialPaint.applyGlow(arrow.material,autoGlow,'binderGlow');
    const displayText=aiEdgeText(edge)??text;
    if(displayText)updateEdgeCaption(edge,displayText,a,b,textPaint);
    line.userData.glowColor=arrow.userData.glowColor=paint.glowColor;arrow.userData.glowIntensity=paint.glow;line.userData.baseColor=paint.color;line.userData.baseOpacity=paint.opacity;line.userData.spatialAutomatic=automatic;line.userData.spatialBrightness=sourcePaint.brightness;
    connectors.push({key:JSON.stringify(edge),source:source.origin,line,arrow});
  }
  function aiEdgeText(edge:Edge){
    if(edge.kind!=='relationship')return undefined;
    const relation=world.relationships?.[edge.index];
    if(!relation||relation.from.mode!=='follow'||relation.to.mode!=='follow')return undefined;
    const state=aiContextStates.get(key(relation.from.origin));if(!state)return undefined;
    if(relation.kind==='ai-delta'||relation.kind==='ai-delta-frozen')return [state.frozen?'Frozen':'Live',state.invalid?'!':''].filter(Boolean).join(' ');
    if(relation.kind!=='ai-context'&&relation.kind!=='ai-context-off')return undefined;
    const target=relation.to.origin,source=state.sources.find(item=>sameOrigin(item.origin,target));if(!source)return undefined;
    const pending=input.aiReviewCounts(relation.from.origin,target).owner;
    return [source.inclusion==='included'?'●':source.inclusion==='partial'?'◐':'○',source.inclusion!=='excluded'?(source.cacheTtl?'◷'+source.cacheTtl:source.cachePrefix?'◷prefix':''):'',source.stale||source.invalid?'!':'',pending?'✎'+pending:''].filter(Boolean).join(' ');
  }
  function updateEdgeCaption(edge:Edge,text:string,a:T.Vector3,b:T.Vector3,textPaint:ReturnType<typeof worldTextPaint>){
    const id=JSON.stringify(edge),geometryKey=JSON.stringify([text,labelGeometryKey(world.appearance?.text,fontRevision)]);let cached=edgeCaptions.get(id);
    if(cached?.geometryKey!==geometryKey){if(cached){edges.remove(cached.mesh);disposeLabel(cached.mesh);}const mesh=label(text,world.appearance?.text);mesh.userData.requestRender=request;mesh.scale.multiplyScalar(.65);cached={mesh,geometryKey};edgeCaptions.set(id,cached);}
    const caption=cached.mesh;updateLabelPaint(caption,textPaint);caption.position.copy(a.clone().add(b).multiplyScalar(.5));caption.userData.edge=edge;caption.userData.ends=[a,b];if(caption.parent!==edges)edges.add(caption);
  }
  function refreshAIStatus(changedNodes?:ReadonlySet<string>){
    if(!aiContextStates.size)return;
    const old=aiBadgeTexts;updateAIIndicators(world,changedNodes);
    const nodes=new Map(world.nodes.map(node=>[key(node.origin),node]));
    for(const id of new Set([...old.keys(),...aiBadgeTexts.keys()])){const visual=visuals.get(id);if(visual&&old.get(id)!==aiBadgeTexts.get(id))updateAIBadge(id,visual,nodeTextPaint(world,visual.actual,origin=>nodes.get(key(origin))));}
    const textPaint=worldTextPaint(world);
    for(const {mesh} of edgeCaptions.values()){
      const edge=mesh.userData.edge as Edge,caption=aiEdgeText(edge);if(caption===undefined)continue;
      const [a,b]=mesh.userData.ends as [T.Vector3,T.Vector3];updateEdgeCaption(edge,caption,a,b,textPaint);
    }
    rebuildPicks();request();
  }
  function connections() {
    clearEdges();
    const readPaint=connectorPaintReader(world),textPaint=worldTextPaint(world);
    for(const edge of worldConnections(world,prepared))connection(edge.source,edge.target,edge.text,edge.edge,readPaint,textPaint);
    for(const [id,cached]of edgeCaptions)if(cached.mesh.parent!==edges){disposeLabel(cached.mesh);edgeCaptions.delete(id);}
  }
  function visibility(node: Structure) {
    return !windowOccludedNodes.has(key(node.origin))&&nodeVisible(node,{parent:origin=>visuals.get(key(origin))?.node,variants,pointOfView,reveal:movementVisible,isolation:movementVisible?undefined:isolation.visible(world),filter});
  }
  function styleVisual(visual:Visual,actual:Structure,textPaint:Paint,candidate:World,inheritedNode:Structure){
    visual.actual=actual;updateLabelPaint(visual.text,textPaint);if(visual.aiBadge)updateLabelPaint(visual.aiBadge,textPaint);
    if(actual.visual?.character)visual.object?.userData.setAppearance?.({textPaint,opacity:1});
    visual.body.material.color.set(actual.color);visual.contour.outline.material.color.set(actual.color);
    const automatic=automaticSurface(candidate,inheritedNode);
    spatialPaint.apply(visual.body.material,automatic,actual.brightness);
    spatialPaint.apply(visual.contour.outline.material,automatic,actual.brightness);
    const autoGlow=ruleAutoGlow(candidate.appearance?.imageColors?.default,'nodeGlow');
    spatialPaint.applyGlow(visual.body.material,autoGlow);spatialPaint.applyGlow(visual.contour.outline.material,autoGlow);
    const glyphMaterial=visual.object?.userData.omnicGlowMaterial as T.Material|undefined;
    if(glyphMaterial)spatialPaint.applyGlow(glyphMaterial,autoGlow);
    const carrierOpacity=1-effectivePaintTuning(candidate.appearance?.text?.palette,'nodes',automatic).transparency;
    visual.contour.outline.material.opacity=carrierOpacity;
    updateAtomicCarrier(visual.body.material,(actual.opacity??defaults.opacity)*carrierOpacity,actual.translucency??defaults.translucency,actual.glow??defaults.glow,actual.translucencyRadius??defaults.translucencyRadius);
    visual.group.userData.glowIntensity=actual.glow??defaults.glow;visual.group.userData.glowColor=actual.glowColor;
  }
  let pendingAppearance:World|undefined,renderedAppearanceInputs:readonly unknown[]|undefined;
  function appearanceInputs(candidate:World){
   const appearance=candidate.appearance,rules=appearance?.imageColors,rule=rules?.default;
   const {palette,...text}=appearance?.text??{};
   return [candidate.nodes,appearance?.nodes,text,worldPaintConsumerInputs(palette),
    rule?.enabled,rule?.paintLocks,rule?.acChannels,rule?.imageV2?.motifMapping,rule?.imageV2?.motifChannels,
    ruleAuto(rule,'nodes'),ruleAuto(rule,'binders'),ruleAuto(rule,'text'),ruleAutoGlow(rule,'nodeGlow'),ruleAutoGlow(rule,'binderGlow'),ruleAutoGlow(rule,'glyphGlow'),rule?.imageV2?.glowTechnique,
    Object.entries(rules??{}).filter(([key])=>key!=='default')] as const;
  }
  function previewPaint(target:VisualTarget,origins:readonly Origin[],patch?:Paint,mode:'manual'|'automatic'='manual'){
    return previewAppearance(patch?paintPreview(world,target,origins,patch,mode):world);
  }
  function previewAppearance(candidate:World=world){
   session.updateRippleInk(candidate);
   // Visibility changes go through update(), which applies the committed paint
   // before presenting the graph. A hidden graph has no live paint consumer.
   if(!visibleGraph){pendingAppearance=undefined;return candidate;}
   const inputs=appearanceInputs(candidate);
   if(sameValue(inputs,renderedAppearanceInputs)){pendingAppearance=undefined;return candidate;}
   pendingAppearance=candidate;renderScheduler.request(true);return candidate;
  }
  function applyAppearance(candidate:World){
    if(!visibleGraph)return;
    const inputs=appearanceInputs(candidate);
    if(sameValue(inputs,renderedAppearanceInputs))return;
    renderedAppearanceInputs=inputs;
    updateSpatialField(candidate);
    const inherit=createInheritanceReader(candidate);
    const text=worldTextPaint(candidate);
    let labelAC=!text.fixedGlow&&!!effectiveMotifGlow(text.palette??text.fieldPalette,'textGlow');
    const nodes=new Map(candidate.nodes.map(node=>[key(node.origin),node]));
    for(const [id,visual]of visuals){const node=nodes.get(id);if(!node)continue;const inheritedNode=inherit(node),actual=resolveNodeAppearance(candidate,inheritedNode);styleVisual(visual,actual,nodeTextPaint(candidate,actual,origin=>nodes.get(key(origin))),candidate,inheritedNode);labelAC ||= !!worldLabelEmission(visual.text.material)?.settings;}
    pipeline.setLabelACActive(labelAC);
    for(const cached of edgeCaptions.values())updateLabelPaint(cached.mesh,text);
    const readPaint=connectorPaintReader(candidate);
    for(const connector of connectors){const node=nodes.get(key(connector.source));if(!node)continue;const paint=readPaint(node);connector.line.userData.baseOpacity=paint.opacity;connector.line.userData.baseColor=paint.color;for(const mesh of [connector.line,connector.arrow]){mesh.material.opacity=connector.line.userData.highlighted?1:paint.opacity;mesh.userData.glowColor=paint.glowColor;mesh.userData.glowIntensity=paint.glow;spatialPaint.applyGlow(mesh.material,ruleAutoGlow(candidate.appearance?.imageColors?.default,'binderGlow'),'binderGlow');mesh.material.color.set(connector.line.userData.highlighted?'#ffb000':paint.color);connector.line.userData.spatialAutomatic=paint.spatialAutomatic;connector.line.userData.spatialBrightness=paint.brightness;spatialPaint.apply(mesh.material,!connector.line.userData.highlighted&&paint.spatialAutomatic,paint.brightness,'binders');} }
  }
  function update(next: World, selection: readonly Origin[], visible?: ReadonlySet<string>, edgeSelection: readonly Edge[] = []) {
    if(world&&next!==world&&boundRotation.active)boundRotation.cancel();
    if(pointOfView&&world){const old=world.nodes.find(node=>sameOrigin(node.origin,pointOfView!)),current=next.nodes.find(node=>sameOrigin(node.origin,pointOfView!));if(!current){pointOfView=undefined;nodeViewDepth=undefined;if(userView){camera.position.fromArray(userView.position);camera.up.fromArray(userView.up);controls.target.fromArray(userView.target);camera.lookAt(controls.target);userView=undefined;rebind();}}else if(old){const delta=new T.Vector3(...current.position.map((n,i)=>n-old.position[i])).multiplyScalar(scale);camera.position.add(delta);controls.target.add(delta);}}
    if(world&&next!==world){navigation.finish(true);nudging.finish(true);if(gesture&&!contentViewChanging)restore();}
    if (drive.active && (next !== mountedWorld || !selection.some(origin => key(origin) === drive.id))) cancelDrive();
    if (world !== next) {spaceIndex=createOccupancy(next.nodes.map(node=>[key(node.origin),point(node.position)] as const));cancelOmnic();const sources=createGlyphPresentation(next,true);if(sources!==glyphs)for(const visual of visuals.values())if(visual.object?.userData.omnic)visual.object.userData.glyphKey=undefined;glyphs=sources; prepared = prepareWorld(next); doc = geometry(next); grid = lattice(next); }
    if(selectionGroup&&(selectionGroup.ids.length!==selection.length||selection.some(id=>!selectionGroup!.ids.includes(key(id)))))selectionGroup=undefined;
    pendingAppearance=undefined;world = next;worldReady=true; selected = selection;selectedKeys=new Set(selection.map(key)); selectedEdges = edgeSelection; filter = visible;
    const nextScale = next.settings?.latticeScale ?? 1;
    if (nextScale !== scale) { const shift = controls.target.clone().multiplyScalar(nextScale/scale-1); controls.target.add(shift); camera.position.add(shift); navigator.rescale(nextScale/scale); scale=nextScale; controls.minDistance=Math.min(.2,scale/4); camera.near=Math.max(1e-9,scale*.001); camera.updateProjectionMatrix(); controls.update(); }
    axisView.update(operationWorld(next),scale);
    const textNodes=new Map(next.nodes.map(node=>[key(node.origin),node])),present=new Set(textNodes.keys());
    for (const [id, visual] of visuals) if (!present.has(id)) { scene.remove(visual.host);visual.contour.dispose(); visual.body.material.dispose(); disposeLabel(visual.text); if(visual.aiBadge)disposeLabel(visual.aiBadge);if (visual.object) disposeVisual(visual.object); visuals.delete(id); }
    updateSpatialField(next);
    updateAIIndicators(next);
    const inherit=createInheritanceReader(next),text=worldTextPaint(next);
    let labelAC=!text.fixedGlow&&!!effectiveMotifGlow(text.palette??text.fieldPalette,'textGlow');
    for (const node of next.nodes) {
      const inheritedNode=inherit(node),actual = resolveNodeAppearance(next,inheritedNode), id=key(node.origin), textPaint=nodeTextPaint(next,actual,origin=>textNodes.get(key(origin))),textKey=labelGeometryKey(textPaint,fontRevision), caption=`${actual.label || (node.invariant ? '⚬' : '')}${node.parts.some(binding => !prepared.resolve(binding).length) ? ' !' : ''}`;
      let visual=visuals.get(id);
      if (!visual) {
        const host=new T.Group(),group=new T.Group(),presentation=new T.Group(),body=new T.Mesh(sphere,atomicCarrierMaterial(actual.color)),slot=new T.Mesh(sphere,slotMaterial),text=label(caption,textPaint);text.userData.requestRender=request;
        registerNodeBody(body);
        const contour=createContentContour();contour.hit.userData.origin=node.origin;
        presentation.add(text,contour.outline,contour.hit);group.add(body,slot,presentation);host.add(group);scene.add(host);visual={node,actual,anchor:group.position,group,host,presentation,body,slot,text,caption,textKey,contour,contourKey:'',contourShapeKey:''};visuals.set(id,visual);

      }
      if (visual.caption!==caption || visual.textKey!==textKey) { visual.presentation.remove(visual.text);disposeLabel(visual.text);visual.text=label(caption,textPaint);visual.text.userData.requestRender=request;visual.presentation.add(visual.text);visual.caption=caption; }
      visual.textKey=textKey;
      updateAIBadge(id,visual,textPaint);
      const visualKey=JSON.stringify([actual.visual ?? null,actual.visual?.character?textKey:null]);
      if (visual.visualKey!==visualKey) {
        if (visual.object) {visual.presentation.remove(visual.object);disposeVisual(visual.object);visual.object=undefined;}
        if (actual.visual?.assetId || actual.visual?.character) {visual.object=visualObject(actual.visual,next.assets??[],text=>{const sprite=label(text,textPaint);sprite.userData.requestRender=request;return sprite;},request);visual.object.scale.setScalar(actual.visual.size??1.4);visual.object.userData.origin=node.origin;visual.presentation.add(visual.object);}
        visual.visualKey=visualKey;
      }
      visual.node=node;visual.group.quaternion.set(node.orientation?.x??0,node.orientation?.y??0,node.orientation?.z??0,node.orientation?.w??1);visual.group.position.copy(new T.Vector3(...vector(cellPoint(grid.cells.get(id)!,scale))));
      visual.body.scale.setScalar(scale);visual.slot.scale.setScalar(scale);
      styleVisual(visual,actual,textPaint,next,inheritedNode);labelAC ||= !!worldLabelEmission(visual.text.material)?.settings;visual.group.userData.origin=node.origin;visual.slot.userData.origin=node.origin;visual.text.userData.origin=node.origin;
      visual.group.visible=true;
    }
    pipeline.setLabelACActive(labelAC);
    if(!sameValue(next.camera,seenCamera)){seenCamera=next.camera;restoreCamera(next.camera);if(universalHistory.comparison.mode!=='before')universalHistory.branches.changed('world.camera.state');}
    refreshWindowOcclusion();refreshNodeVisibility();renderedAppearanceInputs=appearanceInputs(next);
    if(!input.picking()){connectionSource=undefined;connectionLine.visible=false;}connections();presentation();session.update(next,selection[0]);drive.refresh();
  }
  const navigatorOffset = new T.Vector3();
  function aimNavigator(p: Point) {
    navigator.initialize(controls.target);navigator.orientation.copy(camera.quaternion);pointer(p);
    const projected=navigator.project(ray.ray);if(!projected)return;
    navigator.position.copy(projected).add(navigatorOffset.clone().applyQuaternion(navigator.orientation));
    if(drive.active)drive.move(navigator.position.clone().sub(visuals.get(drive.id!)?.host.position??new T.Vector3()));request();
  }
  function mount(origin: Origin,p: Point,origins:readonly Origin[]=[origin]) {
    hover=undefined;selected=input.hover();selectedKeys=new Set(selected.map(key));
    drivingOrigins=[...origins];
    const position=drive.begin(doc,key(origin),1,scale,[...(prepareTranslation(operationWorld(),origins)([0,0,0])?.keys()??[key(origin)])]).add(visuals.get(key(origin))!.host.position);mountedWorld=world;navigator.initialize(position);navigator.position.copy(position);navigator.orientation.copy(camera.quaternion);pointer(p);
    const projected=navigator.project(ray.ray);navigatorOffset.copy(projected?position.clone().sub(projected).applyQuaternion(navigator.orientation.clone().invert()):new T.Vector3());navigatorOffset.z=0;
    controls.enabled=false;if(origins.length===1)input.pick(origin,false,false);presentation();input.feedback('Driving · click an empty cell to park · Esc cancels');request();
  }
  function placeDrive(target?:Origin){
    if(projectionIssue){input.feedback(projectionIssue);return false;}
    const parent=target&&!drive.owns(key(target))?target:undefined;
    const parked=drive.park(!!parent,parent?(id,position)=>{const source=visuals.get(id)!.node.position,delta=vector(position).map((n,i)=>n/scale-source[i]) as Vec3;input.adopt(drivingOrigins,parent,delta);return geometry(world);}:undefined);
    if(!parked){const rejected=drive.rejection;const name=(id:string)=>visuals.get(id)?.node.label||id;input.feedback(rejected&&'blocker'in rejected?`Cannot place: ${name(rejected.moving!)} overlaps ${name(rejected.blocker!)} at ${[rejected.point!.x,rejected.point!.y,rejected.point!.z].map(n=>Number((n/scale).toFixed(3))).join(', ')}. Hidden nodes and carried children also occupy space.`:`Cannot place: ${rejected?.reason??'placement was rejected'}`);return false;}
    mountedWorld=undefined;controls.enabled=true;navigatorOffset.set(0,0,0);presentation();input.feedback('');request();return true;
  }
  let originSet:{cancel:()=>void;release:()=>void;position:Vec3}|undefined;
  function originTarget(p:Point,center=axisCenter(world,activeAxis())){camera.updateWorldMatrix(true,false);const anchor=pointed(p,undefined,true).origin;pointer(p);return {anchor,position:anchor&&visuals.has(key(anchor))?xyz(displayed(visuals.get(key(anchor))!).clone().divideScalar(scale)):originPlacement(ray.ray,camera.getWorldDirection(new T.Vector3()),center,scale)};}
  function beginOriginSet(){
   if(!pointerInside||!lastPoint)return;originSet?.cancel();const pressed={...lastPoint},target=originTarget(pressed),right=xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)),up=xyz(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion));
   const pending=createOriginSetSession({...target,right,up,screen:pressed},input.placeOrigin);
   const clear=()=>{if(originSet===session)originSet=undefined;axisView.preview();request();};
   const session={position:target.position,cancel(){if(!pending.active)return;pending.cancel();clear();},release(){if(originSet!==session||!pending.active)return;if(!pointerInside||!lastPoint){session.cancel();return;}const end={...lastPoint},to=originTarget(end,target.position).position;clear();pending.release(to,end);}};
   originSet=session;return session;
  }
  function pickSpatialOrigin(){const session=beginOriginSet();if(session)session.release();else input.feedback('Point inside the world to set its origin.');}

  function cancelDrive() { const active=drive.active;if(active)relocationPin=drive.id;drive.cancel();mountedWorld=undefined;navigatorOffset.set(0,0,0);controls.enabled=true;edges.visible=true;rebuildPicks();if(active)presentation();else request();return active; }
  function openPointerMenu(origin:Origin|undefined,p:Point,edge?:Edge){cancelDrive();input.menu(origin,p,edge);}
  type Gesture={rejection?:string;pointer:number;button:number;alt:boolean;start:Point;end:Point;origin?:Origin;edge?:Edge;axis?:string;axisIndex?:number;anchor:T.Vector3;dimension?:1|2|3;passive?:boolean;mode:'move'|'range'|'view'|'drive'|'paint'|'pickup';dragged:boolean;volume?:{center:Vec3;right:Vec3;up:Vec3;forward:Vec3;a:Vec3;b:Vec3};group?:{origin:Vec3;order:Vec3};groupLanding?:ReturnType<typeof groupTargets>;landing?:{delta:Vec3;frame?:string;point?:Vec3};origins:readonly Origin[];moving?:Set<string>;project?:ReturnType<typeof pointerPlane>;resolve?:ReturnType<typeof import('./core/lattice.ts').prepareTranslation>};
  let selectionDepth=8,selectionGroup:{ids:string[];order:Vec3}|undefined;
  let alignment:{ids:Origin[];origin:Vec3;order:Vec3;direction:Vec3;interval:number;digits?:string;typedAt?:number;targets:Map<string,Vec3>;valid:boolean;pointer?:number;project:ReturnType<typeof pointerPlane>}|undefined;
  const alignmentLine=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:'#00d8ff',depthTest:false}));alignmentLine.visible=false;alignmentLine.frustumCulled=false;scene.add(alignmentLine);
  function showTargets(targets:ReadonlyMap<string,Vec3>){const paint=nodePaint(world);updateAtomicCarrier(ghost.material,paint.opacity!*.7,paint.translucency,paint.glow,paint.translucencyRadius);ghost.count=targets.size;let i=0;for(const p of targets.values())ghost.setMatrixAt(i++,new T.Matrix4().makeScale(scale,scale,scale).setPosition(new T.Vector3(...p).multiplyScalar(scale)));ghost.instanceMatrix.needsUpdate=true;ghost.visible=true;}
  function previewAlignment(){const a=alignment;if(!a)return;try{a.targets=alignmentTargets(operationWorld(),a.ids,a.origin,a.direction,a.order,a.interval);a.valid=validGroupTargets(world,a.targets);}catch{a.valid=false;}ghost.material.color.set(a.valid?'#00d8ff':'#ff3344');showTargets(a.targets);const extent=Math.max(2,a.ids.length*a.interval),origin=new T.Vector3(...a.origin).multiplyScalar(scale),direction=new T.Vector3(...a.direction).normalize();const points=alignmentLine.geometry.getAttribute('position') as T.BufferAttribute;points.setXYZ(0,...origin.clone().addScaledVector(direction,-extent*scale).toArray() as Vec3);points.setXYZ(1,...origin.clone().addScaledVector(direction,extent*scale).toArray() as Vec3);points.needsUpdate=true;alignmentLine.visible=true;request();}
  function beginAlignment(ids:readonly Origin[],origin:Vec3,order:Vec3){const frame=activeAxis(),axis=activeWorldAxes(frame)[0];if(axis===undefined){input.feedback('Choose an active axis.');return;}const direction=[frame.x,frame.y,frame.z][axis];canvas.focus({preventScroll:true});alignment={ids:[...ids],origin:[...origin],order:[...order],direction:[...direction],interval:1,targets:new Map(),valid:false,project:pointerPlane(camera,canvas.getBoundingClientRect(),new T.Vector3(...origin).multiplyScalar(scale))};previewAlignment();}
  function finishAlignment(apply=false){const a=alignment;if(!a)return;if(apply&&!a.valid){input.feedback('Alignment is occupied.');return;}alignment=undefined;alignmentLine.visible=false;ghost.visible=false;if(apply&&a.valid){input.groupMove(a.targets);selectionGroup={ids:a.ids.map(key),order:a.order};}controls.enabled=!drive.active;request();}
  function configureRangeVolume(g:Gesture){if(!g.project)return;const center=activeAxis()?axisCenter(world,activeAxis()!):xyz(controls.target.clone().divideScalar(scale)),right=xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)),up=xyz(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion)),forward=xyz(camera.getWorldDirection(new T.Vector3())),start=xyz(g.project!(g.start).divideScalar(scale)),d=minus(start,center);g.volume={center,right,up,forward,a:[dot(d,right),dot(d,up),0],b:[dot(d,right),dot(d,up),0]};}
  let cursorSelectionBlocked=false;
  function finishCursorRange(){return commitSelection(false);}
  function commitSelection(forAction=true){
   if(gesture?.mode!=='range'||!forAction&&!gesture.passive)return false;if(inputFrame){cancelPointerFrame(inputFrame);inputFrame=0;processPointer();}if(!gesture||gesture.mode!=='range')return false;
   cursorSelectionBlocked=true;if(!forAction&&!gesture.dragged){restore();return false;}
   const ids=rangeCandidates(gesture),origins=gesture.passive||gesture.volume?ids:[...new Map([...input.committedSelection(),...ids].map(id=>[key(id),id])).values()];restore();input.range(origins,false);return origins.length>0;
  }

  const effectiveSelectionDimension=(event:{ctrlKey:boolean;metaKey?:boolean;shiftKey:boolean})=>selectionDimension({ctrlKey:event.ctrlKey||selectionLatch.control,metaKey:event.metaKey,shiftKey:event.shiftKey||selectionLatch.shift});
  function cursorRange(event:Pick<KeyboardEvent,'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'target'>){
    if(input.degreeActive?.())return;
    const dimension=effectiveSelectionDimension(event);
    if(!dimension){finishCursorRange();return;}
    if(creating||input.picking()||originPick||axisPicking||connectorDrag||alignment||drive.active||navigation.active||boundRotation.active||!pointerInside||!lastPoint||event.altKey||event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable=true],[data-input-owner]'))return;
    if(gesture&&!gesture.passive)return;
    if(!gesture){cancelDrive();const anchor=new T.Vector3(...(activeAxis()?axisCenter(world,activeAxis()!):xyz(controls.target.clone().divideScalar(scale)))).multiplyScalar(scale);gesture={pointer:-1,button:0,alt:false,start:{...lastPoint},end:{...lastPoint},anchor,project:pointerPlane(camera,canvas.getBoundingClientRect(),anchor),mode:'range',dragged:false,origins:[],passive:true};controls.enabled=false;}
    gesture.dimension=dimension;gesture.volume=undefined;if(dimension===3)configureRangeVolume(gesture);
    processPointer();
  }
  const overlapsNode=createNodeOverlap(),overlapsVolume=createNodeVolumeOverlap();
  function rangeCandidates(g:Gesture){
    const result:Origin[]=[];
    if(g.volume){const v=g.volume;if(g.project){const d=minus(xyz(g.project(g.end).divideScalar(scale)),v.center);v.b=[dot(d,v.right),dot(d,v.up),0];}for(const visual of visuals.values())if(overlapsVolume(visual,v,selectionDepth,scale))result.push(visual.node.origin);return result;}
    const rect=canvas.getBoundingClientRect();for(const visual of visuals.values()){if(!visual.group.visible)continue;if(overlapsNode(visual,camera,rect,g.start,g.end,scale,g.dimension===1?'line':'box'))result.push(visual.node.origin);}return result;
  }
  function previewRange(g?:Gesture){rangePreview=g?new Set([...(g.volume||g.passive?[]:selected.map(key)),...rangeCandidates(g).map(key)]):undefined;request();}
  let gesture:Gesture|undefined;
  let connectionSource:Origin|undefined;
  const connectionLine=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:0x00d8ff,depthTest:false}));connectionLine.visible=false;connectionLine.frustumCulled=false;scene.add(connectionLine);

  const secondary=createSecondaryRelease<()=>void>();
  let secondarySurface:{surface:OmnicSurface;released:boolean;context:boolean}|undefined;
  const ghost=new T.InstancedMesh(sphere,atomicCarrierMaterial('#eeeeee',.45,0,.2),4000);ghost.visible=false;ghost.frustumCulled=false;scene.add(ghost);
  let originPick:{id:string;slots:Vec3[];pointer?:number;choice?:Vec3}|undefined;
  let altPreview=false;
  let creating=false,creationParent:Origin|undefined;
  let hoverPaint:{world:World;signature:string;session:ReturnType<typeof createPaintSession>;project:(p:Point)=>Vec3}|undefined;
  let pointerAlt=false,pointerShift=false,hoverCandidate:ReturnType<ReturnType<typeof createPaintSession>['candidate']>|undefined,coordinatesVisible=true;
  function paintContext(p:Point,planes:boolean){
    const frame=activeAxis(),basis: [Vec3,Vec3,Vec3]=frame?[frame.x,frame.y,frame.z]:[xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)),xyz(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion)),xyz(new T.Vector3(0,0,1).applyQuaternion(camera.quaternion))];
    const forward=camera.getWorldDirection(new T.Vector3()),normal=basis.map(v=>Math.abs(forward.dot(new T.Vector3(...v)))),inactive=frame?[0,1,2].filter(n=>!activeWorldAxes(frame).includes(n)):[],plane=frame?.directions?.sides?2:inactive.length?inactive.reduce((a,b)=>normal[a]>=normal[b]?a:b):normal.indexOf(Math.max(...normal));
    let validProjection=true;const center=frame?new T.Vector3(...axisCenter(world,frame)).multiplyScalar(scale):at(p),project=(q:Point)=>{pointer(q);const hit=intersectDrawingPlane(ray.ray,new T.Vector3(...basis[plane]),center);validProjection=!!hit;projectionIssue=hit?undefined:projectionRejection;return xyz((hit??center.clone()).divideScalar(scale));};
    const origin=project(p),planeDepth=frame&&pointOfView?dot(minus(origin,axisAnchor(world,frame)),basis[plane]):undefined;return {session:createPaintSession(world,origin,basis,frame,plane,planes,planeDepth,spaceIndex,()=>validProjection),project,frame:frame?.id,basis};
  }
  function showGhost(candidate:ReturnType<ReturnType<typeof createPaintSession>['candidate']>){
    ghost.visible=creating&&!stroke;ghost.count=candidate.stamp.length;const paint=nodePaint(world);ghost.material.color.set(candidate.valid?brightHex(paint.color!,paint.brightness!):'#ff3344');updateAtomicCarrier(ghost.material,paint.opacity!*.7,paint.translucency,paint.glow,paint.translucencyRadius);
    candidate.stamp.forEach((p,i)=>ghost.setMatrixAt(i,new T.Matrix4().makeScale(scale,scale,scale).setPosition(new T.Vector3(...p).multiplyScalar(scale))));ghost.instanceMatrix.needsUpdate=true;hoverCandidate=candidate;
    axisView.brushCoordinates(world,activeAxis(),candidate.stamp,scale,camera,coordinatesVisible);
  }
  let stroke:{session:ReturnType<typeof createPaintSession>;previous:Vec3;project:(p:Point)=>Vec3;axis?:string;source?:Origin;parent?:Origin;preview:T.InstancedMesh}|undefined;
  function paintPoint(p: Point) {
    if(!stroke)return;const next=stroke.project(p),samples=paintSamples(point(stroke.previous),point(next),.4);
    for(const sample of samples)stroke.session.toggle(vector(sample));
    showGhost(stroke.session.candidate(next));stroke.previous=next;stroke.preview.count=stroke.session.points.length;
    stroke.session.points.forEach((position,index)=>stroke!.preview.setMatrixAt(index,new T.Matrix4().makeScale(scale,scale,scale).setPosition(new T.Vector3(...position).multiplyScalar(scale))));stroke.preview.instanceMatrix.needsUpdate=true;request();
  }
  function finishPaint(cancel=false){const active=stroke;if(!active)return false;stroke=undefined;scene.remove(active.preview);(active.preview.material as T.Material).dispose();ghost.visible=false;if(!cancel&&active.session.points.length){input.paint(active.session.points,active.source,active.axis,active.parent);if(creating)exitCreation();}request();return true;}
  let creationRightPointer:number|undefined;
  function exitCreation(){pointerAlt=false;creating=false;creationParent=undefined;altPreview=false;if(stroke)finishPaint(true);hoverPaint=undefined;hoverCandidate=undefined;ghost.visible=false;axisView.brushCoordinates(world,activeAxis(),[],scale,camera,coordinatesVisible);request();}
  let connectorDrag:{pointer:number;button:number;source:Origin;start:Point;project:ReturnType<typeof pointerPlane>;line:T.Line<T.BufferGeometry,T.LineBasicMaterial>}|undefined;
  function cancelConnector(){const drag=connectorDrag;if(!drag)return false;connectorDrag=undefined;scene.remove(drag.line);drag.line.geometry.dispose();drag.line.material.dispose();controls.enabled=!drive.active&&!navigation.active;request();return true;}
  function beginConnector(event:PointerEvent,source:Origin){
    navigation.finish(true);cancelDrive();nudging.finish(true);held.clear();secondary.cancel();const center=displayed(visuals.get(key(source))!),project=pointerPlane(camera,canvas.getBoundingClientRect(),center),line=new T.Line(new T.BufferGeometry().setFromPoints([center,center]),new T.LineBasicMaterial({color:visuals.get(key(source))!.actual.color,depthTest:false}));line.renderOrder=30;scene.add(line);connectorDrag={pointer:event.pointerId,button:event.button,source,start:{x:event.clientX,y:event.clientY},project,line};controls.enabled=false;canvas.setPointerCapture(event.pointerId);event.preventDefault();event.stopImmediatePropagation();request();
  }
  function restore(){previewRange();ghost.visible=false;cancelConnector();if(stroke)finishPaint(true);if(gesture?.mode==='move')for(const visual of visuals.values())visual.group.position.copy(new T.Vector3(...vector(cellPoint(grid.cells.get(key(visual.node.origin))!,scale))));gesture=undefined;rectangle.hidden=true;controls.enabled=!drive.active;edges.visible=true;if(relocating.size){relocating.clear();presentation();}else request();}
  let middlePress:{pointer:number;origin?:string;axisIndex?:number}|undefined;
  window.addEventListener('blur',()=>{middlePress=undefined;});
  function confirmMiddle(event:PointerEvent,originFrame?:string,axisIndex?:number){event.preventDefault();event.stopImmediatePropagation();navigation.finish(true);finishAlignment();lastPoint={x:event.clientX,y:event.clientY};pointerInside=true;if(originFrame&&boundRotation.active){if(boundRotation.frameId===originFrame){boundRotation.confirm();return;}boundRotation.cancel();}if(boundRotation.active){const target=pointed(lastPoint).origin;if(!target||!boundRotation.aimAt(target))boundRotation.confirm();secondary.cancel();}else{cancelDrive();originPick=undefined;axisPicking=undefined;axisView.preview();exitCreation();restore();if(originFrame){wheelOrbitBefore=undefined;boundRotation.startFrameWheel(event,originFrame,axisIndex);}else{const hit=pointed(lastPoint),cameraOrbit=input.committedSelection().length<2&&!hit.origin&&!hit.axis;wheelOrbitBefore=cameraOrbit?pose():undefined;boundRotation.startWheel(event,hit.origin,cameraOrbit);}}}
  window.addEventListener('keydown',event=>{if(['Control','Meta','Shift'].includes(event.key)&&!event.repeat){cursorSelectionBlocked=false;cursorRange(event);}});
  window.addEventListener('keyup',event=>{if(['Control','Meta','Shift'].includes(event.key)){cursorSelectionBlocked=false;cursorRange(event);}});
  window.addEventListener('blur',()=>{cursorSelectionBlocked=false;if(gesture?.passive)restore();});
  canvas.addEventListener('pointerdown',event=>{
   if(event.button===0&&selectionLatch.active&&(!gesture||gesture.passive)&&!creating&&!input.picking()&&!originPick&&!axisPicking&&!connectorDrag&&!alignment&&!drive.active&&!navigation.active&&!boundRotation.active&&!event.altKey){const hit=pointed({x:event.clientX,y:event.clientY});if(!hit.origin&&!hit.edge&&!hit.axis){event.preventDefault();event.stopImmediatePropagation();selectionLatch.clear();cursorSelectionBlocked=true;if(inputFrame){cancelPointerFrame(inputFrame);inputFrame=0;}restore();input.clear();return;}}
   if(!gesture?.passive)return;if(event.button===0&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!selectionLatch.active&&pointed({x:event.clientX,y:event.clientY},undefined,true).origin){cursorSelectionBlocked=true;restore();return;}const active=commitSelection();if(event.button===0){event.preventDefault();event.stopImmediatePropagation();if(active){const ids=[...input.committedSelection()];mount(ids[0],{x:event.clientX,y:event.clientY},ids);}}},true);
  canvas.addEventListener('pointerdown',event=>{
    if(event.button===1){event.preventDefault();event.stopImmediatePropagation();const hit=pointed({x:event.clientX,y:event.clientY});middlePress={pointer:event.pointerId,origin:hit.axis??(input.originChord()?activeAxis().id:undefined),axisIndex:hit.axisIndex};canvas.setPointerCapture(event.pointerId);return;}
    originSet?.cancel();if(event.button!==0&&event.button!==2)return;nativeWheel=false;beginRange(event,()=>{boundRotation.cancel();finishAlignment();navigation.finish(true);if(drive.active)cancelDrive();if(gesture||connectorDrag)restore();ghost.visible=false;originPick=undefined;axisPicking=undefined;axisView.preview();if(altPreview){finishPaint(true);altPreview=false;}hover=undefined;selected=input.hover();selectedKeys=new Set(selected.map(key));});
    if(event.button===2&&creating&&!event.altKey&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!boundRotation.active){event.preventDefault();event.stopImmediatePropagation();creationRightPointer=event.pointerId;secondary.cancel();const context=paintContext({x:event.clientX,y:event.clientY},false),candidate=context.session.candidate(context.project({x:event.clientX,y:event.clientY}));try{if(!candidate.valid)throw Error(candidate.rejection??'Choose a free creation position.');input.paint(candidate.stamp,undefined,context.frame,creationParent);exitCreation();}catch(error){input.feedback(error instanceof Error?error.message:String(error));}return;}
    if(event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){if(drive.active)cancelDrive();boundRotation.cancel();}

    if(boundRotation.active){event.preventDefault();event.stopImmediatePropagation();secondary.cancel();navigation.finish(true);finishAlignment();controls.enabled=!boundRotation.active&&!drive.active;return;}

    if(originPick&&event.button===0){lastPoint={x:event.clientX,y:event.clientY};processPointer();originPick.pointer=event.pointerId;event.preventDefault();event.stopImmediatePropagation();canvas.setPointerCapture(event.pointerId);return;}
    if(altPreview&&event.button===0){event.preventDefault();event.stopImmediatePropagation();paintPoint({x:event.clientX,y:event.clientY});altPreview=false;finishPaint();return;}
    if(altPreview){finishPaint(true);altPreview=false;}
    if(axisPicking&&event.button===0){axisPicking.pointer=event.pointerId;event.preventDefault();event.stopImmediatePropagation();canvas.setPointerCapture(event.pointerId);return;}
    const p={x:event.clientX,y:event.clientY};
    const nodesOnly=event.shiftKey&&!event.ctrlKey&&!event.metaKey;
    // Only alignment and Shift-connector gestures need a hit before
    // navigation and nudge cancellation can change the pick list.
    const initial=alignment||nodesOnly?pointed(p,undefined,nodesOnly):{};
    if(alignment&&event.button===2&&!event.altKey&&initial.origin)finishAlignment();if(alignment&&event.button===2){event.preventDefault();event.stopImmediatePropagation();if(event.button===2){alignment.pointer=event.pointerId;controls.enabled=false;canvas.setPointerCapture(event.pointerId);}return;}if(alignment){event.preventDefault();event.stopImmediatePropagation();if(event.button===0)finishAlignment(true);return;}if(event.button!==2&&startsConnector(event,!!initial.origin,input.picking())){beginConnector(event,initial.origin!);return;}
    if(inputFrame){cancelPointerFrame(inputFrame);inputFrame=0;}lastPoint={x:event.clientX,y:event.clientY};
    if(event.button===2){ghost.visible=false;axisView.setCoordinatesVisible(false);cancelDrive();navigation.begin(event,{...NAV_DEFAULTS,...world.settings?.navigation,actor:'camera',...(event.shiftKey?{mode:'orbit' as const,pivot:'focus' as const}:{}),...(pointOfView?{mode:'look' as const}:{})});}
    nudging.finish(true);held.clear();secondary.cancel();secondarySurface=undefined;
    if(omnicGesture&&omnicGesture.id===event.pointerId){const point=editPoint(event,omnicGesture.surface);if(point)omnicGesture.surface.down(point,event);event.preventDefault();event.stopImmediatePropagation();return;}
    const hit=pointed(p);
    if(!creating&&omnic?.origin&&omnic.worldInput!==false&&!drive.active&&!input.picking()){const point=hit.origin&&sameOrigin(hit.origin,omnic.origin)?editPoint(event,omnic,true):undefined;if(point){omnicGesture={surface:omnic,id:event.pointerId,bounds:{...omnic.bounds}};if(event.button===2)secondarySurface={surface:omnic,released:false,context:false};controls.enabled=false;event.preventDefault();event.stopImmediatePropagation();canvas.setPointerCapture(event.pointerId);omnic.down(point,event);return;}}
    const range=event.button===0&&(event.ctrlKey||event.metaKey),moving=false;
    let mode:Gesture['mode']=range?'range':drive.active&&event.button===0?'drive':event.button===0&&hit.origin&&!creating&&!input.picking()&&!event.altKey&&!event.shiftKey?'pickup':moving?'move':'view';
    if(event.button===0&&creating&&!range&&!input.picking()){
      cancelDrive();mode='paint';const paint=nodePaint(world);
      const preview=new T.InstancedMesh(sphere,atomicCarrierMaterial(brightHex(paint.color!,paint.brightness!),paint.opacity!*.7,paint.translucency,paint.glow,paint.translucencyRadius),4000);preview.count=0;preview.frustumCulled=false;scene.add(preview);
      const context=paintContext(p,event.shiftKey);stroke={session:context.session,project:context.project,axis:context.frame,previous:context.project(p),source:undefined,parent:creating?creationParent:undefined,preview};paintPoint(p);
    }
    if(moving&&!creating&&!event.altKey&&!event.shiftKey&&!selected.some(origin=>sameOrigin(origin,hit.origin!)))input.pick(hit.origin!,false,false);
    if(event.button===2){secondary.press(()=>{},{x:event.clientX,y:event.clientY});if((event as PointerEvent&{activationPhysicalButton?:number}).activationPhysicalButton!==undefined&&(event as PointerEvent&{activationPhysicalButton?:number}).activationPhysicalButton!==2)secondary.context();}
    const anchor=range?new T.Vector3(...(activeAxis()?axisCenter(world,activeAxis()!):xyz(controls.target.clone().divideScalar(scale)))).multiplyScalar(scale):hit.origin?displayed(visuals.get(key(hit.origin))!):controls.target;
    const project=mode==='move'||mode==='range'?pointerPlane(camera,canvas.getBoundingClientRect(),anchor):undefined;
    gesture={project,pointer:event.pointerId,button:event.button,alt:event.altKey,start:p,end:p,...hit,anchor:project?project(p):at(p,anchor),mode,dragged:false,origins:hit.origin&&selected.some(id=>sameOrigin(id,hit.origin!))&&selected.length>1?[...selected]:hit.origin?[hit.origin]:[...selected]};
    if(mode==='range'&&event.shiftKey)configureRangeVolume(gesture);
    if(mode==='move'&&gesture.origins.length>1)gesture.group={origin:axisCenter(world,activeAxis()),order:selectionGroup?.order??xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion))};
    if(gesture.group)gesture.project=pointerPlane(camera,canvas.getBoundingClientRect(),new T.Vector3(...gesture.group.origin).multiplyScalar(scale));
    if(['move','range','drive','paint','pickup'].includes(mode)||input.picking()) {controls.enabled=false;event.stopImmediatePropagation();canvas.setPointerCapture(event.pointerId);}
  },true);
  function processPointer(){
    if(input.degreeActive?.()){inputFrame=0;return;}
    if(originSet&&lastPoint){const end=originTarget(lastPoint,originSet.position).position;axisView.preview(originSet.position,end,scale);if(drive.active)aimNavigator(lastPoint);request();return;}
    inputFrame=0;if(boundRotation.active||alignment)return;if(originPick){ghost.visible=true;const pick=originPick,p=lastPoint;if(p){const rect=canvas.getBoundingClientRect();let distance=144;pick.choice=undefined;camera.updateMatrixWorld();for(const slot of pick.slots){const screen=new T.Vector3(...slot).multiplyScalar(scale).project(camera);if(screen.z< -1||screen.z>1)continue;const d=Math.pow(rect.left+(screen.x+1)*rect.width/2-p.x,2)+Math.pow(rect.top+(1-screen.y)*rect.height/2-p.y,2);if(d<distance){distance=d;pick.choice=slot;}}axisView.coordinates(world,activeAxis(),pick.choice,p);}request();return;}if(connectorDrag)return;const p=lastPoint;if(!p)return;const g=gesture;if(!pointerInside&&!g&&!axisPicking){ghost.visible=false;axisView.setCoordinatesVisible(false);return;}
    if(axisPicking){const hit=pointed(p).origin;if(axisPicking.first){const a=locatePosition(axisPicking.first),b=hit&&locatePosition(hit);if(a&&b){try{const first=key(axisPicking.first),second=key(hit!);if(!axisPlanCache||axisPlanCache.world!==world||axisPlanCache.first!==first||axisPlanCache.second!==second)axisPlanCache={world,first,second,plan:planAxis(world,axisPicking.first,hit!,axisPicking.up)};const plan=axisPlanCache.plan;axisView.preview(a,plan.targets.get(key(hit!)),scale);}catch{axisView.preview(a,b,scale,false);}}else axisView.preview(a,xyz(at(p).divideScalar(scale)),scale);}request();return;}
    axisView.setCoordinatesVisible(coordinatesVisible&&(!g||g.mode==='paint'||g.mode==='move'));if(g&&g.mode!=='paint'&&!(g.mode==='move'&&(g.landing||g.groupLanding)))ghost.visible=false;
    // Once panning owns the drag, the coordinate readout is hidden and
    // neither hover nor selection consumes a hit. Keep release state current.
    if(g){
      g.end=p;g.dragged ||= Math.hypot(p.x-g.start.x,p.y-g.start.y)>=4;
      if(g.dragged&&g.mode==='view')return;
    }
    const frame=activeAxis(),hitPoint=pointed(p).origin;axisView.coordinates(world,frame,hitPoint?locatePosition(hitPoint):frame?xyz(axisPlanePoint(p,frame).divideScalar(scale)):undefined,p);
    if(g){
      if(g.mode==='paint')return;
      if(g.mode==='pickup'&&g.dragged&&g.origin){if(!drive.active)mount(g.origin,g.start,g.origins);aimNavigator(p);return;}
      if(g.dragged&&g.mode==='move'){
        if(activeAxis()&&!activeWorldAxes(activeAxis()!).length){g.groupLanding=undefined;g.landing=undefined;ghost.visible=false;return;}
        if(!g.moving){g.resolve=prepareTranslation(operationWorld(),g.origins);const carried=g.resolve([0,0,0]);g.moving=new Set(carried?.keys()??g.origins.map(key));for(const id of carried?.keys()??g.origins.map(key))relocating.add(id);relocationPin=g.origin?key(g.origin):undefined;presentation();}
        if(g.group){g.groupLanding=undefined;g.rejection=undefined;try{const destination=xyz((g.project?.(p)??at(p,g.anchor)).divideScalar(scale)),plan=groupTargets(operationWorld(),g.origins,g.group.origin,destination);if(validGroupTargets(world,plan.targets)){g.groupLanding=plan;showTargets(plan.targets);}else ghost.visible=false;}catch(error){g.rejection=error instanceof Error?error.message:String(error);ghost.visible=false;}request();return;}

        if(activeAxis()&&!activeWorldAxes(activeAxis()!).length){g.landing=undefined;ghost.visible=false;return;}

        let delta=(g.project?.(p)??at(p,g.anchor)).sub(g.anchor).divideScalar(scale);
        const original=g.origin&&locatePosition(g.origin);let snap:ReturnType<typeof nearAxis>;g.rejection=undefined;try{snap=original&&nearAxis(p,original.map((n,i)=>n+delta.getComponent(i)) as Vec3);}catch(error){g.landing=undefined;g.rejection=error instanceof Error?error.message:String(error);ghost.visible=false;request();return;}if(snap&&original)delta=new T.Vector3(...snap.point.map((n,i)=>n-original[i]));
        // Same lattice transform used by numerical operation commits; preparation is once per gesture.
        g.resolve??=prepareTranslation(operationWorld(),g.origins);
        if(gesture!==g)return;let targets:Map<string,Vec3>|undefined;try{targets=snap&&g.origin?planSlotNode(operationWorld(),g.origin,snap.frame.id,snap.point,g.origins).targets:g.resolve(xyz(delta));}catch(error){targets=undefined;g.rejection=error instanceof Error?error.message:String(error);}
        if(!targets){g.landing=undefined;ghost.visible=false;}
        if(targets){const source=g.origin&&locatePosition(g.origin),target=g.origin&&targets.get(key(g.origin));g.landing={delta:source&&target?target.map((n,i)=>n-source[i]) as Vec3:xyz(delta),frame:snap?.frame.id,point:target};}
        if(targets){const actual=g.origin&&visuals.get(key(g.origin))?.actual,paint=nodePaint(world),color=actual?.color??brightHex(paint.color!,paint.brightness!);ghost.material.color.set(color);updateAtomicCarrier(ghost.material,(actual?.opacity??paint.opacity!)*.7,actual?.translucency??paint.translucency,actual?.glow??paint.glow,actual?.translucencyRadius??paint.translucencyRadius);let index=0;for(const [id,position]of targets)if(visuals.get(id)?.group.visible)ghost.setMatrixAt(index++,new T.Matrix4().makeScale(scale,scale,scale).setPosition(new T.Vector3(...position).multiplyScalar(scale)));ghost.count=index;ghost.instanceMatrix.needsUpdate=true;ghost.visible=index>0;}
        if(g.landing?.point)axisView.coordinates(world,activeAxis(),g.landing.point,p);edges.visible=false;request();return;
      }
      if(g.dragged&&g.mode==='range'){rectangle.hidden=false;Object.assign(rectangle.style,{left:`${Math.min(g.start.x,p.x)}px`,top:`${Math.min(g.start.y,p.y)}px`,width:`${Math.abs(p.x-g.start.x)}px`,height:`${Math.abs(p.y-g.start.y)}px`});if(g.dimension===1)Object.assign(rectangle.style,{left:`${g.start.x}px`,top:`${g.start.y}px`,width:`${Math.hypot(p.x-g.start.x,p.y-g.start.y)}px`,height:'1px',transformOrigin:'0 0',transform:`rotate(${Math.atan2(p.y-g.start.y,p.x-g.start.x)}rad)`});else rectangle.style.transform='none';previewRange(g);return;}
    }
    if(connectionSource){
      if(!input.picking()){connectionSource=undefined;connectionLine.visible=false;request();}
      else {const source=visuals.get(key(connectionSource)),hit=pointed(p).origin,target=hit&&visuals.get(key(hit));if(source){const start=displayed(source),end=target?displayed(target):at(p,start);const positions=connectionLine.geometry.getAttribute('position') as T.BufferAttribute;positions.setXYZ(0,start.x,start.y,start.z);positions.setXYZ(1,end.x,end.y,end.z);positions.needsUpdate=true;connectionLine.visible=true;request();}return;}
    }
    if(drive.active){const position=paintContext(p,true).project(p);if(!projectionIssue)drive.move(new T.Vector3(...position).multiplyScalar(scale));request();return;}
    if(creating&&pointerAlt&&!input.picking()){
      if(!altPreview){const context=paintContext(p,pointerShift),paint=nodePaint(world),preview=new T.InstancedMesh(sphere,atomicCarrierMaterial(brightHex(paint.color!,paint.brightness!),paint.opacity!*.7,paint.translucency,paint.glow,paint.translucencyRadius),4000);preview.count=0;preview.frustumCulled=false;scene.add(preview);stroke={session:context.session,project:context.project,axis:context.frame,previous:context.project(p),parent:creationParent,preview};altPreview=true;}
      paintPoint(p);return;
    }
    if(altPreview){finishPaint(true);altPreview=false;}
    if(creating&&!hitPoint&&!input.picking()){const signature=JSON.stringify([world.activeAxis,camera.quaternion.toArray(),pointerAlt,pointerShift]);if(!hoverPaint||hoverPaint.world!==world||hoverPaint.signature!==signature)hoverPaint={world,signature,...paintContext(p,!pointerAlt||pointerShift)};const position=hoverPaint.project(p);showGhost(hoverPaint.session.candidate(position));request();}else {ghost.visible=false;hoverCandidate=undefined;axisView.brushCoordinates(world,activeAxis(),[],scale,camera,coordinatesVisible);}
    if(!input.picking())aimNavigator(p);
    const hit=pointed(p),next=hit.origin?key(hit.origin):hit.edge?'edge:'+JSON.stringify(hit.edge):undefined;if(!creating&&!input.picking()&&next!==hover){hover=next;selected=input.hover(hit.origin,hit.edge);selectedEdges=hit.edge?[hit.edge]:[];selectedKeys=new Set(selected.map(key));hoverPresentation();}
  }
  window.addEventListener('keydown',event=>{
    if(!creating||event.repeat||!previewActivation(event)||event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable=true],[data-input-owner]'))return;
    event.preventDefault();pointerAlt=!pointerAlt;
    if(!pointerAlt&&altPreview){finishPaint(true);altPreview=false;}
    if(lastPoint)processPointer();request();
  });
  canvas.addEventListener('pointerleave',()=>{pointerInside=false;if(!gesture){ghost.visible=false;hoverCandidate=undefined;axisView.setCoordinatesVisible(false);request();}});
  canvas.addEventListener('pointerenter',()=>{pointerInside=true;axisView.setCoordinatesVisible(coordinatesVisible);});
  window.addEventListener('pointermove',event=>{if(secondary.move({x:event.clientX,y:event.clientY})&&gesture?.button===2)gesture.dragged=true;},true);
  canvas.addEventListener('pointermove',event=>{if(input.degreeActive?.())return;lastPoint={x:event.clientX,y:event.clientY};if(!cursorSelectionBlocked&&!gesture&&!event.buttons&&effectiveSelectionDimension(event))cursorRange(event);if(boundRotation.move(event))return;if(alignment?.pointer===event.pointerId){const delta=alignment.project({x:event.clientX,y:event.clientY}).divideScalar(scale).sub(new T.Vector3(...alignment.origin));if(delta.length()>1e-5){alignment.direction=xyz(delta.normalize());if(!inputFrame)inputFrame=queuePointerFrame(()=>{inputFrame=0;previewAlignment();});}return;}pointerShift=event.shiftKey;lastPoint={x:event.clientX,y:event.clientY};if(connectorDrag?.pointer===event.pointerId){const end=connectorDrag.project({x:event.clientX,y:event.clientY}),positions=connectorDrag.line.geometry.getAttribute('position') as T.BufferAttribute;positions.setXYZ(1,end.x,end.y,end.z);positions.needsUpdate=true;connectorDrag.line.geometry.computeBoundingSphere();request();return;}if(navigation.move(event))return;if(omnicGesture&&omnicGesture.id===event.pointerId){const point=editPoint(event,omnicGesture.surface);if(point)omnicGesture.surface.move(point,event);return;}if(omnic?.origin){const point=editPoint(event,omnic,true);omnic.hover?.(!!point);if(point)omnic.move(point,event);}lastPoint={x:event.clientX,y:event.clientY};if(!inputFrame)inputFrame=queuePointerFrame(()=>{void processPointer();});});
  canvas.addEventListener('auxclick',event=>{if(event.button===1)event.preventDefault();});
  canvas.addEventListener('pointerup',event=>{if(event.button===1&&middlePress?.pointer===event.pointerId){const press=middlePress;middlePress=undefined;confirmMiddle(event,press.origin,press.axisIndex);return;}
    if(gesture?.mode!=='range'||gesture.pointer!==event.pointerId||gesture.button!==event.button)return;
    if(inputFrame)cancelPointerFrame(inputFrame);lastPoint={x:event.clientX,y:event.clientY};processPointer();
    const currentRange=gesture;
    if(releaseRange(gesture,event,{candidates:()=>rangeCandidates(gesture!),finish:()=>{gesture=undefined;previewRange();rectangle.hidden=true;edges.visible=true;controls.enabled=!drive.active;},range:(origins,extend)=>{if(!extend)selectionGroup=origins.length?{ids:origins.map(key),order:currentRange!.volume!.right}:undefined;input.range(origins,extend);},pick:origin=>{cancelDrive();input.pick(origin,true,true);}}))return;
  },true);
  canvas.addEventListener('pointerup',event=>{
    if(creationRightPointer===event.pointerId){creationRightPointer=undefined;event.preventDefault();event.stopImmediatePropagation();return;}
    if(alignment?.pointer===event.pointerId){alignment.pointer=undefined;controls.enabled=true;previewAlignment();event.preventDefault();event.stopImmediatePropagation();return;}
    if(originPick?.pointer===event.pointerId){const pick=originPick;if(pick.choice)input.origin(pick.id,pick.choice);originPick=undefined;ghost.visible=false;event.preventDefault();event.stopImmediatePropagation();request();return;}
    if(axisPicking?.pointer===event.pointerId){const origin=pointed({x:event.clientX,y:event.clientY}).origin;axisPicking.pointer=undefined;if(origin){if(!axisPicking.first){axisPicking.first=origin;input.feedback('Choose the second axis node · Esc cancels');}else try{input.axis(axisPicking.first,origin,axisPicking.up);axisPicking=undefined;axisView.preview();input.feedback('');}catch(error){input.feedback(error instanceof Error?error.message:String(error));}}return;}
    if(connectorDrag?.pointer===event.pointerId&&connectorDrag.button===event.button){const drag=connectorDrag,p={x:event.clientX,y:event.clientY},end=drag.project(p),target=pointed(p,new Set([key(drag.source)]),true).origin;cancelConnector();try{if(connectorDragged(drag.start,p))input.connectDrag(drag.source,target,xyz(end.divideScalar(scale)));else if(event.button===0)input.connect(drag.source);else input.menu(drag.source,p);}catch(error){input.feedback(error instanceof Error?error.message:String(error));}return;}

    if(navigation.acceptsRelease(event)&&navigation.finish()){secondary.cancel();secondarySurface=undefined;cancelOmnic();gesture=undefined;axisView.setCoordinatesVisible(coordinatesVisible);if(lastPoint)processPointer();request();return;}
    if(omnicGesture&&omnicGesture.id===event.pointerId){const gesture=omnicGesture,point=editPoint(event,gesture.surface);if(!(event.buttons&1)){omnicGesture=undefined;controls.enabled=!drive.active;}if(point)gesture.surface.up(point,event);else gesture.surface.cancel();if(event.button===2&&secondarySurface){secondarySurface.released=true;if(secondarySurface.context)secondarySurface=undefined;}request();return;}
    if((gesture?.mode==='move'||gesture?.mode==='range'||gesture?.mode==='drive')&&gesture.pointer===event.pointerId){if(inputFrame)cancelPointerFrame(inputFrame);lastPoint={x:event.clientX,y:event.clientY};processPointer();}
    const g=gesture;if(!g||g.pointer!==event.pointerId||g.button!==event.button)return;if(g.mode==='move')ghost.visible=false;g.end={x:event.clientX,y:event.clientY};g.dragged ||= Math.hypot(g.end.x-g.start.x,g.end.y-g.start.y)>=4;gesture=undefined;previewRange();rectangle.hidden=true;edges.visible=true;controls.enabled=!drive.active;
    try{
      if(g.mode==='paint'){if(!stroke?.session.points.length&&hoverCandidate&&!hoverCandidate.valid)input.feedback(hoverCandidate.rejection??'Choose a free brush placement.');finishPaint();return;}
      if(g.dragged&&g.mode==='move'){
        if(g.group){const plan=g.groupLanding;if(!plan){input.feedback(g.rejection??'That group landing is occupied.');return;}if(event.altKey){beginAlignment(g.origins,plan.origin,g.group.order);}else{input.groupMove(plan.targets);selectionGroup={ids:g.origins.map(key),order:g.group.order};}return;}

        g.moving??=new Set((prepareTranslation(operationWorld(),g.origins)([0,0,0]))?.keys()??g.origins.map(key));
        const landing=g.landing;if(!landing){input.feedback(g.rejection??'That landing is occupied.');return;}
        if(landing.frame&&g.origin&&landing.point)input.slot(g.origins,landing.frame,landing.point);else input.move(g.origins,landing.delta);return;
      }
      if(g.dragged&&g.mode!=='drive'){secondary.cancel();return;}
      if(event.button===2){secondary.release(()=>openPointerMenu(g.origin,g.end,g.edge),g.end)?.();return;}
      if(drive.active){relocationPin=drive.id;if(placeDrive(g.origin)&&!g.origin)input.clear();return;}
      if(g.axis&&!g.origin&&!drive.active){if(g.axisIndex===undefined)input.focusAxis(g.axis);return;}
      if(g.edge){cancelDrive();input.edge(g.edge);return;}
      if(input.picking()){if(g.origin)input.pick(g.origin,false,false);return;}
      if(event.shiftKey&&!drive.active){if(g.origin)input.connect(g.origin);return;}

      if(g.origin){const committed=input.committedSelection(),origins=pickupSelection(committed,g.origin,sameOrigin);mount(g.origin,g.end,origins);}else{input.clear();navigator.initialize(controls.target);navigator.position.copy(at(g.end,navigator.position));navigatorOffset.set(0,0,0);}
    }catch(error){gesture=g;restore();input.feedback(error instanceof Error?error.message:String(error));}
    finally{if(relocating.size||g.mode==='drive'){relocating.clear();presentation();}else request();}
  });
  canvas.addEventListener('dblclick',event=>event.preventDefault());
  canvas.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();if(secondarySurface){const pending=secondarySurface;pending.context=true;const point=editPoint(event,pending.surface);if(point)pending.surface.context(point,event);if(pending.released)secondarySurface=undefined;}else secondary.context()?.();});
  canvas.addEventListener('pointercancel',()=>{middlePress=undefined;creationRightPointer=undefined;boundRotation.cancel();navigation.finish(true);secondary.cancel();secondarySurface=undefined;cancelOmnic();restore();cancelDrive();});
  canvas.addEventListener('lostpointercapture',event=>{if(middlePress?.pointer===event.pointerId)middlePress=undefined;if(boundRotation.active)return;cancelOmnic();if(gesture?.mode!=='view')restore();});
  canvas.addEventListener('pointerleave',()=>{if(gesture||drive.active||boundRotation.active)return;hover=undefined;selected=input.hover();selectedEdges=[];selectedKeys=new Set(selected.map(key));hoverPresentation();});
  window.addEventListener('blur',()=>{secondary.cancel();secondarySurface=undefined;nudging.finish(true);navigation.finish(true);restoreNative();rebind();cancelOmnic();restore();cancelDrive();held.clear();});
  const cameraHistory:{position:T.Vector3;target:T.Vector3;up:T.Vector3;pov?:Origin;depth?:number;returnView?:{position:number[];target:number[];up:number[]}}[]=[];
  const remember=()=>{cameraHistory.push({position:camera.position.clone(),target:controls.target.clone(),up:camera.up.clone(),pov:pointOfView,depth:nodeViewDepth,returnView:userView?{position:userView.position,target:userView.target,up:userView.up}:undefined});if(cameraHistory.length>50)cameraHistory.shift();};
  let seenCamera:CameraState|undefined;
  function readCamera():CameraState{return {observer:{position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray()},user:structuredClone(userReference.read()),detached:userReference.detached,fov:camera.fov,zoom:camera.zoom,pov:pointOfView,depth:nodeViewDepth,returnView:userView?structuredClone(userView):undefined,contentsFaceCamera};}
  function restoreCamera(value:CameraState|undefined){
    if(value){const saved=value.observer;pointOfView=value.pov&&world.nodes.some(node=>sameOrigin(node.origin,value.pov!))?value.pov:undefined;nodeViewDepth=value.depth;userView=value.returnView;userReference.restore(value.user,value.detached);camera.position.fromArray(saved.position);controls.target.fromArray(saved.target);camera.up.fromArray(saved.up);camera.fov=value.fov;camera.zoom=value.zoom;contentsFaceCamera=value.contentsFaceCamera;camera.updateProjectionMatrix();camera.lookAt(controls.target);rebind();}
    seenCamera=value;request();
  }
  type Pose={position:number[];target:number[];up:number[];pov?:Origin;depth?:number;returnView?:{position:number[];target:number[];up:number[]}};
  const pose=():Pose=>({position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),pov:pointOfView,depth:nodeViewDepth,returnView:userView?{position:userView.position,target:userView.target,up:userView.up}:undefined});
  const recordCamera=(before:Pose,group?:string)=>{if(universalHistory.comparison.mode!=='before')universalHistory.record('world.camera',before,pose(),['camera'],universalHistory.contextPath,group);};
  let nativeBefore:Pose|undefined,nativeWheel=false;
  function restoreNative(){if(!nativeBefore)return;const value=nativeBefore;nativeBefore=undefined;pointOfView=value.pov;nodeViewDepth=value.depth;userView=value.returnView;camera.position.fromArray(value.position);camera.up.fromArray(value.up);controls.target.fromArray(value.target);camera.lookAt(controls.target);update(world,selected,filter,selectedEdges);}
  canvas.addEventListener('wheel',event=>{if(middlePress&&(middlePress.origin||!boundRotation.active)){event.preventDefault();event.stopImmediatePropagation();return;}if(boundRotation.wheel(event))return;if(gesture?.volume){selectionDepth=Math.max(1,Math.min(10000,selectionDepth+(event.deltaY>0?1:-1)));event.preventDefault();event.stopImmediatePropagation();input.feedback(`Selection depth ${selectionDepth}`);if(lastPoint)processPointer();}},{capture:true,passive:false});
  window.addEventListener('keydown',event=>{if(alignment&&/^[0-9]$/.test(event.key)){event.preventDefault();event.stopImmediatePropagation();const now=performance.now();alignment.digits=(now-(alignment.typedAt??0)>800?'':alignment.digits??'')+event.key;alignment.typedAt=now;alignment.interval=Math.min(9999,Number(alignment.digits))+1;previewAlignment();}else if(alignment&&matchesShortcut(event,worldBinding('Enter'))){event.preventDefault();event.stopImmediatePropagation();finishAlignment(true);}else if(alignment&&matchesShortcut(event,worldBinding('Esc'))){event.preventDefault();event.stopImmediatePropagation();finishAlignment();}},true);
  const nativeStart=()=>{nativeBefore??=pose();if(pointOfView){pointOfView=undefined;update(world,selected,filter,selectedEdges);}};
  const nativeEnd=()=>{if(nativeBefore){recordCamera(nativeBefore,nativeWheel?'camera.wheel':undefined);nativeBefore=undefined;}};
  function rebind(){controls=rebindOrbitControls(camera,canvas,controls);controls.addEventListener('change',request);controls.addEventListener('start',nativeStart);controls.addEventListener('end',nativeEnd);}
  controls.addEventListener('start',nativeStart);controls.addEventListener('end',nativeEnd);
  canvas.addEventListener('wheel',()=>{nativeWheel=true;},{capture:true,passive:true});
  universalHistory.register('world.camera',{read:pose,branch:false,matches:cameraHistoryMatches,validate:(value:Pose)=>{if(!value||![value.position,value.target,value.up].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))throw Error('Invalid camera history.');},write:(value:Pose)=>{
    if(![value.position,value.target,value.up].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))throw Error('Invalid camera history.');
    navigation.finish(true);cancelDrive();nativeBefore=undefined;
    pointOfView=value.pov;nodeViewDepth=value.depth;userView=value.returnView;camera.position.fromArray(value.position);camera.up.fromArray(value.up);controls.target.fromArray(value.target);camera.lookAt(controls.target);rebind();update(world,selected,filter,selectedEdges);request();
  }});
  universalHistory.register('world.camera.state',{read:readCamera,validate:validateCameraState,saveMain:input.saveMainCamera,write:(value:CameraState)=>{restoreCamera(value);presentation();input.cameraChanged(value);}});
  const navigation=createNavigationGesture({camera,scene,canvas,target:()=>controls.target,nodes:()=>visuals,
    document:()=>doc,displayPosition:id=>{const v=visuals.get(id);return v?point(xyz(displayed(v))):undefined;},viewRevision:()=>pushRevision,coordinates:()=>new Map([...grid.cells].map(([id,p])=>[id,cellPoint(p,scale)])),
    prepareLayout:ids=>prepareLatticeTransform(doc,ids,1,scale),selection:()=>selectedKeys,
    pointed:event=>{const hit=pointed({x:event.clientX,y:event.clientY});return hit.origin?key(hit.origin):undefined;},
    request,enabled:value=>{controls.enabled=value&&!drive.active;},rebind,feedback:input.feedback,
    commit:(ids,rotation,pivot,layout)=>input.transform(ids.map(id=>visuals.get(id)!.node.origin),rotation,{x:pivot.x/scale,y:pivot.y/scale,z:pivot.z/scale},layout),
    remember:before=>{cameraHistory.push({...before,pov:pointOfView,depth:nodeViewDepth,returnView:userView?{position:userView.position,target:userView.target,up:userView.up}:undefined});if(cameraHistory.length>50)cameraHistory.shift();recordCamera({position:before.position.toArray(),target:before.target.toArray(),up:before.up.toArray(),pov:pointOfView,depth:nodeViewDepth,returnView:userView?{position:userView.position,target:userView.target,up:userView.up}:undefined});},distanceLimits:()=>({min:controls.minDistance,max:controls.maxDistance}),
  });
  function cameraAction(action:CameraAction){
    if(action==='settings'){input.navigationSettings();return;}
    navigation.finish(true);cancelDrive();const before=pose();
    if(action==='back'){const pose=cameraHistory.pop();if(pose){pointOfView=pose.pov;nodeViewDepth=pose.depth;userView=pose.returnView;camera.position.copy(pose.position);camera.up.copy(pose.up);controls.target.copy(pose.target);update(world,selected,filter,selectedEdges);}}
    else {remember();
      if(action==='cameraOrigin'){camera.position.copy(DEFAULT_CAMERA_POSITION).multiplyScalar(scale);camera.up.set(0,1,0);controls.target.set(0,0,0);}
      if(action==='zoom100')camera.position.copy(controls.target).add(camera.getWorldDirection(new T.Vector3()).negate().multiplyScalar(DEFAULT_CAMERA_POSITION.length()*scale));
      if(action==='rollLeft'||action==='rollRight')camera.up.applyAxisAngle(camera.getWorldDirection(new T.Vector3()),(action==='rollLeft'?1:-1)*Math.PI/12);
      if(action==='front'||action==='all'){
        const ids=action==='all'?[...visuals.keys()]:[...selectedKeys];const bounds=new T.Box3();for(const id of ids){const v=visuals.get(id);if(v?.group.visible)bounds.union(new T.Box3().setFromObject(v.group));}
        if(!bounds.isEmpty()){const first=visuals.get(ids[0]),center=bounds.getCenter(new T.Vector3()),orientation=action==='front'?first?.group.quaternion??new T.Quaternion():camera.quaternion;const pose=frontOnPose(camera,center,orientation,bounds,{min:controls.minDistance,max:controls.maxDistance});camera.position.copy(pose.position);camera.up.copy(pose.up);controls.target.copy(pose.target);}
      }
    }
    camera.lookAt(controls.target);rebind();recordCamera(before);request();
  }
  function applyNodeView(origin:Origin,next:{position:Vec3;target:Vec3;up:Vec3},useOriginPlane=false){const before=pose();if(!pointOfView)userView=before;remember();pointOfView=origin;nodeViewDepth=useOriginPlane?0:new T.Vector3(...next.position).distanceTo(new T.Vector3(...next.target));camera.position.set(...next.position).multiplyScalar(scale);controls.target.set(...next.target).multiplyScalar(scale);camera.up.set(...next.up);camera.lookAt(controls.target);ghost.visible=false;axisView.setCoordinatesVisible(false);rebind();update(world,selected,filter,selectedEdges);recordCamera(before);canvas.focus();request();}
  let userPosition:ReturnType<typeof userPositionPlan>|undefined,userDistanceDigits='';
  function positionUser(distance?:number){
    cancelDrive();boundRotation.cancel();navigation.finish(true);const before=pose();
    if(distance===undefined){const center=new T.Vector3(...(selected.length?selectionCenter(world,selected):axisCenter(world,activeAxis()))).multiplyScalar(scale),bounds=new T.Box3();for(const id of selected.length?selected.map(key):[...visuals.keys()]){const visual=visuals.get(id);if(visual?.group.visible)bounds.expandByObject(visual.group);}if(bounds.isEmpty())bounds.setFromCenterAndSize(center,new T.Vector3(scale*2,scale*2,scale*2));userPosition=userPositionPlan(activeAxis(),center,new T.Vector3(...userReference.read().position),bounds,camera);userDistanceDigits='';}
    const next=userPosition!(distance===undefined?undefined:distance*scale),value={position:next.position.toArray(),target:next.target.toArray(),up:next.up.toArray()};
    if(userReference.detached)userReference.set(value);else{pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;camera.position.copy(next.position);controls.target.copy(next.target);camera.up.copy(next.up);camera.lookAt(controls.target);rebind();}update(world,selected,filter,selectedEdges);recordCamera(before,'camera.position-user');request();
  }
  canvas.addEventListener('pointerdown',()=>{userPosition=undefined;},true);
  let wheelOrbitBefore:ReturnType<typeof pose>|undefined;
  const boundRotation=createBoundRotation({scene,camera,cameraTarget:()=>controls.target,cameraCommit:()=>{if(wheelOrbitBefore){pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;recordCamera(wheelOrbitBefore);wheelOrbitBefore=undefined;}rebind();},canvas,host,read:()=>world,scale:()=>scale,hit:pointed,selected:()=>input.committedSelection().length?input.committedSelection():selected,reference:()=>activeAxis(),user:()=>userReference.read(),visual:id=>visuals.get(id),commit:input.rotateCommit,frameVisibility:(id,visible)=>axisView.referenceVisible(id,visible),enabled:value=>{controls.enabled=value&&!drive.active;},request,feedback:input.feedback});
  guardCameraPointer(canvas,active=>{controls.enabled=!active&&!navigation.active&&!drive.active;},()=>{navigation.finish(true);restoreNative();restore();cancelDrive();rebind();});
  const held=new Set<NudgeActionId>();let nudgeDepth=false;
  const nudging=createNudgeGesture({schedule:requestAnimationFrame,cancel:cancelAnimationFrame,now:()=>performance.now(),snapshot:()=>{
    if(navigation.active||omnicGesture)return null;
    const origins=[...(input.committedSelection().length?input.committedSelection():selected)];
    if(nudgeDepth&&!origins.length){navigator.initialize(controls.target);navigator.orientation.copy(camera.quaternion);const origin=navigator.position.clone();
      return {step:scale,frame:new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),navigator.forward()),preview:delta=>{navigator.position.copy(origin).add(delta);if(lastPoint)aimNavigator(lastPoint);request();},restore:()=>{},commit:()=>{}};
    }
    if(!origins.length||drive.active)return null;
    const resolve=prepareTranslation(operationWorld(),origins),snapshot=grid,reference=activeAxis(),orientation=camera.quaternion.clone(),root=locatePosition(origins[0])!;let landing:T.Vector3|undefined,rejection:string|undefined;
    return {step:1,frame:new T.Quaternion(),direction:actions=>axisNudgeDirection(reference,orientation,actions),preview:delta=>{let targets:ReturnType<typeof resolve>;rejection=undefined;try{targets=resolve(xyz(delta));}catch(error){rejection=error instanceof Error?error.message:String(error);landing=undefined;}if(targets){const target=targets.get(key(origins[0]))!;landing=new T.Vector3(...target.map((n,i)=>n-root[i]) as Vec3);for(const[id,p]of targets)visuals.get(id)?.group.position.set(...p).multiplyScalar(scale);}request();},
      restore:()=>{for(const[id,v]of visuals){const cell=snapshot.cells.get(id);if(cell)v.group.position.set(...vector(cellPoint(cell,scale)));}request();},commit:()=>{if(landing)input.move(origins,xyz(landing));else if(rejection)input.feedback(rejection);}};
  }});
  const arrowActions=ARROW_NUDGES;
  const pressedNudges=new Map<string,NudgeActionId>();
  window.addEventListener('keydown',event=>{if(event.defaultPrevented||event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable],.cm-editor,[data-input-owner]'))return;const entry=Object.entries(arrowActions).find(([key])=>matchesShortcut(event,worldBinding(key)));if(!entry)return;const action=entry[1];event.preventDefault();if(event.repeat)return;originSet?.cancel();commitSelection();boundRotation.cancel();finishAlignment();
    pressedNudges.set(event.code||event.key,action);if(!held.size)nudgeDepth=action==='nudgeUp'||action==='nudgeDown';held.add(action);nudging.update([...held]);});
  window.addEventListener('keyup',event=>{const code=event.code||event.key,action=pressedNudges.get(code);if(action){pressedNudges.delete(code);held.delete(action);nudging.update([...held]);}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){middlePress=undefined;held.clear();nudging.finish(true);navigation.finish(true);restoreNative();restore();cancelOmnic();cancelDrive();}else request();});
  input.subscribeAIReviews?.(()=>{if(world)refreshAIStatus();});
  return { update,previewPaint,previewAppearance,documentChanged(next:World){
    const changed=new Set<string>(),nodes=new Map(next.nodes.map(node=>[key(node.origin),node]));
    for(const [id,visual]of visuals){const node=nodes.get(id);if(node&&node!==visual.node){changed.add(id);visual.node=node;}}
    world=next;if(aiContextStates.size&&[...aiDependencies.values()].some(ids=>[...changed].some(id=>ids.has(id))))refreshAIStatus(changed);else aiStatusWorld=next;
  },session,commitSelection,saveCamera(){const state=readCamera();seenCamera=state;universalHistory.branches.changed('world.camera.state');input.cameraChanged(state);},restoreCamera(value:CameraState|undefined){restoreCamera(value);presentation();},point:creationPoint,center:()=>hoverCandidate?.valid?hoverCandidate.anchor:navigator.initialized?xyz(navigator.position.clone().divideScalar(scale)):xyz(controls.target.clone().divideScalar(scale)),request,
    editOmnic(surface:OmnicSurface){if(omnic!==surface){cancelOmnic();omnic=surface;request();}return()=>{if(omnic===surface){cancelOmnic();omnic=undefined;request();}};},
    focusInput(){canvas.focus();},
    get xrSupported(){return xrPanel?.supported??false;},enterXR:()=>xrPanel?.enter(),leaveXR:()=>xrPanel?.leave(),
    revealContent(origins:readonly Origin[]){for(const origin of origins){const id=key(origin);retained.closed.delete(id);retained.open.add(id);}presentation();},
    cameraState:readCamera,restoreComparisonCamera(value:CameraState){restoreCamera(value);seenCamera=world.camera;presentation();},
    get reference(){return activeAxis();},
    operationWorld(value:World){return operationWorld(value);},
    get selectionDepth(){return selectionDepth;},
    setSelectionDepth(value:number){if(!Number.isInteger(value)||value<1||value>10000)throw Error('Depth must be from 1 to 10,000 units.');selectionDepth=value;},
    get alignmentGap(){return alignment?alignment.interval-1:0;},
    alignSelection(){if(selected.length<2){input.feedback('Select multiple nodes.');return;}beginAlignment(selected,axisCenter(world,activeAxis()),selectionGroup?.order??xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)));},
    get moving(){return drive.active;},
    get selectingRange(){return gesture?.mode==='range';},
    toggleContentView(){const group=input.committedSelection();if(group.length>1){const close=group.every(origin=>nodeContentVisible(retained,key(origin),world.settings?.names,false,false));for(const origin of group){const id=key(origin);if(close){retained.open.delete(id);retained.closed.add(id);}else{retained.closed.delete(id);retained.open.add(id);}}presentation();return;}const origin=gesture?.mode!=='range'&&pointerInside&&lastPoint?pointed(lastPoint).origin:undefined;if(origin){const id=key(origin),visible=nodeContentVisible(retained,id,world.settings?.names,false,false);if(visible){retained.open.delete(id);retained.closed.add(id);}else{retained.closed.delete(id);retained.open.add(id);}presentation();return;}retained.open.clear();retained.closed.clear();contentViewChanging=true;try{input.toggleAllContent();}finally{contentViewChanging=false;}if(gesture?.mode==='range')previewRange(gesture);},
    get hoveredOrigin(){return pointerInside&&lastPoint?pointed(lastPoint).origin:undefined;},
    toggleHierarchyIsolation(){const origin=pointerInside&&lastPoint?pointed(lastPoint).origin:undefined;isolation.toggle(origin?[origin]:pointerInside?[]:isolation.active?isolation.roots:input.committedSelection());update(world,selected,filter,selectedEdges);},
    get hierarchyIsolated(){return isolation.active;},
    toggleHierarchy(nextOnly=false,content=false,isolate=false){const origin=pointerInside&&lastPoint?pointed(lastPoint).origin:undefined,group=input.committedSelection(),roots=origin?[origin]:isolate&&group.length?[...group]:isolation.active?[...isolation.roots]:[];if(isolate)isolation.ensure(roots);const visible=new Map(world.nodes.map(n=>[key(n.origin),nodeContentVisible(retained,key(n.origin),world.settings?.names,false,false)])),affected=input.hierarchy(roots,nextOnly,content);if(content){const close=affected.length>0&&affected.every(id=>visible.get(key(id)));for(const id of affected){if(close){retained.open.delete(key(id));retained.closed.add(key(id));}else{retained.closed.delete(key(id));retained.open.add(key(id));}}}if(isolate)update(world,selected,filter,selectedEdges);else presentation();},
    get inputContext(){return boundRotation.active?'rotate':alignment?'align':originPick?'origin':axisPicking?(axisPicking.first?'axis-second':'axis-first'):creating?'create':'world';},
    pickOrigin:pickSpatialOrigin,beginOriginSet,originAimPoint(){return pointerInside&&lastPoint?originTarget(lastPoint).position:undefined;},
    toggleCreation(){pointerAlt=false;originPick=undefined;creating=!creating;if(stroke)finishPaint(true);hoverPaint=undefined;hoverCandidate=undefined;ghost.visible=false;if(creating){creationParent=(pointerInside&&lastPoint?pointed(lastPoint).origin:undefined)??selected[0];cancelDrive();if(lastPoint)processPointer();}else axisView.brushCoordinates(world,activeAxis(),[],scale,camera,coordinatesVisible);request();return creating;},
    get canCreate(){return !hoverCandidate||hoverCandidate.valid;},
    toggleCoordinates(){coordinatesVisible=!coordinatesVisible;axisView.setCoordinatesVisible(coordinatesVisible);if(lastPoint)processPointer();request();},
    stamp(){if(hoverCandidate?.valid)input.paint(hoverCandidate.stamp,undefined,activeAxis()?.id,creating?creationParent:undefined);else input.feedback(hoverCandidate?.rejection??'Choose a free brush placement.');},
    mountHovered(){const origin=pointerInside&&lastPoint?pointed(lastPoint).origin:undefined;if(!origin)return false;const frame=activeAxis(),target=frame?axisCenter(world,frame):selected[0]&&locatePosition(selected[0]);if(!target){input.feedback('Select an origin first.');return true;}try{applyNodeView(origin,nodeOriginView(locatePosition(origin)!,target,xyz(camera.up)),true);}catch(error){input.feedback(error instanceof Error?error.message:String(error));}return true;},
    confirmRotation(){return boundRotation.confirm();},
    toggleContentsFacing(){contentsFaceCamera=!contentsFaceCamera;request();},
    positionUser(){positionUser();},
    userPositionKey(key:string){if(!userPosition)return false;if(/^\d$/.test(key)){if(userDistanceDigits.length>=7)return true;userDistanceDigits+=key;const distance=Number(userDistanceDigits);if(distance>0)positionUser(distance);return true;}userPosition=undefined;return false;},
    rotateHovered(){const p=lastPoint??{x:canvas.getBoundingClientRect().left+canvas.clientWidth/2,y:canvas.getBoundingClientRect().top+canvas.clientHeight/2};if(!selected.length&&!pointerInside)return;boundRotation.startWheel({button:1,clientX:p.x,clientY:p.y,preventDefault(){},stopImmediatePropagation(){}} as PointerEvent,pointerInside?pointed(p).origin:undefined);},
    menuHovered(){if(!pointerInside||!lastPoint||gesture||creating||alignment||boundRotation.active||originPick||axisPicking||connectorDrag||input.picking())return;const p=lastPoint,hit=pointed(p);openPointerMenu(hit.origin,p,hit.edge);},
    moveHovered(){const p=lastPoint??{x:canvas.getBoundingClientRect().left+canvas.clientWidth/2,y:canvas.getBoundingClientRect().top+canvas.clientHeight/2};if(drive.active){aimNavigator(p);placeDrive(pointerInside?pointed(p).origin:undefined);return;}const origins=selected.length?[...selected]:pointerInside?[pointed(p).origin].filter((id):id is Origin=>!!id):[];if(origins.length)mount(origins[0],p,origins);},
    mountTarget(){
      const hovered=pointerInside&&lastPoint?pointed(lastPoint).origin:undefined,userHit=pointerInside&&lastPoint&&boundRotation.userAt(lastPoint);
      cancelDrive();boundRotation.cancel();navigation.finish(true);
      if(hovered&&(!pointOfView||!sameOrigin(hovered,pointOfView))){
        userReference.dismount();const position=locatePosition(hovered)!,origin=axisCenter(world,activeAxis());let next;
        if(new T.Vector3(...position).distanceTo(new T.Vector3(...origin))<1e-7){const forward=camera.getWorldDirection(new T.Vector3());next={position:[...position] as Vec3,target:xyz(new T.Vector3(...position).add(forward)),up:xyz(camera.up)};}else next=nodeOriginView(position,origin,xyz(camera.up));
        applyNodeView(hovered,next,true);return;
      }
      const before=pose();
      if(userHit){const next=userReference.mount()??userReference.read();pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;camera.position.fromArray(next.position);controls.target.fromArray(next.target);camera.up.fromArray(next.up);camera.lookAt(controls.target);}
      else {userReference.dismount();pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;}
      rebind();update(world,selected,filter,selectedEdges);recordCamera(before);canvas.focus();request();
    },
    get userDetached(){return userReference.detached;},
    toggleUser(){cancelDrive();boundRotation.cancel();navigation.finish(true);const before=pose();if(!userReference.detached){userReference.dismount();}else{const next=userReference.mount()!;pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;camera.position.fromArray(next.position);camera.up.fromArray(next.up);controls.target.fromArray(next.target);camera.lookAt(controls.target);}rebind();update(world,selected,filter,selectedEdges);recordCamera(before);canvas.focus();request();},
    get inNodeView(){return !!pointOfView;},
    enterNode(origin:Origin,id:string){const relation=world.axes?.find(frame=>frame.id===id);if(relation)applyNodeView(origin,endpointView(world,relation,origin));},
    leaveNode(){if(!userView)return;const before=pose(),next=userView;remember();pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;camera.position.fromArray(next.position);camera.up.fromArray(next.up);controls.target.fromArray(next.target);camera.lookAt(controls.target);rebind();update(world,selected,filter,selectedEdges);recordCamera(before);canvas.focus();request();},
    frameBasis(){return {right:xyz(new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)),up:xyz(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion))};},
    startAxis(){axisPlanCache=undefined;ghost.visible=false;axisView.setCoordinatesVisible(false);navigation.finish(true);restore();cancelDrive();axisView.preview();axisPicking={up:xyz(new T.Vector3(0,1,0).applyQuaternion(camera.quaternion))};canvas.focus();input.feedback('Choose two nodes for an axis · Esc cancels');},
    focusAxis(){const before=pose();remember();const previous=pointOfView;pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;if(previous)update(world,selected,filter,selectedEdges);ghost.visible=false;axisView.setCoordinatesVisible(false);const axis=activeAxis();if(!axis)return false;const next=axisPose(world,axis,scale,camera,{min:controls.minDistance,max:controls.maxDistance});camera.position.copy(next.position);camera.up.copy(next.up);controls.target.copy(next.target);camera.lookAt(next.target);rebind();recordCamera(before);canvas.focus();request();return true;},
    connect(origin:Origin){cancelDrive();connectionSource=origin;connectionLine.visible=false;request();},
    cancel(){const wasOriginSet=!!originSet;originSet?.cancel();const wasMiddle=!!middlePress;middlePress=undefined;const wasCreating=wasOriginSet||wasMiddle||creating||!!originPick||altPreview||!!alignment||boundRotation.active;boundRotation.cancel();finishAlignment();originPick=undefined;altPreview=false;pointerAlt=false;creating=false;ghost.visible=false;hoverCandidate=undefined;const active=wasCreating||!!axisPicking||!!connectionSource||navigation.active||cancelOmnic()||!!gesture||drive.active||!!connectorDrag;axisPicking=undefined;axisView.preview();connectionSource=undefined;connectionLine.visible=false;navigation.finish(true);nudging.finish(true);restore();cancelDrive();held.clear();return active;},
    variants(origin:Origin, enabled?:boolean){const id=key(origin);if(enabled===true)variants.add(id);else if(variants.has(id))variants.delete(id);else variants.add(id);update(world,selected,filter,selectedEdges);},
    camera:cameraAction,
    previewColor(origins:readonly Origin[],color:string){for(const origin of origins)visuals.get(key(origin))?.body.material.color.set(color);request();},
    focus(origins:readonly Origin[],fit=false){const before=pose();remember();const previous=pointOfView;pointOfView=undefined;nodeViewDepth=undefined;userView=undefined;if(previous)update(world,selected,filter,selectedEdges);ghost.visible=false;axisView.setCoordinatesVisible(false);const points=origins.map(origin=>{const v=visuals.get(key(origin));return v?displayed(v):undefined;}).filter((p):p is T.Vector3=>!!p);if(!points.length)return;const center=points.reduce((sum,p)=>sum.add(p),new T.Vector3()).divideScalar(points.length),shift=center.clone().sub(controls.target);camera.position.add(shift);controls.target.copy(center);if(fit){const radius=Math.max(2*scale,...points.map(p=>p.distanceTo(center)));camera.position.copy(center).add(camera.getWorldDirection(new T.Vector3()).multiplyScalar(-radius/Math.tan(T.MathUtils.degToRad(camera.fov/2))*1.4));}controls.update();recordCamera(before);canvas.focus();request();},
  };
}
