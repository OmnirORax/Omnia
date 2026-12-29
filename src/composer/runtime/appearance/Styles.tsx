import {textGlowShadow} from '../../../properties/textGlow.ts';
import {patternApplies,patternCSS} from '../paint/routing.ts';
import {patternTile} from '../paint/pattern.ts';
import {translucentOpacity} from '../properties/translucency.ts';
import { useMemo } from "react";
import { fontFamily } from "../fonts";
import { connected } from "./model";
import { useAppearance } from "./Context";
import { tint } from "./resolve";
import { brightHex } from "./resolve";
import { ScopedTextAppearance } from "./ScopedTextAppearance";
import { partSelector, scopeDepth } from "./partScope";
import { TARGETS,spatialPaintChannel,sharedUIDecoration,UI_DECORATION } from "./registry";

/** Renderer adapter: styling bindings are declared alongside registered targets. */
export function AppearanceStyles() {
  const context = useAppearance();
  const css = useMemo(() => {
    if (!context || context.safe) return "";
    const { legacyBase: base, state, targets } = context,
      rules: string[] = ["body *{--omnium-custom-shadow:0 0 0 transparent;--omnium-pattern-text:none;--omnium-pattern-surface:none}"];
    const read = context.read, index = context.hierarchy.index;
    const patternActive=!!context.pattern&&(context.pattern.settings.global||Object.values(state.values).some(values=>values.patternUse==='on'));
    for (const target of [...targets].sort(
      (a, b) => (a.instance ? scopeDepth(a.instance) : -1) - (b.instance ? scopeDepth(b.instance) : -1),
    )) {
      const binding = target.binding;
      if (target.instance?.part?.text !== undefined) continue;
      if (target.aggregate && !target.instance) continue;
      if (!binding?.selector || !binding.css || !target.properties) continue;
      const values = state.values[target.id] ?? {};
      const paint=context.pattern, patterned=!!paint&&!!binding.patternRole&&patternApplies(state,targets,target,paint.settings.global,index);
      const resetPatternText=patternActive&&binding.patternRole==='text'&&!patterned;
      const icon = binding.animation?.kind === "icons" && binding.css === "color";
      const active = target.properties
        .filter(
          (p) =>
            !["effect", "speed", "intensity", "density", "size", "length"].includes(p) &&
            !p.startsWith("effect")&&p!=="patternUse",
        )
        .some((p) => values[p] !== undefined || !connected(state, targets, target.id, p, index));
      const legacyText = !!binding.text && (base.textColor !== undefined || base.textGlow > 0);
      // Always establish an icon's own ink, even before it has an override.
      // Otherwise currentColor falls through to a styled text container.
      if (!active && !legacyText && !icon&&!patterned&&!resetPatternText) continue;
      const color = (patterned&&paint?paint.colors[0]:read(target, "color")) as string,
        brightness = binding.text?1:read(target, "brightness") as number,
        opacity = binding.text?1:translucentOpacity(Number(read(target, "opacity")),Number(read(target,"translucency"))),
        glow = read(target, "glow") as number,glowColor=String(read(target,"glowColor"));
      const owner = target.instance?.owner;
      const scope = owner
        ? owner.startsWith("function:")
          ? `[data-ui-function="${CSS.escape(owner.slice(9))}"]`
          : `:is([data-ui-resident-root="${CSS.escape(owner)}"],[data-ui-proxy-for="${CSS.escape(owner)}"])`
        : undefined;
      // Keep the source binding's specificity while restricting its match to
      // the exact address, so a broad local rule cannot override a narrower edit.
      const baseSelector = target.instance?.part ? TARGETS.find(base => base.id === target.instance!.base)?.binding?.selector?.replace(/::placeholder/g, "") : undefined;
      const selector = target.instance?.part
        ? `${partSelector(target.instance)}:is(:where(*),${baseSelector ?? "*"})${target.instance.base === "text.ui.placeholders" ? "::placeholder" : ""}` : scope
        ? `:is(${scope}:is(${binding.selector}),${scope} :is(${binding.selector}))`
        : `:is(${binding.selector})`;
      const paintSelector = target.instance?.part ? selector : binding.selector.includes("::")
        ? binding.selector
            .split(",")
            .map((part) => (scope ? `${scope} ${part}` : part))
            .join(",")
        : selector;
      // A collapsed frame retains its expanded coordinate space for header
      // placement; that invisible carrier must never receive surface paint.
      const rawSelector = binding.text ? paintSelector : `${paintSelector}:not(.floating-window.is-collapsed > .floating-window-content,.function-frame.collapsed > .ui-frame-root)`;
      const rootSelector = target.instance?.part && target.instance.owner === "app"
        ? ":root[data-omnium-theme]" : ":root[data-omnium-theme] body";
      const declarations: string[] = [];
      const get = (p: string) => read(target, p);
      const custom = (p: string) =>
        values[p] !== undefined || !connected(state, targets, target.id, p, index);
      const baseId = target.instance?.base ?? target.id;
      const buttonSurface = baseId === "ui.buttons.background";
      const windowSurface = baseId === "ui.windows.background";
      if(binding.text||icon){
        declarations.push(`--omnium-native-spatial-manual:${values.color!==undefined?'yes':'no'}`);
      }
      const channel = spatialPaintChannel(target);
      const spatial = channel==='icon'?undefined:channel;
      const box = spatial==='border'?'border':'background';
      if(spatial){
        if(spatial!=='border')declarations.push(`--omnium-spatial-background:${spatial}`);
        declarations.push(`--omnium-spatial-${box}-brightness:${brightness}`);
      }
      if ((!binding.text&&!(sharedUIDecoration(binding)&&binding.css==="border-color")) || ["color", "brightness", "opacity", "translucency"].some(custom) || legacyText) {
        const ink = binding.text ? color : tint(color, brightness, opacity);
        const source = buttonSurface ? `var(--spatial-button-color,${ink})` : ink;
        declarations.push(`${binding.css}:${spatial?`var(--omnium-spatial-hide-${box},${source})`:source} !important`);
        if(baseId==="ui.toggles.indicator")declarations.push(`--omnium-toggle-ink:${ink}`);
      }
      if (buttonSurface) declarations.push(`--omnium-button-opacity:${opacity * 100}%`);
      if(sharedUIDecoration(binding)&&binding.css==='border-color')declarations.push(`border-color:var(--omnium-spatial-hide-border,${UI_DECORATION.color}) !important`);
      if (icon) {
        declarations.push("-webkit-text-fill-color:currentColor !important", "-webkit-text-stroke:0 !important", "text-shadow:none !important", "font-family:system-ui !important", "letter-spacing:normal !important",
          `filter:saturate(${Number(get("saturation"))})${glow > 0 ? ` drop-shadow(0 0 ${glow * 8}px ${glowColor})` : ""} !important`);
      } else if (binding.text) {
        if (["glow", "glowSpread", "glowColor", "color", "brightness", "opacity", "translucency"].some(custom) || legacyText)
          declarations.push(`text-shadow:${textGlowShadow(glow,tint(glowColor,1,opacity),Number(read(target,"glowSpread")))} !important`);
        if (custom("font"))
          declarations.push(
            `font-family:${fontFamily(read(target, "font"))} !important`,
          );
        for (const [p, css, suffix] of [
          ["textSize", "font-size", "px"],
          ["textWeight", "font-weight", ""],
          ["textSpacing", "letter-spacing", "px"],
        ])
          if (custom(p) && target.properties.includes(p))
            declarations.push(`${css}:${get(p)}${suffix} !important`);
      } else {
        if (binding.css === "border-color") {
          if (custom("contourWidth"))
            declarations.push(`border-width:${get("contourWidth")}px !important`);
          if (custom("contourStyle"))
            declarations.push(`border-style:${get("contourStyle")} !important`);
        }
        if (binding.css === "background-color") {
          if (custom("rounding"))
            rules.push(
              `${rootSelector} ${rawSelector}:not(.shape-circle,.shape-triangle,input[type="color"],.shape-circle button,.shape-triangle button){border-radius:${get("rounding")}px !important}`,
            );
          if (["gradient", "gradientColor", "gradientAngle"].some(custom)) {
            const image = get("gradient")
              ? `linear-gradient(${get("gradientAngle")}deg,${tint(color, brightness, opacity)},${tint(String(get("gradientColor")), brightness, opacity)})`
              : "none";
            if (windowSurface) declarations.push(`--omnium-window-image:${image}`);
            const source = windowSurface ? `var(--spatial-window-image,${image})`
              : buttonSurface ? `var(--spatial-button-surface,${image})` : image;
            declarations.push(`background-image:${source} !important`);
          }
          if (["shadowStrength", "shadowSpread", "shadowX", "shadowY"].some(custom))
            declarations.push(
              `--omnium-custom-shadow:${get("shadowX")}px ${get("shadowY")}px 12px ${get("shadowSpread")}px rgba(0,0,0,${get("shadowStrength")})`,
            );
        }
        declarations.push(
          `${binding.css === "accent-color" ? "filter" : "box-shadow"}:${sharedUIDecoration(binding)?UI_DECORATION.shadow:glow > 0 ? (binding.css === "accent-color" ? `drop-shadow(0 0 ${glow * 7}px ${glowColor})` : `var(--omnium-custom-shadow),0 0 ${glow * 14}px ${tint(glowColor, brightness, 0.45)}`) : binding.css === "accent-color" ? "none" : "var(--omnium-custom-shadow)"} !important`,
        );
        if (target.properties.includes("blur"))
          declarations.push(
            `backdrop-filter:blur(${Number(read(target, "blur"))}px) !important`,
          );
      }
      rules.push(`${rootSelector} ${rawSelector}{${declarations.join(";")}}`);
      if(resetPatternText)rules.push(`${rootSelector} ${rawSelector}{color:${tint(String(read(target,"color")),brightness,opacity)} !important;-webkit-text-fill-color:currentColor !important;-webkit-text-stroke:0 !important}`);
      if(patterned&&paint&&binding.patternRole){
        const tile=patternTile(paint,binding.text?1:brightness,opacity),ink=paint.colors.reduce((sum,c)=>sum+parseInt(c.slice(1,3),16)+parseInt(c.slice(3,5),16)+parseInt(c.slice(5,7),16),0)/6>120?'#071019':'#effcff';
        // Root containers do not own isolated text masks; keep their surfaces independent.
        const safe=binding.patternRole==='text'?`${rawSelector}:not(.workbench,.floating-window,.spatial-menu,.ui-background-menu,.ui-shortcut-notice,.ui-frame-search-popup,input[type=color],input[type=range],input[type=checkbox],input[type=radio])`:rawSelector;
        rules.push(`${rootSelector} ${safe}{${patternCSS(binding.patternRole,tile,paint.settings.outline,tint(ink,1,opacity))}}`);
      }

    }
    if(patternActive)for(const target of targets){
      if(target.instance?.part?.text===undefined||!state.values[target.id])continue;
      const root=target.instance.owner==='app'?':root[data-omnium-theme]':':root[data-omnium-theme] body';
      rules.push(`${root} ${partSelector(target.instance)}{--omnium-pattern-text:none;-webkit-text-fill-color:currentColor !important;-webkit-text-stroke:0 !important;background-image:var(--omnium-pattern-surface,none) !important;background-clip:padding-box !important}`);
    }
    return rules.join("\n");
  }, [context?.legacyBase, context?.state.values, context?.state.disconnected, context?.targets, context?.safe,context?.pattern,context?.state.locks]);
  return <><style data-appearance-registry>{css}</style><ScopedTextAppearance /></>;
}
export function useIconTint(owner: string, fallbackOwner?: string) {
  return iconTintFor(useAppearance(), owner, fallbackOwner);
}
const iconOwners=new WeakMap<NonNullable<ReturnType<typeof useAppearance>>['targets'],Map<string,NonNullable<ReturnType<typeof useAppearance>>['targets'][number]>>();
/** Shared by React artwork and the native-button adapter. */
export function iconTintFor(ctx: ReturnType<typeof useAppearance>, owner: string, fallbackOwner?: string) {
  if (!ctx || ctx.safe) return {};
  let index=iconOwners.get(ctx.targets);
  if(!index){
    index=new Map();
    for(const target of ctx.targets){if(target.id==='symbols.ui')index.set('',target);if(target.instance?.base==='symbols.ui'&&!target.instance.part&&!index.has(target.instance.owner))index.set(target.instance.owner,target);}
    iconOwners.set(ctx.targets,index);
  }
  const instance=index.get(owner),fallback=fallbackOwner?index.get(fallbackOwner):undefined;
  const target=instance??fallback??index.get('');
  if (!target) return {};
  const read = ctx.read;
  const get = (p: string) => read(target, p);
  const custom = ctx.state.values[target.id] ?? {},
    brightness = Number(get("brightness")),
    glow = Number(get("glow"));
  const color =
    custom.color !== undefined ||
    (!!instance && ctx.state.values[instance.instance!.base]?.color !== undefined)
      ? brightHex(get("color") as string, brightness)
      : undefined;
  const style = {
    opacity: Number(get("opacity")),
    filter:
      `${color ? "" : `brightness(${brightness}) `}saturate(${Number(get("saturation"))}) ${glow > 0 ? `drop-shadow(0 0 ${glow * 8}px ${get("glowColor")})` : ""}`.trim() ||
      undefined,
  };
  return { color, glyphColor: String(get("color")), style };
}
