import {makeRoomForPanel,registerFloatingPlacement,scheduleWindowPlacement} from '../../../ui/panel.ts';
import {registerWindow} from '../../../ui/windowDismissal.ts';
import {horizontalWindowEdge,otherWindowBounds} from '../../../ui/windowExpansion.ts';
import {residentRenderSlice} from './renderSubscriptions';
import { activateFrameContext } from "./ActiveContext";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Rnd } from "react-rnd";
import { createPortal } from "react-dom";
import { fitWindow, getContainer, ownerOf, releaseResident, reopenContainer, type WindowState } from "./layout";
import { useUITracked, UIHomeContext, UIContainerContext, UIPathContext } from "./context";
import { FrameChrome } from "./FrameChrome";
import { useDockHost } from "./DockHost";
import { useFrameBounds } from "./frameBounds";
import { useDockResident, useDockWorkspace } from "./DockWorkspace";
import { fitDockRect } from "./docking";
import { keepFloatingHandleVisible } from "./positioning";
import { cursorPosition } from "./cursorPosition";
import { useWindowLayer } from "./useWindowLayer";
import { circularFrameExtent } from './frameShape';
export { nextWindowLayer } from "./layers";
export function FloatingWindow({
  id,
  title,
  label = title,
  children,
  residentArea,
  footer,
  onClose,
  onMinimize,
  dismissOnEscape = true,
  closeLabel = `Close ${label}`,
  width = 420,
  height = 560,
  x,
  y,
  role = "dialog",
  openAtCursor = role === "dialog",
  openingKey,
  className = "",
  modal = false,
  contextController = false,
  onInteract,
  shape = 'rectangle',
  makeRoomOnOpen = false,
  openingActionId,
}: {
  id: string;
  title: string;
  label?: string;
  children: ReactNode;
  /** Collections can supply their existing resident renderer, keeping one payload per member. */
  residentArea?: ReactNode;
  /** Non-scrolling actions beneath the window body, using the same theme/ownership. */
  footer?: ReactNode;
  onClose?: () => void | boolean;
  /** Return false to keep the window expanded until pending work is resolved. */
  onMinimize?: () => void | boolean;
  dismissOnEscape?: boolean;
  closeLabel?: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  role?: "dialog" | "complementary";
  /** Popups open at the pointer; persistent workspace panels opt out. */
  openAtCursor?: boolean;
  openingKey?: string | number;
  className?: string;
  modal?: boolean;
  /** Controller chrome and inspection refreshes retain the source editing context. */
  contextController?: boolean;
  onInteract?: () => void;
  shape?:'rectangle'|'circle';
  makeRoomOnOpen?:boolean;
  openingActionId?:string;
}) {
  const ui = useUITracked(ui=>residentRenderSlice(ui,`window:${id}`));
  const { ref, bounds, element } = useFrameBounds();
  const dragged=useRef(false);
  const placementDone=useRef(false);
  const initial: WindowState = {
    x: x ?? (window.innerWidth - width) / 2,
    y: y ?? Math.max(8, (window.innerHeight - height) / 2),
    width,
    height,
    collapsed: false,
    pinned: false,
  };
  const saved = ui.layout.windows[id] ?? initial;
  const key = `window:${id}`,
    owner = ownerOf(ui.layout, key),
    host = useDockHost(key);
  const circleSize=circularFrameExtent({width:Math.min(saved.width,innerWidth-16),height:Math.min(saved.height,innerHeight-16)},saved,initial);
  const state = fitWindow(shape==='circle'&&!saved.collapsed?{...saved,width:circleSize,height:circleSize}:saved, window.innerWidth, window.innerHeight);
  const workspace = useDockWorkspace();
  const viewport = { x: 8, y: 8, width: innerWidth-16, height: innerHeight-16 };
  const available = !owner && !openAtCursor && workspace.active ? workspace.floating : viewport;
  const desired = state.collapsed ? { x: saved.x+bounds.x, y: saved.y+bounds.y, width: bounds.width, height: bounds.height } : state;
  const visible = useDockResident(key, saved.floatingOverflow ? keepFloatingHandleVisible(desired, viewport, saved.chrome?.handle) : fitDockRect(desired, available), !saved.closed && !owner && !openAtCursor, saved.floatingOverflow);
  const dockFill = !!host?.classList.contains("ui-dock-fill");
  // Legacy rectangular geometry projects into the new circle without deleting
  // saved placement/customization. Square user resizes retain their chosen size.
  const diameter=Math.min(circularFrameExtent(visible,saved,initial),...(owner&&host?[host.clientWidth,host.clientHeight].filter(size=>size>0):[]));
  const stacked = !dockFill && !!owner && getContainer(ui.layout, owner)?.layoutMode === "stacked";
  useLayoutEffect(() => {
    ui.defaults.set(id, initial);
    return () => {
      ui.defaults.delete(id);
    };
  }, [id]);
  const [z, raise] = useWindowLayer();
  useLayoutEffect(()=>{
    if(!element||saved.closed)return;
    return registerWindow(element,()=>ui.frameActions.get(key)?.onClose?.(),0,dismissOnEscape,undefined,edge=>{
      const frame=element.closest<HTMLElement>('.floating-window');
      if(!frame||owner||stacked||dockFill)return;
      const rect=frame.getBoundingClientRect(),target=horizontalWindowEdge({left:available.x,top:available.y,width:available.width,height:available.height},rect,edge,otherWindowBounds(frame)),x=target.left;
      if(Math.abs(x-rect.left)<1)return;
      ui.update(layout=>{
        const current=layout.windows[id]??initial;
        const next=fitWindow({...current,x},window.innerWidth,window.innerHeight);
        return {...layout,windows:{...layout.windows,[id]:next}};
      });
    });
  },[element,key,saved.closed,dismissOnEscape,owner,stacked,dockFill,available.x,available.width,ui.update]);
  useLayoutEffect(() => {
    if (!element || owner || saved.closed || saved.collapsed) return;
    const frame = element.closest<HTMLElement>('.floating-window');
    if (!frame) return;
    const stop = registerFloatingPlacement(frame, box => {
      const left = Math.max(box.left, 8), top = Math.max(box.top, 8);
      const right = Math.min(box.left + box.width, innerWidth - 8);
      const bottom = Math.min(box.top + box.height, innerHeight - 8);
      const availableWidth = Math.max(1, right - left), availableHeight = Math.max(1, bottom - top);
      const size = shape === 'circle' ? Math.min(availableWidth, availableHeight) : undefined;
      const width = size ?? availableWidth, height = size ?? availableHeight;
      ui.update(layout => {
        const current = layout.windows[id] ?? initial;
        return {...layout, windows: {...layout.windows, [id]: {
          ...current, x: left + (availableWidth - width) / 2,
          y: top + (availableHeight - height) / 2, width, height,
          viewport: undefined, floatingOverflow: false,
        }}};
      });
    });
    if (makeRoomOnOpen && !placementDone.current) scheduleWindowPlacement(() => {
      if (!frame.isConnected || placementDone.current) return;
      placementDone.current = true;
      const rect = frame.getBoundingClientRect();
      makeRoomForPanel(frame, {left:rect.left, top:rect.top, width:rect.width, height:rect.height});
    }, openingActionId);
    return stop;
  }, [element, owner, saved.closed, saved.collapsed, id, shape, makeRoomOnOpen, openingActionId, ui.update]);
  useLayoutEffect(() => { if (!contextController && !saved.closed && !state.collapsed) activateFrameContext(ui, key); }, [id, openingKey,contextController]);
  // Mounting a caller-controlled window is an explicit open request. Repair
  // stale closed flags from tab/fallback closes through the same model path.
  useLayoutEffect(() => {
    if (onClose) ui.update(layout => layout.windows[id]?.closed ? reopenContainer(layout, key) : layout);
  }, [id, openingKey]);
  useLayoutEffect(() => {
    if (!openAtCursor) {
      // Reveal a persistent controller without moving it or writing its geometry.
      if (openingKey !== undefined) raise();
      return;
    }
    if (owner) return;
    const point = cursorPosition();
    ui.update(layout => {
      const current = layout.windows[id] ?? initial;
      const side=circularFrameExtent({width:Math.min(current.width,innerWidth-16),height:Math.min(current.height,innerHeight-16)},current,initial);
      const atPointer=fitWindow({...current,...point,...(shape==='circle'?{width:side,height:side}:{}),collapsed:false,closed:false,floatingOverflow:false},innerWidth,innerHeight);
      return {
        ...layout,
        windows: {
          ...layout.windows,
          [id]: shape==='circle'?{...current,x:atPointer.x,y:atPointer.y,collapsed:false,closed:false,floatingOverflow:false}:atPointer,
        },
      };
    });
    raise();
    // Opening a new target also repositions an editor that is already mounted.
    // Saved coordinate updates during dragging must not recenter it.
  }, [id, openAtCursor, openingKey]);
  const set = (patch: Partial<WindowState>) => {
    if (patch.collapsed === true && !saved.collapsed && onMinimize?.() === false) return false;
    ui.update((layout) => ({
      ...layout,
      windows: {
        ...layout.windows,
        [id]: (() => {
          const next = fitWindow({ ...saved, ...patch }, window.innerWidth, window.innerHeight);
          return next.collapsed && !next.floatingOverflow && !saved.viewport
            ? {
                ...next,
                x:
                  Math.max(
                    8,
                    Math.min((patch.x ?? saved.x) + bounds.x, window.innerWidth - bounds.width - 8),
                  ) - bounds.x,
                y:
                  Math.max(
                    8,
                    Math.min(
                      (patch.y ?? saved.y) + bounds.y,
                      window.innerHeight - bounds.height - 8,
                    ),
                  ) - bounds.y,
              }
            : next;
        })(),
      },
    }));
    return true;
  };
  useEffect(() => {
    let previousWidth = innerWidth, previousHeight = innerHeight;
    const resize = () => {
      const width = innerWidth, height = innerHeight;
      if (!width || !height || (width === previousWidth && height === previousHeight)) return;
      const scaleX = width / previousWidth, scaleY = height / previousHeight;
      previousWidth = width;
      previousHeight = height;
      ui.update(layout => {
        if (ownerOf(layout, key)) return layout;
        const current = layout.windows[id] ?? initial;
        if (current.closed || current.collapsed || current.viewport) return layout;
        const scaleSize = shape === 'circle' ? Math.sqrt(scaleX * scaleY) : undefined;
        const next = fitWindow({
          ...current,
          x: current.x * scaleX,
          y: current.y * scaleY,
          width: current.width * (scaleSize ?? scaleX),
          height: current.height * (scaleSize ?? scaleY),
        }, width, height);
        return {...layout, windows: {...layout.windows, [id]: next}};
      });
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [id, key, shape, ui.update]);
  if (saved.closed || owner && !host) return null;
  return createPortal(
    <>
      {modal && !state.collapsed && !owner && (
        <div className="floating-backdrop" style={{ zIndex: z - 1 }} onClick={onClose} />
      )}
      <Rnd
        data-ui-frame-shape={shape}
        data-ui-free-placement={openAtCursor ? "viewport" : "workspace"}
        className={`floating-window ${shape==='circle'?'floating-window-circle ':''}${state.collapsed ? "is-collapsed" : ""} ${stacked ? "ui-stacked-window" : ""} ${owner ? "docked-window" : ""} ${className}`}
        position={
          owner
            ? { x: 0, y: 0 }
            : { x: visible.x, y: visible.y }
        }
        size={{
          width: shape==='circle'&&!state.collapsed?diameter:stacked ? "100%" : state.collapsed
            ? visible.width
            : owner
              ? Math.min(state.width, host?.clientWidth ?? state.width)
              : visible.width,
          height: shape==='circle'&&!state.collapsed?diameter:stacked ? "auto" : owner ? state.collapsed ? bounds.height : state.height : visible.height,
        }}
        style={{ position: stacked ? "relative" : owner ? "absolute" : "fixed", zIndex: z }}
        minWidth={stacked ? 0 : Math.min(state.collapsed ? 40 : 240, shape==='circle'?diameter:visible.width)}
        minHeight={stacked ? 0 : Math.min(state.collapsed ? 44 : 120, shape==='circle'?diameter:visible.height)}
        maxWidth={saved.floatingOverflow && !owner ? undefined : available.width}
        maxHeight={stacked || saved.floatingOverflow && !owner ? undefined : available.height}
        dragHandleClassName="floating-title"
        cancel="input,select,a,button:not([data-ui-frame-toggle])"
        disableDragging={!ui.canMove(key)}
        enableResizing={!state.viewport && !dockFill && !stacked && ui.canMove(key) && !state.collapsed}
        dragGrid={[8, 8]}
        resizeGrid={[8, 8]}
        lockAspectRatio={shape==='circle'&&!state.collapsed}
        onMouseDown={(event) => {
          // Portal events also bubble through their React owner. A child editor
          // must not raise the library/inspector that opened it above itself.
          event.stopPropagation();
          if (!(event.currentTarget instanceof Element) || !event.currentTarget.contains(event.target as Node)) return;
          dragged.current=false;raise();
        }}
        onDragStart={()=>{dragged.current=false;}}
        onDrag={(_,data)=>{if(Math.hypot(data.x-visible.x,data.y-visible.y)>=3)dragged.current=true;}}
        onDragStop={(_, data) => { set({ x: data.x-(shape==='circle'&&state.collapsed?bounds.x:0), y: data.y-(shape==='circle'&&state.collapsed?bounds.y:0) }); }}
        onResizeStop={(_, __, ref, ___, position) =>
          set({ width: ref.offsetWidth, height: ref.offsetHeight, ...(owner ? {} : position) })
        }
        resizeHandleComponent={{
          topLeft: <span className="window-resize-grip top-left" aria-label={`Resize ${label} from top left`} />,
          topRight: <span className="window-resize-grip top-right" aria-label={`Resize ${label} from top right`} />,
          bottomLeft: <span className="window-resize-grip bottom-left" aria-label={`Resize ${label} from bottom left`} />,
          bottomRight: <span className="window-resize-grip" aria-label={`Resize ${label}`} />,
        }}
        resizeHandleStyles={shape==='circle'?{topLeft:{left:'14.645%',top:'14.645%'},topRight:{right:'14.645%',top:'14.645%'},bottomLeft:{left:'14.645%',bottom:'14.645%'},bottomRight:{right:'14.645%',bottom:'14.645%'}}:undefined}
      >
        <div
          ref={ref}
          onClickCapture={(event)=>{
            if(dragged.current){dragged.current=false;event.preventDefault();event.stopPropagation();return;}
            // Shared window interaction commits only after the drag guard accepts
            // a click. Mouse-down may raise/focus a window, but cannot pin/activate it.
            if(!event.defaultPrevented&&event.currentTarget.contains(event.target as Node))onInteract?.();
          }}
          role={role}
          aria-label={label}
          aria-modal={(modal && !state.collapsed) || undefined}
          className={`floating-window-content ${state.collapsed ? "ui-frame-root" : ""}`}
          style={
            state.collapsed
              ? {
                  width: stacked ? "100%" : state.width,
                  height: 44,
                  position: "relative",
                  left: stacked ? 0 : -bounds.x,
                  top: stacked ? 0 : -bounds.y,
                  ...(shape==='circle'?{'--circle-handle-y':`${circleSize/2-20}px`}:{}),
                }
              : undefined
          }
          data-ui-resident-root={key} data-input-owner="" data-spatial-exclude={id==='omnic-composer'?'':undefined}
          data-context-controller={contextController || undefined}
          onClick={(e) => e.stopPropagation()}
        >
          <FrameChrome
            container={key}
            title={label}
            state={state}
            onChange={set}
            onClose={
              onClose
                ? () => {
                    // A pending-edit guard can veto closing before ownership changes.
                    if (onClose() === false) return false;
                    if (owner) ui.update((s) => releaseResident(s, key));
                    return true;
                  }
                : undefined
            }
            closeLabel={closeLabel}
            symbol={shape==='circle'?'◇':undefined}
            tooltip={shape==='circle'?label:undefined}
          />
          <div className="floating-body" hidden={state.collapsed}>
            <UIHomeContext.Provider value={key}>
              <UIPathContext.Provider value={[key]}><UIContainerContext.Provider value={key}>
                {children}
                {residentArea}
              </UIContainerContext.Provider></UIPathContext.Provider>
            </UIHomeContext.Provider>
          </div>
          {footer && !state.collapsed && <div className="floating-footer" data-appearance-editor>
            <UIHomeContext.Provider value={key}>
              <UIPathContext.Provider value={[key]}><UIContainerContext.Provider value={key}>
                {footer}
              </UIContainerContext.Provider></UIPathContext.Provider>
            </UIHomeContext.Provider>
          </div>}
        </div>
      </Rnd>
    </>,
    owner ? host! : window.document.body,
  );
}
