const {Plugin, ItemView, Modal, Setting, PluginSettingTab, MarkdownView, Notice} = require('obsidian');
const VIEW = 'fjg-capture-relate-view';
const defaults = () => ({folders: [core.DEFAULT_FOLDER], notes: [], hideToolbar: false});
function listLines(cache, file) {
  const metadata = cache.getFileCache?.(file);
  return metadata ? new Set((metadata.listItems || []).map(item=>item.position.start.line)) : null;
}
const freshFilters = () => ({tag: '', text: '', folder: '', relation: '', field: '', fieldValue: ''});
function element(parent, tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; parent.appendChild(e); return e; }
function button(parent, text, action) { const b = element(parent, 'button', text); b.type = 'button'; b.addEventListener('click', action); return b; }
class CaptureModal extends Modal {
  constructor(plugin, view, editor = view.editor) {
    super(plugin.app); this.plugin = plugin; this.view = view; this.editor = editor; this.file = view.file;
    this.path = view.file.path; this.snapshot = this.editor.getValue(); this.cursor = this.editor.getCursor(); this.done = false;
  }
  stable() { const v = this.app.workspace.getActiveViewOfType(MarkdownView); const c = this.editor.getCursor(); return v === this.view && v.file === this.file && v.file.path === this.path && v.editor === this.editor && this.editor.getValue() === this.snapshot && c.line === this.cursor.line && c.ch === this.cursor.ch; }
  onOpen() {
    element(this.contentEl, 'h2', 'Capture & relate');
    element(this.contentEl, 'p', `Source: ${this.path}, line ${this.cursor.line + 1}. Submit explicitly; source edits or cursor changes cancel capture.`);
    const allowedLines = listLines(this.app.metadataCache, this.file);
    let mode = (allowedLines ? allowedLines.has(this.cursor.line) : /^ {0,3}[-+*]\s+/.test(this.snapshot.split('\n')[this.cursor.line])) ? 'current' : 'new';
    let content = '', tag = '', relation = '', status = '', review = '', optIn = false;
    new Setting(this.contentEl).setName('Capture').addDropdown(d => d.addOption('current', 'Classify current bullet').addOption('new', 'New bullet below cursor').setValue(mode).onChange(v => mode = v));
    new Setting(this.contentEl).setName('New bullet text').addText(t => t.onChange(v => content = v));
    new Setting(this.contentEl).setName('Kind').setDesc('For example: event or idea').addText(t => t.onChange(v => tag = v));
    new Setting(this.contentEl).setName('Related note or anchor').setDesc('Optional: Example note#^block-id. Stored as a native wikilink.').addText(t => t.onChange(v => relation = v));
    new Setting(this.contentEl).setName('Status (optional)').setDesc('A note field only, not an Objective Manager status.').addText(t => t.onChange(v => status = v));
    new Setting(this.contentEl).setName('Review date (optional)').setDesc('YYYY-MM-DD; tracked here as note context, not a deadline.').addText(t => t.onChange(v => review = v));
    if (!core.inScope(this.path, this.plugin.settings)) new Setting(this.contentEl).setName('Include this exact note in the index').setDesc('Explicit consent is required to capture outside the current scope.').addToggle(t => t.setValue(false).onChange(v => optIn = v));
    button(this.contentEl, 'Save capture', () => {
      if (this.done) return;
      try {
        if (!this.stable()) throw new Error('Source or cursor changed. Close and reopen capture.');
        const outside = !core.inScope(this.path, this.plugin.settings);
        if (outside && !optIn) throw new Error('Choose to include this exact note before saving.');
        review = review.trim();
        if (review && (!/^\d{4}-\d{2}-\d{2}$/.test(review) || !Number.isFinite(Date.parse(review)) || new Date(review).toISOString().slice(0,10) !== review)) throw new Error('Enter a valid review date, YYYY-MM-DD.');
        const edit = core.captureEdit({text: this.snapshot, line: this.cursor.line, mode, content, tag: tag.trim(), relation, fields: {status, review}, allowedLines, newId: `fjg-${globalThis.crypto.randomUUID()}`});
        // No asynchronous gap between the source check and the editor transaction.
        if (edit.changed) {
          const end = {line: this.cursor.line, ch: this.editor.getLine(this.cursor.line).length};
          if (mode === 'new') this.editor.replaceRange('\n'+edit.replacement,end,end);
          else this.editor.replaceRange(edit.replacement,{line:this.cursor.line,ch:0},end);
        }
        if (outside) this.plugin.settings.notes.push(this.path);
        this.done = true;
        if (outside) this.plugin.persist();
        this.plugin.scheduleRefresh(); this.close(); new Notice(edit.changed ? 'Capture saved.' : 'Already classified; no duplicate saved.');
      } catch (error) { new Notice(error.message); }
    });
  }
  onClose() { this.contentEl.replaceChildren(); }
}
class FieldEditModal extends Modal {
  constructor(plugin,row){super(plugin.app);this.plugin=plugin;this.row=row;}
  onOpen(){
    const row=this.row, keys=Object.keys(row.fields); if(!keys.length){this.close();return;}
    let key=keys[0], next=row.fields[key], input, busy=false;
    element(this.contentEl,'h2','Edit source field');
    element(this.contentEl,'p','Changes one field on the original bullet. This is not an Objective Manager status or deadline.');
    element(this.contentEl,'p',row.path,'fjg-cr-status');
    new Setting(this.contentEl).setName('Field').addDropdown(d=>{for(const k of keys)d.addOption(k,k);d.setValue(key).onChange(v=>{key=v;next=row.fields[key];input.setValue(next);error.textContent='';});});
    new Setting(this.contentEl).setName('Value').addText(t=>{input=t;t.setValue(next).onChange(v=>{next=v;});});
    const error=element(this.contentEl,'p','');error.setAttribute('role','alert');
    const save=button(this.contentEl,'Save to original',async()=>{
      if(busy)return;busy=true;save.disabled=true;error.textContent='';
      try{const changed=await this.plugin.updateField(row,key,row.fields[key],next);this.close();new Notice(changed?'Saved to the original bullet.':'No change needed.');}
      catch(e){error.textContent=e.message;}
      finally{busy=false;save.disabled=false;}
    });
    button(this.contentEl,'Open original',()=>{if(!busy){this.close();void this.plugin.navigate(row);}});
  }
  onClose(){this.contentEl.replaceChildren();}
}
class CaptureView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.filters = freshFilters(); this.layout = 'list'; this.toolbarHidden = plugin.settings.hideToolbar; }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Capture & Relate'; }
  getIcon() { return 'list-filter'; }
  async onOpen() { this.render(); }
  render() {
    const root = this.contentEl; root.replaceChildren(); root.classList.add('fjg-cr');
    element(root, 'h2', this.filters.tag ? `Kind: ${this.filters.tag}` : 'Capture & Relate');
    button(root, this.toolbarHidden ? 'Show filters' : 'Hide filters', () => {this.toolbarHidden = !this.toolbarHidden; this.render();});
    if (!this.toolbarHidden) {
      const controls = element(root, 'div', undefined, 'fjg-cr-controls');
      const input = element(controls, 'input'); input.placeholder = 'Filter text'; input.setAttribute('aria-label', 'Filter text'); input.value = this.filters.text;
      input.addEventListener('input', () => {this.filters.text = input.value; this.renderResults();});
      const select = (label, values, value, change) => { const s = element(controls, 'select'); s.setAttribute('aria-label', label); for (const [v, title] of values) {const o = element(s, 'option', title); o.value = v;} s.value = value; s.addEventListener('change', () => change(s.value)); };
      select('Kind', [['', 'All kinds'], ...[...new Set(this.plugin.rows.flatMap(r => r.tags))].sort().map(x => [x, x])], this.filters.tag, v => {this.filters.tag = v; this.render();});
      select('Folder', [['', 'All scoped folders'], ...[...new Set(this.plugin.rows.map(r => (r.path.includes('/') ? r.path.slice(0, r.path.lastIndexOf('/')) : '')))].sort().map(x => [x, x || '(vault root)'])], this.filters.folder, v => {this.filters.folder = v; this.renderResults();});
      const relations = [...new Set(this.plugin.rows.flatMap(r => r.relations.filter(x => x.resolved).flatMap(x => [x.resolved, ...(x.anchor ? [`${x.resolved}#${x.anchor}`] : [])])))].sort();
      select('Relationship', [['', 'All relationships'], ...relations.map(x => [x, x])], this.filters.relation, v => {this.filters.relation = v; this.renderResults();});
      const fieldNames = [...new Set(this.plugin.rows.flatMap(r => Object.keys(r.fields)))].sort();
      select('Field', [['', 'Any field'], ...fieldNames.map(x => [x,x])], this.filters.field, v => {this.filters.field=v; this.filters.fieldValue=''; this.render();});
      if (this.filters.field) {
        const value = element(controls,'input'); value.placeholder='Field contains'; value.setAttribute('aria-label','Field contains'); value.value=this.filters.fieldValue;
        value.addEventListener('input',()=>{this.filters.fieldValue=value.value;this.renderResults();});
      }
      select('Layout', [['list', 'List'], ['table', 'Table']], this.layout, v => {this.layout = v; this.renderResults();});
      button(controls, 'Clear filters', () => {this.filters = freshFilters(); this.render();});
      button(controls, 'Refresh', () => this.plugin.scheduleRefresh());
    }
    this.results = element(root, 'div'); this.renderResults();
  }
  renderResults() {
    const root = this.results; if (!root) return; root.replaceChildren();
    const rows = core.filterRows(this.plugin.rows, this.filters);
    const status = element(root, 'p', `${rows.length} results · ${this.plugin.status}`, 'fjg-cr-status'); status.setAttribute('role', 'status');
    if (!rows.length) element(root, 'p', 'No matching bullets. Capture a bullet with #kind/example in your selected scope.');
    let container = root;
    if (this.layout === 'table') { const table = element(root, 'table'); const head = element(element(table, 'thead'), 'tr'); ['Content', 'Kinds', 'Source / reuse'].forEach(t => {const th = element(head, 'th', t); th.scope = 'col';}); container = element(table, 'tbody'); }
    for (const row of rows.slice(0,400)) {
      const entry = element(container, this.layout === 'table' ? 'tr' : 'div', undefined, 'fjg-cr-row');
      const body = this.layout === 'table' ? element(entry, 'td') : entry; element(body, 'span', row.text.replace(/\s+\^[A-Za-z0-9-]+\s*$/, '').replace(/\s+#kind\/[A-Za-z0-9_-]+/g,'').replace(/\s+\[[A-Za-z][A-Za-z0-9 _-]{0,29}::[^\[\]\r\n]+\]/g,''));
      for (const [key,value] of Object.entries(row.fields)) element(body,'div',`${key}: ${value}`,'fjg-cr-field');
      const chips = this.layout === 'table' ? element(entry, 'td') : element(entry, 'div');
      for (const tag of row.tags) button(chips, `#kind/${tag}`, () => this.plugin.openTag(tag)).className = 'fjg-cr-chip';
      const source = this.layout === 'table' ? element(entry, 'td') : element(entry, 'div');
      element(source,'div',`${row.path}:${row.line + 1}`,'fjg-cr-status');
      button(source, row.uniqueId ? 'Open original' : 'Open source note', () => this.plugin.navigate(row)).className = 'fjg-cr-source';
      if(row.uniqueId && row.editableLine && Object.keys(row.fields).length) button(source,'Edit field',()=>new FieldEditModal(this.plugin,row).open()).className='fjg-cr-source';
      for(const relation of row.relations.filter(x=>x.resolved)) button(source, 'Related: '+relation.link, () => this.plugin.app.workspace.openLinkText(relation.link,row.path,true)).className='fjg-cr-related';
      if (row.uniqueId) button(source, 'Copy native embed', async () => { try { await navigator.clipboard.writeText(`![[${row.path}#^${row.id}]]`); new Notice('Native block embed copied.'); } catch {new Notice('Clipboard unavailable. Use the source block ID to create a native embed.');} });
    }
    if(rows.length>400) element(root,'p','Showing the first 400. Narrow your filters to see more.');
  }
}
class ScopeSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    this.containerEl.replaceChildren(); element(this.containerEl, 'h2', 'Capture & Relate scope');
    element(this.containerEl, 'p', 'Exact folders only (no subfolders), or exact Markdown note paths. Only selected notes are read. No note content is persisted. Apply scope to begin reading those notes.');
    let folders = this.plugin.settings.folders.join('\n'), notes = this.plugin.settings.notes.join('\n');
    new Setting(this.containerEl).setName('Exact folders, one per line').addTextArea(t => t.setValue(folders).onChange(v => folders = v));
    new Setting(this.containerEl).setName('Exact notes, one per line, including .md').addTextArea(t => t.setValue(notes).onChange(v => notes = v));
    button(this.containerEl, 'Apply scope', () => {
      const parse = s => [...new Set(s.split('\n').map(x => x.trim()).filter(Boolean).map(x => {const p = core.normalizePath(x); if (!p) throw new Error('Invalid scope path.'); return p;}))];
      try { const fs = parse(folders), ns = parse(notes); if (ns.some(p => !p.endsWith('.md'))) throw new Error('Exact notes must end in .md.');
        this.plugin.settings.folders = fs; this.plugin.settings.notes = ns; this.plugin.rows = []; this.plugin.persist(); this.plugin.scheduleRefresh(); this.plugin.renderViews(); new Notice('Scope applied.');
      } catch (error) {new Notice(error.message);}
    });
    new Setting(this.containerEl).setName('Hide toolbar in new views').addToggle(t => t.setValue(this.plugin.settings.hideToolbar).onChange(v => {this.plugin.settings.hideToolbar = v; this.plugin.persist();}));
  }
}
class CaptureRelatePlugin extends Plugin {
  async onload() {
    const saved = await this.loadData(); this.settings = defaults();
    if (saved && typeof saved === 'object') {for (const key of ['folders', 'notes']) if (Array.isArray(saved[key])) this.settings[key] = saved[key].filter(x => typeof x === 'string').map(core.normalizePath).filter(Boolean); this.settings.hideToolbar = !!saved.hideToolbar;}
    this.rows = []; this.status = 'Refreshing'; this.epoch = 0; this.disposed = false; this.timer = null; this.saves = Promise.resolve();
    this.registerView(VIEW, leaf => new CaptureView(leaf, this));
    this.addSettingTab(new ScopeSettings(this.app, this));
    this.addCommand({id: 'open-view', name: 'Open scoped capture view', callback: () => this.openTag('')});
    this.addCommand({id: 'capture-bullet', name: 'Capture or classify current bullet', editorCallback: (editor, view) => {const live=this.app.workspace.getActiveViewOfType(MarkdownView); if(live?.file && live.editor===editor && live.file.path===view?.file?.path) new CaptureModal(this, live, editor).open();}});
    this.addCommand({id:'related-to-this-note',name:'Show captures linking to this note',editorCallback:(_editor,view)=>{if(view?.file) void this.openTag('',view.file.path);}});
    for (const event of ['create', 'modify', 'delete']) this.registerEvent(this.app.vault.on(event, () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      if (this.settings.notes.includes(oldPath)) {this.settings.notes = this.settings.notes.map(p => p === oldPath ? file.path : p); this.persist();}
      this.scheduleRefresh();
    }));
    this.registerEvent(this.app.metadataCache.on('resolved', () => this.scheduleRefresh()));
    // Reading view may clone processed markup. Delegate one lifecycle-owned
    // listener instead of depending on listeners on the transient render nodes.
    this.registerDomEvent(document, 'click', event => {
      const chip = event.target?.closest?.('button.fjg-cr-inline-tag');
      if (!chip || this.disposed) return;
      const sourcePath = chip.getAttribute('data-fjg-source');
      const tag = chip.getAttribute('data-fjg-kind');
      if (!/^[A-Za-z0-9_-]+$/.test(tag || '') || !core.inScope(sourcePath, this.settings)) return;
      event.preventDefault(); event.stopPropagation();
      void this.openTag(tag);
    }, true);
    this.registerMarkdownPostProcessor((el, ctx) => {
      const sourcePath = ctx.sourcePath;
      if (!core.inScope(sourcePath, this.settings)) return;
      for (const a of el.querySelectorAll('a.tag')) {
        const href = a.getAttribute('data-href') || a.getAttribute('href') || '';
        const tag = href.match(/^#kind\/([A-Za-z0-9_-]+)$/)?.[1]; if (!tag) continue;
        const chip = document.createElement('button'); chip.type='button'; chip.className='fjg-cr-inline-tag';
        chip.textContent='#kind/'+tag; chip.setAttribute('aria-label','Show captured '+tag+' items');
        chip.setAttribute('data-fjg-source',sourcePath); chip.setAttribute('data-fjg-kind',tag);
        a.replaceWith(chip);
      }
    });
    this.scheduleRefresh();
  }
  persist() {const data = {folders: [...this.settings.folders], notes: [...this.settings.notes], hideToolbar: this.settings.hideToolbar}; this.saves = this.saves.then(() => this.saveData(data)).catch(() => {new Notice('Settings could not be saved; this session still uses the selected scope.');}); return this.saves;}
  scheduleRefresh() {if (this.disposed) return; this.epoch++; clearTimeout(this.timer); this.timer = setTimeout(() => {this.timer = null; void this.refresh();}, 80);}
  async refresh() {
    const epoch = ++this.epoch, scope = {folders: [...this.settings.folders], notes: [...this.settings.notes]}, result = []; let failed = 0;
    const files = this.app.vault.getMarkdownFiles().filter(f => core.inScope(f.path, scope));
    for (const file of files) {
      if (this.disposed || epoch !== this.epoch) return;
      const path = file.path;
      try {
        const text = await this.app.vault.cachedRead(file);
        if (this.disposed || epoch !== this.epoch) return;
        if (file.path !== path || !core.inScope(path, this.settings)) continue;
        const rows = core.parseNote(text, path, listLines(this.app.metadataCache,file));
        for (const row of rows) for (const relation of row.relations) relation.resolved = relation.target ? this.app.metadataCache.getFirstLinkpathDest(relation.target, path)?.path || '' : path;
        result.push(...rows);
      } catch {failed++;}
    }
    if (!this.disposed && epoch === this.epoch) {this.rows = result; this.status = `${files.length} scoped notes${failed ? `; ${failed} unreadable` : ''}`; this.renderViews();}
  }
  renderViews() {for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view.render();}
  async openTag(tag, relation = '') {let leaf = this.app.workspace.getLeavesOfType(VIEW)[0]; if (!leaf) {leaf = this.app.workspace.getLeaf('tab'); await leaf.setViewState({type: VIEW, active: true});} leaf.view.filters = {...freshFilters(),tag,relation}; leaf.view.render(); await this.app.workspace.revealLeaf(leaf);}
  sourceEditors(file){
    const views=this.app.workspace.getLeavesOfType('markdown');
    return [...new Set(views.filter(l=>l.view?.file===file && l.view.getMode?.()==='source' && l.view.editor).map(l=>l.view.editor))];
  }
  async updateField(row,key,expected,value){
    if(!row.uniqueId || !Object.prototype.hasOwnProperty.call(row.fields,key)) throw Error('This result cannot safely be edited. Open the original.');
    const file=this.app.vault.getAbstractFileByPath(row.path);
    const verify=()=>{if(!file || this.disposed || file.path!==row.path || this.app.vault.getAbstractFileByPath(row.path)!==file || !core.inScope(row.path,this.settings))throw Error('The source changed or is no longer in scope. Refresh the results.');};
    const patch=text=>core.fieldPatch(text,row.id,key,expected,value);
    try{
      verify();
      const editors=this.sourceEditors(file);
      if(editors.length>1)throw Error('The source is open for editing in more than one pane. Close the duplicate or edit the original.');
      let changed=false;
      if(editors.length===1){
        const editor=editors[0], p=patch(editor.getValue());
        if(p.changed)editor.replaceRange(p.value,{line:p.line,ch:p.from},{line:p.line,ch:p.to});
        changed=p.changed;
      } else {
        await this.app.vault.process(file,text=>{
          verify();
          if(this.sourceEditors(file).length)throw Error('The source opened during the edit. Try again.');
          const p=patch(text); changed=p.changed; return p.text;
        });
      }
      return changed;
    } finally {this.scheduleRefresh();}
  }
  async navigate(row) {
    const file = this.app.vault.getAbstractFileByPath(row.path);
    if (!file || !core.inScope(row.path, this.settings)) {new Notice('Source changed; refresh the view.'); return;}
    // Recheck anchor uniqueness immediately before navigating; stale rows never select an ambiguous ID.
    try {const editors=this.sourceEditors(file); const noteText=editors.length===1?editors[0].getValue():await this.app.vault.cachedRead(file);
      const rows = editors.length===1 ? [core.findOriginal(noteText,row.path,row.id)].filter(Boolean) : core.parseNote(noteText, row.path, listLines(this.app.metadataCache,file)); if (this.disposed || file.path!==row.path || !core.inScope(row.path,this.settings)) return; const current = rows.find(r => r.id === row.id && r.uniqueId);
      if (row.uniqueId && current) {
        // A native block link opens Reading view at the anchor. In source
        // mode put the caret on the verified bullet as well, including an
        // already open editor whose on-disk snapshot may be behind.
        const live=editors.length===1?this.app.workspace.getLeavesOfType('markdown').find(l=>l.view?.file===file&&l.view.editor===editors[0]):null;
        if(live) await this.app.workspace.revealLeaf(live);
        else await this.app.workspace.openLinkText(`${row.path}#^${row.id}`, row.path, true);
        const view=(live||this.app.workspace.getMostRecentLeaf?.())?.view;
        if(view?.file===file && view.getMode?.()==='source' && view.editor) {
          const editor=view.editor, text=editor.getValue();
          const safe=core.findOriginal(text,row.path,row.id);
          if(safe) {
            const pos={line:safe.line,ch:0};
            editor.setCursor(pos); editor.scrollIntoView?.({from:pos,to:pos},true);
          }
        }
      } else {
        new Notice('No unique block link was found. Opening the source note.');
        await this.app.workspace.getLeaf('tab').openFile(file);
      }
    } catch {new Notice('Could not open the source note.');}
  }
  onunload() {this.disposed = true; this.epoch++; clearTimeout(this.timer); this.rows = []; this.app.workspace.detachLeavesOfType(VIEW);}
}
module.exports = CaptureRelatePlugin;
