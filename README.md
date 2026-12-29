# FJG Capture & Relate

An Obsidian plugin for turning selected Markdown bullets into a local, filterable collection. Your original notes, native links, and optional fields stay in ordinary Markdown. The plugin does not use a server or maintain a second copy of note contents.

## Install with BRAT

1. Install and enable **Obsidian42 - BRAT** in Obsidian.
2. In BRAT, choose **Add beta plugin** and paste `https://github.com/jajuangarrett-ctrl/fjg-capture-relate`.
3. Select the latest release and enable **FJG Capture & Relate** under Community plugins if it isn't enabled.
4. In plugin settings, apply the exact vault-relative folders or Markdown note paths you want indexed. Folders are not recursive. The default is an exact demo folder; if it isn't present, the plugin won't index the rest of your vault.

## Capture, filter and edit

Run **Capture or classify current bullet** in an editable Markdown note; add a kind, an optional link, and optional note fields. You can also type the Markdown:

```markdown
- Keep the workshop check-in near the entrance. #kind/decision [[Workshop Plan]] [status:: proposed] ^check-in
```

In Reading view, click the kind chip, or run **Open scoped capture view** to browse or search tags and see their match counts. Open a tag to see captures grouped by source note. Notes with a matching Tags property and documents linked from matching bullets appear in separate sections. Native PDF page links are kept. Scope remains explicit and unchanged; only the currently scoped notes are read.

Tap a capture to open its original bullet (or its note if no unique block ID exists). The results stay open; a wide panel can open a source pane alongside them. Use **⋯** for field edits, context, and reuse. **All captures → Show filters** restores the kind, text, folder, relationship, field and table controls. **Show captures linking to this note** still finds bullets that explicitly link to the active note.

- **Edit field** is available on an unambiguously anchored bullet with a field (deeply indented bullets open at source instead). Pick one field and save. The plugin changes only that value on the original bullet. It refuses an edit on a stale value, a missing or ambiguous anchor or field, or conflicting open editor panes. To change prose, edit the original. These note fields are not Objective Manager statuses or deadlines.
- **Copy native embed** lets you display a reference to a block in another note without copying the text.

Disable the plugin to remove its UI. The Markdown remains. This is an early release; tested in desktop Obsidian with a disposable vault. An iPhone Duo hardware test and sync conflict test have not been run. Reading-view tag buttons do not replace Obsidian's Live Preview tag behavior.

## Journal and context

- Run **Capture current bullet as journal** in any scoped note, including a Daily Note. Alternatively, type `#kind/journal` on a bullet yourself. The **Journal** tab shows those bullets without moving or copying them. Dates come from `[date:: YYYY-MM-DD]`, ISO-dated note names, or FJG's existing `Calendar/MM-DD-YY.md` convention. Other entries show as undated.
- Journal entries made with the capture command have a native `[pinned:: true/false]` field. **Pin** and **Unpin** change that value on the original anchored bullet; no background edits. For an existing manually tagged entry, run the journal capture command on its bullet to add the pin field and a block ID.
- **Context** shows links from the selected capture, exact incoming mentions for an anchored bullet, and older Journal entries from the same calendar day when a date is known. The **Connections** tab ranks notes by the number of scoped captures linking to them. This is a compact list, not a vault-wide graph or CRM. Link resolution uses Obsidian metadata and does not read linked notes outside your scope.
- **Create linked note** makes one explicitly named Markdown note beside the source, with its capture kinds and an exact source backlink. It does not copy prose, edit the source, create a task, overwrite an existing note, or expand the index. If you prefer an existing note, add its native link to the original bullet.
- Use Obsidian's native Daily Notes and FJG Objective Manager for dates, task scheduling, and completion. This plugin does not create or update tasks, duplicate notes as records, ingest handwriting, or run agents.

## Objective Manager

When Objective Manager 0.30.58 or newer and this plugin are enabled, open an objective and expand **Related captures**. Only captured bullets in your existing scope with an Obsidian link that resolves to the exact objective note appear. Nothing is copied into Updates, and no action is created.

## Build and test

```sh
node build.cjs
node --test
```

No package installs are required. `main.js` is deterministic and only imports Obsidian at runtime.

### Capture and find ideas from any note

- Use **Capture or classify current bullet** from the command palette. Pick Decision, Question, Reference or Journal (or type your own kind). You can link a program and a separate note or objective. Outside your index, opt in to include just that note; search does not index the whole vault.
- Use **Search captures from anywhere** or the ribbon button to search indexed bullets. **Browse capture tags** keeps captured bullets, tagged notes and linked documents separate. Under **Show filters**, add a program or relationship filter and **Save view** to recall it.
- **Open Today & Related** shows dated captures due for review through the current local day and captures linking to the note you opened it from. Review dates belong to captures, not tasks. Vault Control Center Home can display the same overview without maintaining its own index.
- On a capture with an exact link to an Objective Manager objective, use **Create action from capture** to open a draft. An action is only added after you choose **Save action**. Its notes link back to the original bullet. This requires Objective Manager 0.30.59 or newer; the two plugins work independently.

### Inline capture and connected object views (0.0.8)

Type a supported shorthand at the end of a line: `#action` (or `#t`), `#decision`, `#question`, `#reference`, `#journal`, `#topic`, or `#meeting`. Expand the inline **Classify as…** control, choose a type, optionally link existing notes, and explicitly save. A plain sentence becomes a tagged Markdown bullet with a unique block anchor. Outside the selected scope, explicitly include only that note. No network calls or second store are used. Type `@name` while writing to choose an existing Markdown note by exact path, or use the inline relationship picker.

Expand an Action capture, link an exact existing Objective Manager objective, then save the canonical action directly beneath the source line. Requires Objective Manager 0.30.80 for the full title/status/When/deadline/estimate/People fields. Existing action edits use the authoritative snapshot and preserve the original capture. Duplicate/stale source guards prevent a second action. The same People assignment appears in Agenda Center; open **Weekly plan** to schedule by When without changing deadlines.

**Open connected object view** (or choose a linked note in Connections) shows Overview, Note, Connections, Actions, Decisions, Questions, References, Journal, Documents, and other relevant typed tabs. All are live views of the same scoped capture rows and Objective Manager records, with paths back to source. A matching existing agenda note appears under Agenda when available. VCC 0.3.93 exposes these views within its existing note reader via **Connections** and returns to **Note** without discarding its reader/editor. Source navigation highlights the unique captured bullet when the renderer can verify it. Ambiguous bullets open the original note rather than guessing.

The inline editor uses Obsidian's CodeMirror editor extension and explicit save; the earlier command-palette modal remains available. No live vault data was migrated or automatically indexed.
