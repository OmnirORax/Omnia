import {RETIRED_TEXT_CHANNELS} from '../../../properties/textChannels.ts';
import { groupVisualRoles } from "./roleHierarchy.ts";
import { RENDER_BUDGET } from "../renderBudget.ts";
import { normalizeFont } from "../fonts.ts";
import { type Controller, type Target, type Values, normalizeController } from "./model.ts";
import { migrateFieldBranches } from "./migrateFields.ts";
type VisualSource='windows'|'buttons'|'fields'|'nodes'|'binders'|'background';
import { GLYPH_PROPERTIES, partSelector } from "./partScope.ts";
import { PROPERTY_REGISTRY, propertyFor, validateProperty, RETIRED_VFX_PROPERTIES } from "../properties/catalog.ts";
import type { ConsumerGroup } from "../properties/registry.ts";
import "../properties/functions.generated.ts";
export { PROPERTY_REGISTRY, PROPERTIES, propertyFor, validateProperty, RETIRED_VFX_PROPERTIES } from "../properties/catalog.ts";
export type { Property } from "../properties/catalog.ts";
export const loadController = (value:unknown)=>migrateFieldBranches(
 normalizeController(value,(key,value)=>RETIRED_VFX_PROPERTIES.includes(key)?undefined:validateProperty(key,value)),LEGACY_FIELD_BRANCHES);
export type Binding = {
  /** Non-CSS adapters expose their actual paint role here. */
  role?: import("./visualRole.ts").VisualRole;
  /** Non-DOM paint exposes its screen hit surface separately from CSS styling.
   * Target addressing edits the existing renderer consumer, not a DOM instance. */
  selection?: { selector: string; role: "background"; renderer: "scene"; address: "target" };
  selector?: string;
  patternRole?:"text"|"background"|"contour";
  css?: string;
  legacy?: string;
  text?: boolean;
  fallback?: string;
  animation?: {
    kind: "text" | "icons" | "surface";
    source?: VisualSource;
    glyphsOnly?: boolean;
    selector?: string;
    priority?: number;
  };
};
/** UI surfaces inherit illumination from the native shared text appearance. */
export const UI_DECORATION={color:'var(--omnium-contour-ink,var(--visual-text-border-color))',shadow:'var(--omnium-spatial-hide-shadow,var(--omnium-contour-halo,var(--visual-text-border-shadow)))'} as const;
export const sharedUIDecoration=(binding:Binding|undefined)=>!!binding?.selector&&(binding.css==='border-color'||binding.css==='background-color');
export type RegisteredTarget = Target & { self?: boolean; binding?: Binding; defaults?: Values; hidden?: boolean; aggregate?: boolean };
export const SELECTOR_FEEDBACK = {
  included: { label: "Included", color: "#28ff62" },
  excluded: { label: "Removal preview", color: "#ff6c73" },
  boundary: { label: "Boundary", color: "#60ddec" },
} as const;
/** Inline artwork has its own ink; it never inherits a text target's color. */
export const UI_INLINE_ICON_SELECTOR = 'button svg:not([data-range-glyph]):not([data-omnic-structure]),[role="button"] svg:not([data-range-glyph]):not([data-omnic-structure]),button[data-ui-visual-kind="icon"]:not(.function-icon):not([data-ui-native-icon]):not(:has(svg,img,.appearance-icon-mask))';
const surface = ["color", "brightness", "opacity", "translucency", "glow", "glowColor"],
  text = [...surface, "glowSpread", "font"];
const entries: RegisteredTarget[] = [];
const branch = (id: string, parent: string | undefined, label: string, self = false) =>
  entries.push({ id, parent, label, ...(self ? { self } : {}) });
