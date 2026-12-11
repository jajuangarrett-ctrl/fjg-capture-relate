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

In Reading view, click the kind chip, or run **Open scoped capture view** in any mode. Filter by kind, text, folder, relationship, or field. **Show captures linking to this note** finds matching bullets that explicitly link to the active note.

- **Edit field** is available on an unambiguously anchored bullet with a field (deeply indented bullets open at source instead). Pick one field and save. The plugin changes only that value on the original bullet. It refuses an edit on a stale value, a missing or ambiguous anchor or field, or conflicting open editor panes. To change prose, edit the original. These note fields are not Objective Manager statuses or deadlines.
- **Open original** jumps to the uniquely anchored bullet while leaving the results open. A result without a verified anchor has **Open source note** instead.
- **Copy native embed** lets you display a reference to a block in another note without copying the text.

Disable the plugin to remove its UI. The Markdown remains. This is an early release; tested in desktop Obsidian with a disposable vault. An iPhone Duo hardware test and sync conflict test have not been run. Reading-view tag buttons do not replace Obsidian's Live Preview tag behavior.

## Build and test

```sh
node build.cjs
node --test
```

No package installs are required. `main.js` is deterministic and only imports Obsidian at runtime.
