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