const part = (
  id: string,
  parent: string,
  label: string,
  binding: Binding,
  properties = surface,
) => {
  if (binding.selector) {
    const kind = binding.text ? "text" : "surface";
    const source: VisualSource | undefined = binding.text
      ? (id === "text.ui.buttons" || id === "text.ui.sliderValues")
        ? "buttons"
        : id === "text.ui.contents" || id === "text.ui.labels" || id === "text.ui.placeholders"
          ? "fields"
          : "windows"
      : binding.css === "border-color"
        ? id.startsWith("ui.fields.")
          ? "fields"
          : id.startsWith("ui.buttons.")
            ? "buttons"
            : id.startsWith("ui.windows.") || id.startsWith("ui.headers.")
              ? "windows"
              : undefined
        : undefined;
    const priority =
      (
        {
          titles: 50,
          shortcuts: 60,
          headings: 40,
          buttons: 30,
          labels: 20,
          placeholders: 35,
          contents: 30,
        } as Record<string, number>
      )[id.split(".").at(-1)!] ?? 0;
    binding = { ...binding, animation: binding.animation ?? { kind, source, glyphsOnly: !!binding.text, priority } };
  }
  if (binding.selector && binding.css === "border-color")
    properties = [...properties, "contourWidth", "contourStyle"];
  if (binding.selector && binding.css === "background-color")
    properties = [
      ...properties,
      "rounding",
      "gradient",
      "gradientColor",
      "gradientAngle",
      "shadowStrength",
      "shadowSpread",
      "shadowX",
      "shadowY",
    ];
  if (binding.selector && binding.text)
    properties = [...properties, "glowSpread", "textSize", "textWeight", "textSpacing"];
  if (id === "symbols.ui") properties = [...properties, "saturation"];
  if (id === "omnium.binders.path") properties = [...properties, "contourWidth"];
  if(binding.selector&&!binding.selector.includes('::')&&(binding.text||binding.css==='background-color'||binding.css==='border-color')){
    binding={...binding,patternRole:binding.text?'text':binding.css==='background-color'?'background':'contour'};properties=[...properties,'patternUse'];
  }
  entries.push({
    id,
    parent,
    label,
    ...(entries.find(target=>target.id===parent)?.aliases?{aliases:entries.find(target=>target.id===parent)!.aliases}:{}),
    properties: [...new Set(properties.includes("opacity")?[...properties,"translucency"]:properties)],
    binding,

  });
};
branch("all", undefined, "Everything");
branch("ui", "all", "Windows / frames / controls");
branch("ui.windows", "ui", "Window and frame surfaces");
part(
  "ui.windows.background",
  "ui.windows",
  "Background",
  {
    selector: "body > header,#tools,#status,.context-actions,.panel,.floating-window:not(.is-collapsed) > .floating-window-content,.ui-panel-body,.ui-contour,.toolbar,.sidebar,.ui-inline-group > .property-node-contents,.ui-structured-frame:not(.collapsed) > .ui-frame-root",
    css: "background-color",
    legacy: "windowBackground",
  },
  [...surface, "blur"],
);
part("ui.windows.contour", "ui.windows", "Outer contour", {
  selector: ".floating-window:not(.is-collapsed) > .floating-window-content,.ui-panel-body,.ui-contour,.toolbar,.sidebar,.ui-inline-group > .property-node-contents,.ui-structured-frame:not(.collapsed) > .ui-frame-root",
  css: "border-color",
  legacy: "accent",
});
part("ui.windows.dividers", "ui.windows", "Dividers / separators", {
  selector: ".floating-window-content section,.settings-category,.outline-row,.ui-dock-divider",
  css: "border-color",
  legacy: "accent",
});
branch("ui.headers", "ui", "Frame handles / headers");
part("ui.headers.background", "ui.headers", "Background", {
  selector: ".panel > header,.ui-frame-handle,.entity-menu-header,[data-ui-inline-handle],.ui-dock-tab-strip",
  css: "background-color",
  legacy: "headerBackground",
});
part("ui.headers.contour", "ui.headers", "Contour", {
  selector: ".ui-frame-handle,.entity-menu-header,[data-ui-inline-handle],.ui-dock-tab-strip",
  css: "border-color",
  legacy: "accent",
});
branch("ui.contents", "ui", "Contents");
branch("ui.fields", "ui.contents", "Fields");
for (const [id, label, selector] of [
  ["single", "Single-line fields", 'input[type="text"],input:not([type])'],
  ["multi", "Multiline fields", "textarea"],
  ["search", "Search fields", 'input[type="search"]'],
  ["number", "Numeric fields", 'input[type="number"]'],
  ["select", "Dropdowns / selectors", "select"],
] as const) {
  branch(`ui.fields.${id}`, "ui.fields", label);
  entries.at(-1)!.hidden = true;
  part(`ui.fields.${id}.background`, "ui.fields.background", "Background", {
    selector,
    css: "background-color",
    legacy: "fieldBackground",
  });
  entries.at(-1)!.hidden = true;
  part(`ui.fields.${id}.contour`, "ui.fields.contour", "Contour", {
    selector,
    css: "border-color",
    legacy: "accent",
  });
  entries.at(-1)!.hidden = true;
}
// Shared controls operate on the original bindings, retaining saved type-specific
// paint and local refinements without duplicating the visible hierarchy or renderer.
for (const kind of ["background", "contour"] as const) {
  const template = entries.find(target => target.id === `ui.fields.single.${kind}`)!;
  entries.push({ ...template, id: `ui.fields.${kind}`, parent: "ui.fields", hidden: false,
    aggregate: true, binding: { ...template.binding,
      selector: entries.filter(target => target.parent === `ui.fields.${kind}`)
        .map(target => target.binding?.selector).filter(Boolean).join(","),
    } });
}
branch("ui.toggles", "ui.fields", "Checkboxes / radio buttons / switches");
part("ui.toggles.indicator", "ui.toggles", "Selection indicator", {
  selector: 'input[type="checkbox"],input[type="radio"]',
  css: "accent-color",
  legacy: "accent",
});
branch("ui.dials", "all", "Dials");
entries.at(-1)!.roleLayout="within";
entries.at(-1)!.aliases=["radial menus","radial controls","dials"];
branch("ui.dials.radial", "ui.dials", "Radial menus");
part("ui.dials.radial.rims", "ui.dials.radial", "Ring outlines", {
 selector:".radial-menu-rims",css:"stroke",role:"contour",legacy:"accent",
});
part("ui.dials.radial.contours", "ui.dials.radial", "Control outlines", {
 selector:".radial-menu-slot button,.radial-menu-centre button,.radial-menu-inset button,.radial-menu-quick-control button,.radial-menu-origin",css:"border-color",legacy:"accent",
});
part("ui.dials.radial.surfaces", "ui.dials.radial", "Control fills", {
 selector:".radial-menu-slot button,.radial-menu-centre button,.radial-menu-inset button,.radial-menu-quick-control button",css:"background-color",legacy:"controlBackground",
});
part("ui.dials.radial.icons", "ui.dials.radial", "Control symbols", {
 selector:".radial-menu-slot button,.radial-menu-centre button,.radial-menu-inset button,.radial-menu-quick-control button",css:"color",role:"icon",legacy:"accent",
});
branch("ui.fields.mathematicalDial", "ui.dials", "⠒❉");
entries.at(-1)!.legacyAncestors=["ui","ui.contents","ui.fields"];
entries.at(-1)!.aliases=["mathematical dial","count dial"];
part("ui.fields.mathematicalDial.contours", "ui.fields.mathematicalDial", "Rims / slot outlines", {
  selector: ".mathematical-dial-ring,.mathematical-dial-order-rim,.mathematical-dial-slot,.mathematical-dial-mark",
  css: "border-color", legacy: "accent",
});
part("ui.fields.mathematicalDial.hover", "ui.fields.mathematicalDial", "Hover rims", {
  selector: '.mathematical-dial-slot:is(:hover,:focus-visible,[data-preview="true"])', css: "--mathematical-hover-ink", role: "contour", legacy: "accent",
});
part("ui.fields.mathematicalDial.marks", "ui.fields.mathematicalDial", "Selected marks", {
  selector: '.mathematical-dial-slot[data-selected="true"]:not([data-preview="true"]) .mathematical-dial-mark',
  css: "background-color", role: "indicator", legacy: "accent",
});
part("ui.fields.mathematicalDial.base", "ui.fields.mathematicalDial", "Base units", {
  selector: ".mathematical-dial-base i", css: "background-color", role: "indicator", legacy: "accent",
});
part("ui.fields.mathematicalDial.direction", "ui.fields.mathematicalDial", "Start / direction", {
  selector: ".mathematical-dial-start-arrow", css: "color", role: "indicator", legacy: "accent",
});
branch("ui.sliders", "ui.fields", "Sliders");
part("ui.sliders.fill", "ui.sliders", "Filled track / thumb", {
  selector: 'input[type="range"]:not(.range-spectrum-input),progress,meter',
  css: "accent-color",
  legacy: "accent",
});
part("ui.sliders.spectrum", "ui.sliders", "Spectrum / arrows", {
  selector: '.range-spectrum',
  css: "color",
  legacy: "accent",
});
part("ui.swatches", "ui.fields", "Color swatch contours", {
  selector: 'input[type="color"]',
  css: "border-color",
  legacy: "accent",
});
branch("ui.buttons", "ui.contents", "Buttons / action controls");
part("ui.buttons.background", "ui.buttons", "Background", {
  selector: "button:not(.appearance-target):not(.appearance-lock):not([data-ui-paint-owner]):not(.radial-menu button)",
  css: "background-color",
  legacy: "controlBackground",
});
part("ui.buttons.contour", "ui.buttons", "Contour", {
  selector: "button:not([data-ui-paint-owner]):not(.radial-menu button)",
  css: "border-color",
  legacy: "accent",
});
branch("ui.lists", "ui.contents", "Lists / trees / search results");
part("ui.lists.background", "ui.lists", "Area background", {
  selector: ".entity-results,.icon-results,.ui-frame-search-results,.categorized-library",
  css: "background-color",
  legacy: "fieldBackground",
});
part("ui.lists.selection", "ui.lists", "Selected item", {
  selector: '.outline-name.active,[role="option"][aria-selected="true"]',
  css: "background-color",
  legacy: "accent",
});
// Scrollbars inherit native text ink and the underlying window surface.
branch("ui.popups", "ui", "Menus / tooltips / notices");
part("ui.popups.background", "ui.popups", "Background", {
  selector:
    ".ui-frame-search-popup:not(.contextual-master-controller-radial),.spatial-menu,.ui-background-menu,.ui-shortcut-notice,.node-options",
  css: "background-color",
  legacy: "windowBackground",
});
part("ui.popups.contour", "ui.popups", "Contour", {
  selector: ".ui-frame-search-popup,.spatial-menu,.ui-background-menu,.node-options",
  css: "border-color",
  legacy: "accent",
});
branch("ui.guides", "ui", "UI arrangement indicators");
part("ui.guides.fill", "ui.guides", "Selection / docking fill", {
  selector: ".ui-selection-rectangle,.ui-drop-indicator,.menu-empty-slot",
  css: "background-color",
  legacy: "accent",
});
part("ui.guides.contour", "ui.guides", "Selection / snapping contours", {
  selector: ".ui-selection-rectangle,.ui-drop-indicator,.menu-empty-slot,.ui-search-found",
  css: "border-color",
  legacy: "accent",
});
branch("ui.guides.selector", "ui.guides", "Selector feedback", true);
for (const [tone, defaults] of Object.entries(SELECTOR_FEEDBACK))
  entries.push({
    id: `ui.guides.selector.${tone}`, parent: "ui.guides.selector", label: defaults.label,
    properties: [...surface], defaults: { color: defaults.color, brightness: 1, opacity: 1, glow: 1 },
    // The feedback adapter paints SVG edges, glyph ranges and icons together.
    binding: { selector: `.visual-selection-trace.is-${tone}` },
  });
