# ChatGPT output in Omnium documents

The browser extension correlates ChatGPT turns and serializes the selected reply's public DOM into Markdown. It drops most embedded controls and carries Builder activity in separate events. The local ChatGPT route streams text with separate citations, tool status and other available metadata. Both routes use the document editor to commit response text. Markdown is already supported and is outside this roadmap.

| Order | Output family | Shared implementation |
| --- | --- | --- |
| 1 | Code blocks | Reuse fenced code and document editing. Add language and copy controls first. Verify syntax highlighting, long content, keyboard operation and any provider-supported code actions as subsequent work. |
| 2 | Links and references | Render destinations, source annotations, citation groups and previews with one navigation and reference system. Preserve placement, accessible labels and destination identity. |
| 3 | Math and scientific notation | Preserve inline and display source with one typesetting and accessible text representation. |
| 4 | Media | Reuse an asset model for generated and retrieved images, audio and video. Preserve ordering, captions and available viewing, playback and download controls. |
| 5 | Files and artifacts | Represent generated downloads and authored artifacts with stable identity, metadata, access and preview or open actions. |
| 6 | Interactive visuals | Carry structured GPT visuals, charts, diagrams, maps and data explorers through a renderer that preserves their available selection, inspection and other interactions. |
| 7 | Actions and widgets | Model buttons, cards, menus, forms, disclosures and connector widgets as typed controls with explicit capabilities. Route actions through the appropriate authorized integration. |
| 8 | Conversation activity and controls | Reuse the existing Builder activity integration for turn-level progress, tool activity and their disclosures. Add available response actions, alternate responses and conversation state. |

For families that need more than text, use ordered, versioned response parts plus typed updates. Normalize data from each available provider, retain identifiers and capabilities through streaming and document reopens, and keep an explicit fallback for unsupported parts. Verify each family with captured, accessible fixtures from the applicable ChatGPT surfaces. Compare content order, appearance, keyboard behavior, actions and persistence in an Omnium document. Availability depends on what the source route exposes and authorizes.

## 7. Actions and widgets — implementation sequence

| Step | Scope | Acceptance |
| --- | --- | --- |
| 7.1 | Versioned response widget registry and capture | Detect native and explicitly accessible checkbox/radio/switch, slider and dropdown controls in reply bodies; preserve order, label, typed state and document snapshots. Saved snapshots are inert and do not claim a live connection. |
| 7.2 | Live binding and synchronization | Scope a widget to its paired turn and tab; re-identify safely on remount, observe state changes and route explicit user actions with acknowledgement. Reject stale, ambiguous or unavailable targets. |
| 7.3 | Omnium native control adapters | Wire dropdown, slider and choice widgets to the existing Omnium UI systems; use source constraints and preserve keyboard, focus, appearance and slider arithmetic behavior. |
| 7.4 | Buttons and disclosures | Support response buttons, segmented controls, tabs and expandable panels; distinguish embedded actions from turn-level activity and avoid double execution. |
| 7.5 | Forms and richer selection | Add text/date input, radios as groups, multi-select, validation and explicit submission. Do not copy unrelated composer input or sensitive field values. |
| 7.6 | Cards and complex actions | Add supported entity, connector and navigation adapters; retain authorization and confirmation requirements. Unknown controls remain noninteractive. |
| 7.7 | Robustness and parity | Verify live capture, remounts, streaming, reopens, stale bindings, error feedback and provider availability. Add adapters from observed fixtures rather than per-response rules. |

7.1 reuses the ordered Markdown transport with a versioned, validated `omnium-widget:` marker. It is an intermediate representation, not a provider-action URL: generic navigation must never activate it. The bridge identifies controls from visible native/ARIA DOM, does not open menus or click controls during capture, does not invent hidden options, and excludes turn chrome, Markdown tasks and other output families. IDs are stable for the same DOM node within a page session; durable live binding is intentionally deferred. Custom dropdown options may be unknown until opened. The local API route remains unchanged until it exposes comparable metadata.