branch("text", "all", "Text");
branch("text.ui", "text", "UI text");
for (const [id, label, selector] of [
  [
    "titles",
    "Window / frame titles",
    ".panel > header > span,.ui-frame-handle button,.entity-menu-header strong,.brand strong,[data-ui-inline-handle]",
  ],
  ["headings", "Section / category headings", "h1,h2,h3,legend"],
  ["buttons", "Button labels", 'button:not([data-ui-visual-kind="icon"]):not(.function-icon):not([data-ui-native-icon])'],
  ["sliderValues", "▭ T", ".value-range-box > input"],
  ["labels", "Field labels", "label"],
  ["placeholders", "Placeholder text", "input::placeholder,textarea::placeholder"],
  ["contents", "Field contents", "input,textarea,select"],
  [
    "body",
    "Explanations / status / list text",
    ".workbench,.floating-window,.spatial-menu,.ui-background-menu,.ui-shortcut-notice,.ui-frame-search-popup,.brand span,p,small,dt,dd,li,.save-status,.relationship-list,.ui-frame-search-results",
  ],
  ["shortcuts", "Shortcut labels", ".shortcut-hint,.binding-row"],
] as const)
  part(
    `text.ui.${id}`,
    "text.ui",
    label,
    { selector, css: "color", legacy: "textColor", text: true },
    text,
  );
// Slider readouts expose the complete AC ink controls, including saturation.
const sliderReadoutTarget=entries.find(target=>target.id==="text.ui.sliderValues");
if(sliderReadoutTarget?.properties&&!sliderReadoutTarget.properties.includes("saturation"))sliderReadoutTarget.properties.push("saturation");
part(
  "text.nodes",
  "omnium.nodes",
  "Node text · defaults",
  { legacy: "nodeText", animation: { kind: "text", source: "nodes" } },
  text,
);
part(
  "text.binders",
  "omnium.binders",
  "Binder text · defaults",
  { legacy: "binderText", animation: { kind: "text", source: "binders", glyphsOnly: true } },
  text,
);
part("symbols.ui", "ui", "UI icons", {
  selector: UI_INLINE_ICON_SELECTOR,
  css: "color",
  legacy: "accent",
  animation: {
    kind: "icons",
    source: "buttons",
    glyphsOnly: true,
    selector: `button img,.ui-frame-handle img,.appearance-icon-mask,${UI_INLINE_ICON_SELECTOR}`,
  },
});
part("symbols.nodes", "omnium.nodes", "Node visuals · defaults", {
  legacy: "nodes.color",
  animation: { kind: "icons", source: "nodes" },
});
part("symbols.binders", "omnium.binders", "Binder operators · defaults", {
  legacy: "binders.color",
  animation: { kind: "icons", source: "binders", glyphsOnly: true },
});
branch("omnium", "all", "Omnium · defaults");
branch("omnium.nodes", "omnium", "Nodes");
part("omnium.nodes.body", "omnium.nodes", "Sphere / geometric body", {
  legacy: "nodes.color",
  animation: { kind: "surface", source: "nodes" },
}, [...surface,"translucencyRadius"]);
part("omnium.nodes.background", "omnium.nodes", "Label background", {
  role: "background",
  legacy: "background",
  animation: { kind: "surface" },
});
part("omnium.nodes.contour", "omnium.nodes", "Label contour", {
  role: "contour",
  legacy: "nodes.color",
  animation: { kind: "surface" },
});
branch("omnium.binders", "omnium", "Binders");
part("omnium.binders.path", "omnium.binders", "Connection path", {
  role: "contour",
  legacy: "binders.color",
  animation: { kind: "surface", source: "binders" },
});
part("omnium.binders.background", "omnium.binders", "Label background", {
  role: "background",
  legacy: "background",
  animation: { kind: "surface" },
});
part("omnium.selection", "omnium", "Selection / focus rings", {
  legacy: "nodes.color",
  animation: { kind: "surface" },
});
part(
  "workspace.background",
  "all",
  "Workspace background",
  { legacy: "background", animation: { kind: "surface", source: "background" },
    selection: { selector: ".spatial-workspace > canvas", role: "background", renderer: "scene", address: "target" } },
  ["color", "brightness"],
);
// Existing renderer declarations also join the same pool. This preserves their
// IDs/default resolution while making shared capabilities discoverable centrally.
for (const target of entries.filter(target => target.properties?.length)) {
  if (PROPERTY_REGISTRY.consumer(target.id)) throw new Error(`Consumer registered twice: ${target.id}`);
  const group: ConsumerGroup[] = [];
  let parent = entries.find(entry => entry.id === target.parent);
  while (parent && parent.id !== "all") { group.unshift({ id: parent.id, label: parent.label, ...(parent.self ? { self: true } : {}) }); parent = entries.find(entry => entry.id === parent!.parent); }
  const consumer = PROPERTY_REGISTRY.couple({ id: target.id, label: target.label, owner: "appearance", group,
    locator: target.binding?.selector,
    properties: target.properties!.map(property=>({property})),
  });
  target.couplings = consumer.channels;
  target.properties = consumer.properties;
}
// A coupled appearance consumer gets its hierarchy path and capabilities here.
// No feature-specific target row or copied property editor is required.
for (const consumer of PROPERTY_REGISTRY.consumers.filter(item => item.owner === "appearance")) {
  if (entries.some(entry => entry.id === consumer.id)) continue;
  let parent = "all";
  for (const group of consumer.group) {
    const existing = entries.find(entry => entry.id === group.id);
    if (existing && existing.parent !== parent) throw new Error(`Conflicting consumer group: ${group.id}`);
    if (!existing) branch(group.id, parent, group.label, group.self);
    parent = group.id;
  }
  entries.push({ id: consumer.id, label: consumer.label, parent,
    properties: consumer.properties, couplings: consumer.channels, defaults: consumer.defaults,
    binding: consumer.locator ? { selector: consumer.locator, ...consumer.visual } : undefined });
}
for(const target of entries)if(target.properties){
 if(target.binding?.text||target.id.startsWith('text.'))target.properties=target.properties.filter(key=>!RETIRED_TEXT_CHANNELS.some(channel=>channel===key));
 if(sharedUIDecoration(target.binding))target.properties=target.properties.filter(key=>!['glow','glowColor','glowSpread',...(target.binding?.css==='border-color'?['color','brightness',...RETIRED_TEXT_CHANNELS]:[])].includes(key));
}
for (const target of entries) if (target.properties) target.numberRanges = Object.fromEntries(target.properties.flatMap(id => {
  const spec = propertyFor(id);
  if (spec?.kind !== "number") return [];
  const max = id==='brightness'&&target.properties?.includes('font')?1:target.binding?.css ? (id === "glow" ? Math.min(spec.max!, RENDER_BUDGET.uiGlow) : id === "blur" ? Math.min(spec.max!, RENDER_BUDGET.uiBlur) : spec.max!) : spec.max!;
  return [[id, max === spec.max ? spec : { ...spec, max }]];
}));
// Renderer-declared geometry participates in MS without a second selector/store.
entries.push({id:'geometry.rendered',parent:'all',label:'Rendered geometry',properties:[],binding:{selector:'[data-selection-geometry]',role:'icon'}});
entries.push({id:'geometry.environment',parent:'all',label:'Rendered environment boundary',properties:[],binding:{selector:'[data-selection-environment]',role:'icon'}});
export const TARGETS: readonly RegisteredTarget[] = groupVisualRoles(entries);
/** UI borders inherit the shared global text paint through their existing capabilities. */
export const BUTTON_CONTOUR_SELECTOR='button,[role="button"],input[type=button],input[type=range],input[type=checkbox],input[type=radio]';
export const UI_BORDER_SELECTOR=[...new Set([BUTTON_CONTOUR_SELECTOR,'.panel','#tools','.context-actions','body>header','#status','.panel>header','input','textarea','select','button',...TARGETS.flatMap(target=>target.binding?.css==='border-color'&&target.binding.selector?[target.binding.selector]:[])])].join(',');
export const UI_SURFACE_SELECTOR=[...new Set(TARGETS.flatMap(target=>target.binding?.css==='background-color'&&target.binding.selector?[target.binding.selector]:[]))].join(',');
const baseTargets = new Map(TARGETS.map(target => [target.id, target]));
export function spatialPaintChannel(target: RegisteredTarget) {
  if((target.instance?.base??target.id)==='symbols.ui')return 'icon';
  if(target.binding?.css==='border-color')return 'border';
  if(target.binding?.css==='background-color')return (target.instance?.base??target.id)==='ui.buttons.background'?'button':'background';
}

const LEGACY_FIELD_BRANCHES = Object.fromEntries(
  ["single", "multi", "search", "number", "select"].map(kind => [
    `ui.fields.${kind}`, [`ui.fields.${kind}.background`, `ui.fields.${kind}.contour`],
  ]),
);
export function controllerTargets(state: Controller): RegisteredTarget[] {
  const targets = [...TARGETS];
  const parents = new Set<string>();
  for (const [id, instance] of Object.entries(state.instances)) {
    const base = baseTargets.get(instance.base);
    if (!base) continue;
    const parent = `${base.id}.custom`;
    if (!parents.has(parent)) {
      parents.add(parent);
      targets.push({ id: parent, parent: base.id, label: "Individually customized", hidden: base.hidden });
    }
    targets.push({
      id,
      parent,
      label: instance.label,
      properties: instance.part?.text !== undefined
        ? base.properties?.filter(property => GLYPH_PROPERTIES.includes(property)) : base.properties,
      couplings: base.couplings,
      numberRanges: base.numberRanges,
      instance,
      binding: instance.part && base.binding ? { ...base.binding,
        selector: partSelector(instance) + (base.id === "text.ui.placeholders" ? "::placeholder" : ""),
        ...(base.binding.animation ? { animation: { ...base.binding.animation, selector: partSelector(instance) } } : {}),
      } : base.binding,
    });
  }
  return targets;
}
export const instanceId = (base: string, owner: string) => `${base}@@${encodeURIComponent(owner)}`;
export const appearanceFonts = (appearance: { font: unknown; controller?: Controller }) => [
  ...new Set([
    normalizeFont(appearance.font),
    ...Object.values(appearance.controller?.values ?? {}).flatMap((v) =>
      typeof v.font === "string" ? [normalizeFont(v.font)] : [],
    ),
  ]),
];
