const {Plugin, ItemView, Modal, Setting, PluginSettingTab, MarkdownView, Notice, FuzzySuggestModal, EditorSuggest, editorInfoField, MarkdownRenderer, Component} = require('obsidian');
const VIEW = 'fjg-capture-relate-view';
const defaults = () => ({folders: [core.DEFAULT_FOLDER], notes: [], hideToolbar: false, views: []});
function listLines(cache, file) {
  const metadata = cache.getFileCache?.(file);
  return metadata ? new Set((metadata.listItems || []).map(item=>item.position.start.line)) : null;
}
const shortPath = path => path.split('/').at(-1).replace(/\.md$/i,'');
const prettyTag = tag => tag.split('/').map(part=>part.replace(/[-_]/g,' ').replace(/^./,c=>c.toUpperCase())).join(' / ');
function propertyTags(cache) {
  const raw=cache?.frontmatter?.tags;
  return [...new Set((Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[\s,]+/):[])
    .filter(t=>typeof t==='string').map(t=>t.trim().replace(/^#/,'').toLowerCase().replace(/^kind\//,''))
    .filter(t=>/^[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*$/u.test(t)))];
}
const freshFilters = () => ({tag: '', text: '', folder: '', relation: '', field: '', fieldValue: ''});
function element(parent, tag, text, cls) { const e = (parent.ownerDocument || document).createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; parent.appendChild(e); return e; }
function button(parent, text, action) { const b = element(parent, 'button', text); b.type = 'button'; b.setAttribute('data-ignore-swipe','true'); b.addEventListener('click', action); return b; }
const standardKinds = [['action','Action'],['decision','Decision'],['question','Question'],['reference','Reference'],['journal','Journal']];
const kindHint = {
  action:'Link an objective and save the canonical action from the inline card.',
  decision:'Capture what was decided. Link the program or objective it affects.',
  question:'Capture what needs an answer. Add a review date if you want it to resurface.',
  reference:'Capture why this is worth keeping, and link the related note.',
  journal:'Capture what happened today. Entry date and pin are under More fields.'
};
function objectivePlugin(app) {return app.plugins?.getPlugin?.('fjg-task-manager');}
function captureTitle(row, removeRelations=false) {
  return row.text.replace(/\s+\^[A-Za-z0-9-]+\s*$/,'')
    .replace(/\s+#kind\/[A-Za-z0-9_-]+/g,'').replace(/\s+\[[A-Za-z][A-Za-z0-9 _-]{0,29}::[^\[\]\r\n]+\]/g,'')
    .replace(/\[\[([^\]]+)\]\]/g,(_m,link)=>removeRelations?'':link.includes('|')?link.split('|').at(-1):shortPath(link.split('#')[0])).trim();
}
class RelationPicker extends (FuzzySuggestModal || Modal) {
  constructor(app, files, chosen, prompt) {super(app);this.files=files;this.chosen=chosen;this.setPlaceholder(prompt);}
  getItems(){return this.files;}
  getItemText(file){return file.path;}
  onChooseItem(file){this.chosen(file);}
}
class CaptureModal extends Modal {
  constructor(plugin, view, editor = view.editor, preset = '') {
    super(plugin.app); this.plugin = plugin; this.view = view; this.editor = editor; this.file = view.file;
    this.preset = preset; this.path = view.file.path; this.snapshot = this.editor.getValue(); this.cursor = this.editor.getCursor(); this.done = false;
  }
  stable() { const v = this.app.workspace.getActiveViewOfType(MarkdownView); const c = this.editor.getCursor(); return v === this.view && v.file === this.file && v.file.path === this.path && v.editor === this.editor && this.editor.getValue() === this.snapshot && c.line === this.cursor.line && c.ch === this.cursor.ch; }
  onOpen() {
    element(this.contentEl, 'h2', 'Capture & relate');
    element(this.contentEl, 'p', `Source: ${this.path}, line ${this.cursor.line + 1}. Submit explicitly; source edits or cursor changes cancel capture.`);
    const allowedLines = listLines(this.app.metadataCache, this.file);
    let mode = (allowedLines ? allowedLines.has(this.cursor.line) : /^ {0,3}[-+*]\s+/.test(this.snapshot.split('\n')[this.cursor.line])) ? 'current' : 'new';
    let content = '', tag = this.preset, relation = '', program = '', kindInput, status = '', review = '', date = '', pinned = false, pinEdited = false, optIn = false;
    new Setting(this.contentEl).setName('Capture').addDropdown(d => d.addOption('current', 'Classify current bullet').addOption('new', 'New bullet below cursor').setValue(mode).onChange(v => mode = v));
    new Setting(this.contentEl).setName('New bullet text').addText(t => t.onChange(v => content = v));
    const kinds=element(this.contentEl,'div',undefined,'fjg-cr-actions fjg-cr-kind-presets');
    const pills=[];
    let hint;
    const setKind=value=>{tag=value;kindInput?.setValue(value);for(const [id,b] of pills)b.setAttribute('aria-pressed',String(id===value));if(hint)hint.textContent=kindHint[value]||'';};
    for(const [id,label] of standardKinds){const b=button(kinds,label,()=>setKind(id));b.setAttribute('aria-pressed',String(id===tag));pills.push([id,b]);}
    hint=element(this.contentEl,'p',kindHint[tag]||'','fjg-cr-status');
    new Setting(this.contentEl).setName('Kind').setDesc('Choose a type above or enter your own.').addText(t => {kindInput=t;t.setValue(tag).onChange(setKind);});
    let relationText;
    new Setting(this.contentEl).setName('Related note or anchor').setDesc('Optional. Search by note name or enter a note#anchor.')
      .addText(t=>{relationText=t;t.onChange(v=>relation=v);}).addButton(b=>b.setButtonText('Find note').onClick(()=>{
        new RelationPicker(this.app,this.app.vault.getMarkdownFiles(),file=>{relation=file.path;relationText.setValue(relation);},'Find a note or objective…').open();
      }));
    const selectedProgram=element(this.contentEl,'span','No program linked','fjg-cr-status');
    const programTools=element(this.contentEl,'div',undefined,'fjg-cr-actions');
    button(programTools,'Link program',()=> {
      const files=this.app.vault.getMarkdownFiles().filter(file=>file.path.startsWith('02 Programs/'));
      new RelationPicker(this.app,files,file=>{program=file.path;selectedProgram.textContent=shortPath(program);},'Find a program note…').open();
    });
    button(programTools,'Clear program',()=>{program='';selectedProgram.textContent='No program linked';});
    new Setting(this.contentEl).setName('Review date (optional)').setDesc('Resurfaces in Today & Related; not an action deadline.').addText(t => {
      if(t.inputEl){t.inputEl.type='date';t.inputEl.setAttribute('aria-label','Capture review date');}
      t.onChange(v => review = v);
    });
    const extras=element(this.contentEl,'details');
    element(extras,'summary','More fields');
    new Setting(extras).setName('Status (optional)').setDesc('A note field only, not an Objective Manager status.').addText(t => t.onChange(v => status = v));
    new Setting(extras).setName('Entry date (optional)').setDesc('Add YYYY-MM-DD or leave blank for dated daily notes. Change an existing date with Edit field.').addText(t => t.onChange(v => date = v));
    new Setting(extras).setName('Pin in Journal').setDesc('For new journal entries. Existing pin values can be changed from the feed.').addToggle(t => t.setValue(false).onChange(v => {pinned = v;pinEdited=true;}));
    if (!core.inScope(this.path, this.plugin.settings)) new Setting(this.contentEl).setName('Include this exact note in the index').setDesc('Explicit consent is required to capture outside the current scope.').addToggle(t => t.setValue(false).onChange(v => optIn = v));
    button(this.contentEl, 'Save capture', () => {
      if (this.done) return;
      try {
        if (!this.stable()) throw new Error('Source or cursor changed. Close and reopen capture.');
        const outside = !core.inScope(this.path, this.plugin.settings);
        if (outside && !optIn) throw new Error('Choose to include this exact note before saving.');
        review = review.trim();
        date = date.trim();
        if (review && !core.validDate(review)) throw new Error('Enter a valid review date, YYYY-MM-DD.');
        if (date && !core.validDate(date)) throw new Error('Enter a valid entry date, YYYY-MM-DD.');
        if (mode==='current') {
          const fields=core.fieldsFrom(core.visibleLines(this.snapshot)[this.cursor.line]||'');
          if(date && fields.date && fields.date!==date)throw new Error('The bullet already has an entry date. Change it with Edit field.');
          if(pinEdited && fields.pinned && fields.pinned.toLowerCase()!==String(pinned))throw new Error('The bullet already has a pin value. Use Pin or Unpin in the Journal feed.');
        }
        const edit = core.captureEdit({text: this.snapshot, line: this.cursor.line, mode, content, tag: tag.trim().toLowerCase(), relation, extraRelations:program?[program]:[], fields: {status, review, date, pinned: tag.trim().toLowerCase()==='journal' ? String(pinned) : ''}, allowedLines, newId: `fjg-${globalThis.crypto.randomUUID()}`});
        // No asynchronous gap between the source check and the editor transaction.
        if (edit.changed) {
          const end = {line: this.cursor.line, ch: this.editor.getLine(this.cursor.line).length};
          if (mode === 'new') this.editor.replaceRange('\n'+edit.replacement,end,end);
          else this.editor.replaceRange(edit.replacement,{line:this.cursor.line,ch:0},end);
        }
        if (outside) this.plugin.settings.notes.push(this.path);
        this.done = true;
        if (outside) this.plugin.persist();
        this.close();
        const refresh = () => this.plugin.scheduleRefresh();
        if(edit.changed && typeof this.view.save==='function'){
          // The source editor has a native deferred save. Flush it after the
          // explicit Save capture so immediate searches don't read old bytes.
          void this.view.save(false).then(refresh,()=>{refresh();new Notice('Capture is in the editor; check that Obsidian saved the note.');});
        }else refresh();
        new Notice(edit.changed ? 'Capture saved.' : 'Already classified; no duplicate saved.');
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
class LinkedNoteModal extends Modal {
  constructor(plugin,row){super(plugin.app);this.plugin=plugin;this.row=row;}
  onOpen(){
    const source=this.row, folder=source.path.includes('/')?source.path.slice(0,source.path.lastIndexOf('/')):'';
    let title='', busy=false;
    element(this.contentEl,'h2','Create a linked note');
    element(this.contentEl,'p','Creates one ordinary Markdown note with a link to the exact source bullet. The original bullet stays untouched. Use Objective Manager for tasks.');
    const destination=element(this.contentEl,'p',`Folder: ${folder||'(vault root)'}`,'fjg-cr-status');
    new Setting(this.contentEl).setName('Note title').addText(t=>t.onChange(v=>{title=v;destination.textContent=`Destination: ${folder?folder+'/':''}${title.trim()||'(title)'}.md`;}));
    const alert=element(this.contentEl,'p','');alert.setAttribute('role','alert');
    const save=button(this.contentEl,'Create note',async()=>{
      if(busy)return;
      busy=true;save.disabled=true;alert.textContent='';
      try{
        const file=await this.plugin.createLinkedNote(source,title);
        this.close();
        try {await this.app.workspace.getLeaf('tab').openFile(file);}
        catch {new Notice(`Created ${file.name}; open it from the files list.`);}
      }catch(error){alert.textContent=error.message;}
      finally{busy=false;save.disabled=false;}
    });
  }
  onClose(){this.contentEl.replaceChildren();}
}
class CaptureView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.filters = freshFilters(); this.mode = 'captures'; this.context = null; this.layout = 'list'; this.toolbarHidden = true; this.tagSearch = ''; this.showAll = false; this.browserScroll = 0; }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Capture & Relate'; }
  getIcon() { return 'list-filter'; }
  async onOpen() { this.render(); }
  async onClose(){this.objectDispose?.();this.objectDispose=null;}
  render() {
    this.objectDispose?.();this.objectDispose=null;
    const root = this.contentEl, previousScroll = root.scrollTop || 0;
    const carrySearch = root.ownerDocument?.activeElement === this.tagInput && !!this.tagInput;
    const caret = carrySearch ? this.tagInput.selectionStart : null;
    this.tagInput = null;
    root.replaceChildren(); root.classList.add('fjg-cr');
    element(root, 'h2', 'Capture & Relate');
    const tabs = element(root,'nav',undefined,'fjg-cr-tabs');
    for(const [id,label] of [['captures','Tags'],['today','Today & Related'],['journal','Journal'],['connections','Connections'],['object','Object'],['planner','Plan']]){
      const b = button(tabs,label,()=>{this.mode=id;if(id==='captures')this.backToTags();else this.render();});b.setAttribute('aria-pressed',String(this.mode===id));
    }
    if(this.mode==='planner'){const bridge=objectivePlugin(this.plugin.app);element(root,'p','Plan the actual Objective Manager actions without changing deadlines.');button(root,'Open weekly plan',()=>bridge?.openWeeklyPlannerV1?bridge.openWeeklyPlannerV1():new Notice('Update Objective Manager.'));return;}
    if(this.mode==='object'){
      const path=this.context?.path;
      if(path){const host=element(root,'div');this.objectDispose=this.plugin.mountObjectTabsV1(host,path,this.leaf);return;}
      element(root,'p','Find a person, program, objective or note to view its connections.');
      relationshipInput(this.plugin,root,path=>{this.context={path};this.render();},'Search for a connected object');
      return;
    }
    if(this.mode==='today'){this.renderToday(root);return;}
    if(this.mode==='connections'){this.renderConnections(root);return;}
    if(this.mode==='journal'){this.renderJournal(root);return;}
    if(!this.filters.tag && !this.filters.relation && !this.showAll){
      this.renderTagBrowser(root);
      if(carrySearch){this.tagInput.focus();this.tagInput.setSelectionRange?.(caret,caret);}
      root.scrollTop = this.restoreBrowser ? this.browserScroll : previousScroll;
      this.restoreBrowser = false;
      return;
    }
    const top = element(root,'div',undefined,'fjg-cr-tagbar');
    button(top,'‹ Tags',()=>this.backToTags()).setAttribute('aria-label','Back to tags');
    element(top,'h3',this.filters.tag ? prettyTag(this.filters.tag) : this.filters.reviewBy ? 'Review today' : this.filters.relation ? 'Linked captures' : 'All captures');
    button(root, this.toolbarHidden ? 'Show filters' : 'Hide filters', () => {this.toolbarHidden = !this.toolbarHidden; this.render();});
    if (!this.toolbarHidden) {
      const controls = element(root, 'div', undefined, 'fjg-cr-controls');
      const input = element(controls, 'input'); input.placeholder = 'Filter text'; input.setAttribute('aria-label', 'Filter text'); input.value = this.filters.text;
      input.addEventListener('input', () => {this.filters.text = input.value; this.renderResults();});
      const select = (label, values, value, change) => { const s = element(controls, 'select'); s.setAttribute('aria-label', label); for (const [v, title] of values) {const o = element(s, 'option', title); o.value = v;} s.value = value; s.addEventListener('change', () => change(s.value)); };
      select('Kind', [['', 'All kinds'], ...this.plugin.tagStats().map(({tag}) => [tag, prettyTag(tag)])], this.filters.tag, v => {this.filters.tag = v; this.render();});
      select('Folder', [['', 'All scoped folders'], ...[...new Set(this.plugin.rows.map(r => (r.path.includes('/') ? r.path.slice(0, r.path.lastIndexOf('/')) : '')))].sort().map(x => [x, x || '(vault root)'])], this.filters.folder, v => {this.filters.folder = v; this.renderResults();});
      const relations = [...new Set(this.plugin.rows.flatMap(r => r.relations.filter(x => x.resolved).flatMap(x => [x.resolved, ...(x.anchor ? [`${x.resolved}#${x.anchor}`] : [])])))].sort();
      select('Program', [['', 'All programs'], ...relations.filter(path=>path.startsWith('02 Programs/')&&!path.includes('#')).map(path=>[path,shortPath(path)])], this.filters.program||'', v=>{this.filters.program=v;this.renderResults();});
      select('Relationship', [['', 'All relationships'], ...relations.map(x => [x, x])], this.filters.relation, v => {this.filters.relation = v; this.renderResults();});
      const fieldNames = [...new Set(this.plugin.rows.flatMap(r => Object.keys(r.fields)))].sort();
      select('Field', [['', 'Any field'], ...fieldNames.map(x => [x,x])], this.filters.field, v => {this.filters.field=v; this.filters.fieldValue=''; this.render();});
      if (this.filters.field) {
        const value = element(controls,'input'); value.placeholder='Field contains'; value.setAttribute('aria-label','Field contains'); value.value=this.filters.fieldValue;
        value.addEventListener('input',()=>{this.filters.fieldValue=value.value;this.renderResults();});
      }
      select('Layout', [['list', 'List'], ['table', 'Table']], this.layout, v => {this.layout = v; this.renderResults();});
      button(controls,'Save view',()=>new SavedViewModal(this.plugin,this.filters).open());
      button(controls, 'Clear filters', () => {this.filters = freshFilters(); this.render();});
      button(controls, 'Refresh', () => this.plugin.scheduleRefresh());
    }
    const panels=element(root,'div',undefined,this.context?'fjg-cr-panels':'');
    this.results = element(panels, 'div'); this.renderResults();
    if(this.context)this.renderContext(panels);
    root.scrollTop = previousScroll;
  }
  backToTags(){
    this.filters=freshFilters();this.showAll=false;this.context=null;this.restoreBrowser=true;this.render();
    (this.tagButtons?.get(this.lastTag) || this.tagInput)?.focus?.({preventScroll:true});
  }
  renderTagBrowser(root){
    if(this.plugin.settings.views?.length){
      element(root,'h4','Saved views','fjg-cr-section-title');
      const row=element(root,'div',undefined,'fjg-cr-actions');
      for(const [i,view] of this.plugin.settings.views.entries()){
        button(row,view.name,()=>{this.filters={...freshFilters(),...view.filters};this.showAll=true;this.toolbarHidden=true;this.render();});
        button(row,'⋯',()=>new SavedViewModal(this.plugin,view.filters,view,i).open()).setAttribute('aria-label','Manage '+view.name);
      }
    }
    const bar=element(root,'div',undefined,'fjg-cr-tagbar');
    element(bar,'h3','Browse tags');
    button(bar,'All captures',()=>{this.browserScroll=root.scrollTop||0;this.showAll=true;this.render();root.scrollTop=0;});
    this.renderScope(root);
    const input=element(root,'input',undefined,'fjg-cr-tag-search'); this.tagInput=input;
    input.type='search';input.placeholder='Search tags';input.value=this.tagSearch;input.setAttribute('aria-label','Search tags');
    const list=element(root,'div',undefined,'fjg-cr-tag-list');
    const update=()=>{this.tagSearch=input.value;list.replaceChildren();this.tagButtons=new Map();
      const qs=this.tagSearch.trim().toLowerCase().replace(/^#(?:kind\/)?/,'');
      const found=this.plugin.tagStats().filter(({tag})=>!qs || tag.includes(qs) || prettyTag(tag).toLowerCase().includes(qs));
      if(!found.length) element(list,'p',qs?'No tags match your search.':this.plugin.scopeCount===null?'Checking scoped notes…':this.plugin.scopeCount===0?'No notes are in scope. Add an exact folder or note in FJG Capture & Relate settings.':'No tags in scope yet. Add #kind/question to a scoped bullet or use a note’s Tags property.','fjg-cr-status');
      for(const {tag,count} of found){
        const pick=button(list,'',()=>{this.browserScroll=root.scrollTop||0;this.lastTag=tag;this.filters={...freshFilters(),tag};this.render();root.scrollTop=0;});
        pick.className='fjg-cr-tag-choice';
        pick.setAttribute('aria-label',`${prettyTag(tag)}, ${count} ${count===1?'match':'matches'}`);
        element(pick,'span',prettyTag(tag)); element(pick,'span',String(count),'fjg-cr-count'); this.tagButtons.set(tag,pick);
      }
    };
    input.addEventListener('input',update); update();
  }
  renderToday(root) {
    this.plugin.renderTodayContent(element(root,'div'),this.context?.path||'',this.leaf);
  }
  renderScope(parent){
    const scope=element(parent,'details',undefined,'fjg-cr-scope');
    element(scope,'summary',this.plugin.status,'fjg-cr-status');
    const entries=[...this.plugin.settings.folders.map(p=>p+' (this folder only)'),...this.plugin.settings.notes];
    if(entries.length){const list=element(scope,'ul');for(const p of entries)element(list,'li',p);}
    else element(scope,'p','No folders or notes selected.');
  }
  openSource(row){return this.plugin.navigate(row,this.leaf,this.contentEl.clientWidth);}
  setContext(row) {
    this.context={path:row.path, id:row.uniqueId?row.id:'', date:core.journalDate(row)};
    this.render();
  }
  label(row) {
    return row.text.replace(/\s+\^[A-Za-z0-9-]+\s*$/, '').replace(/\s+#kind\/[A-Za-z0-9_-]+/g,'').replace(/\s+\[[A-Za-z][A-Za-z0-9 _-]{0,29}::[^\[\]\r\n]+\]/g,'');
  }
  sourceButton(parent,row) {
    return button(parent,row.uniqueId?'Open original':'Open source note',()=>this.openSource(row));
  }
  renderJournal(root) {
    const panels=element(root,'div',undefined,this.context?'fjg-cr-panels':'');
    const main=element(panels,'div');
    element(main,'h3','Journal feed');
    element(main,'p','Tagged bullets from your selected notes. Originals stay in place.','fjg-cr-status');
    const entries=core.journalRows(this.plugin.rows);
    if(!entries.length)element(main,'p','No entries yet. Run Capture current bullet as journal or add #kind/journal to a scoped bullet.');
    const feed=element(main,'div');
    for(const row of entries.slice(0,200)){
      const card=element(feed,'article',undefined,'fjg-cr-row');
      element(card,'div',`${core.isPinned(row)?'Pinned · ':''}${core.journalDate(row)||'Undated'} · ${row.path}`,'fjg-cr-status');
      element(card,'p',this.label(row));
      const actions=element(card,'div',undefined,'fjg-cr-actions');
      this.sourceButton(actions,row);
      button(actions,row.uniqueId?'Context':'Note context',()=>this.setContext(row));
    if(row.uniqueId){const card=element(actions,'details',undefined,'fjg-cr-inline-details');element(card,'summary','Expand capture card');const host=element(card,'div');card.addEventListener('toggle',()=>{if(card.open)renderInlineExisting(this.plugin,host,row,{leaf:this.leaf});});}
      if(row.uniqueId)button(actions,'Create linked note',()=>new LinkedNoteModal(this.plugin,row).open());
      if(row.uniqueId && row.editableLine && /^(true|false)$/i.test(row.fields.pinned||'')){
        const pin=button(actions,core.isPinned(row)?'Unpin':'Pin',async()=>{
          pin.disabled=true;
          try {await this.plugin.updateField(row,'pinned',row.fields.pinned,String(!core.isPinned(row)));}
          catch(error){new Notice(error.message); pin.disabled=false;}
        });
      }
    }
    if(entries.length>200)element(main,'p','Showing 200 entries. Use Captures and filters to find more.');
    if(this.context)this.renderContext(panels);
  }
  renderConnections(root) {
    const panels=element(root,'div',undefined,this.context?'fjg-cr-panels':'');
    const main=element(panels,'div');
    element(main,'h3','Linked notes');
    element(main,'p','A list of notes linked from scoped captures, ranked by number of source bullets.','fjg-cr-status');
    const targets=core.connectionTargets(this.plugin.rows);
    if(!targets.length)element(main,'p','No resolved links in scoped captures yet.');
    for(const {path,mentions} of targets.slice(0,200)){
      const row=element(main,'div',undefined,'fjg-cr-row');
      button(row,`${path} · ${mentions}`,()=>{this.context={path};this.mode='object';this.render();});
    }
    if(targets.length>200)element(main,'p','Showing the first 200 linked notes.');
    if(this.context)this.renderContext(panels);
  }
  renderContext(parent) {
    const target=this.context;
    const aside=element(parent,'aside',undefined,'fjg-cr-context'); aside.setAttribute('aria-label','Capture context');
    element(aside,'h3','Context');
    button(aside,'Close context',()=>{this.context=null;this.render();});
    element(aside,'p',target.path+(target.id?' · exact bullet':' · whole note'),'fjg-cr-status');
    const {incoming,outgoing}=core.contextRows(this.plugin.rows,target);
    function list(title){const section=element(aside,'section');element(section,'h4',title);return section;}
    const links=list('Links from here');
    if(!outgoing.length)element(links,'p','None in scoped captures.','fjg-cr-status');
    for(const {row,rel} of outgoing.slice(0,30))button(links,rel.link,()=>this.plugin.app.workspace.openLinkText(rel.link,row.path,true));
    const mentions=list('Mentions from scoped captures');
    if(!incoming.length)element(mentions,'p','No matching links.','fjg-cr-status');
    const renderRows=(section,rows)=>{for(const row of rows.slice(0,30)){const item=element(section,'div',undefined,'fjg-cr-context-row');element(item,'span',this.label(row));this.sourceButton(item,row);}};
    renderRows(mentions,incoming);
    const current=target.id && this.plugin.rows.find(r=>r.path===target.path && r.uniqueId && r.id===target.id);
    const day=target.id ? (current?core.journalDate(current):'') : target.date;
    if(day){
      const history=list('On this day in earlier years');
      const rows=core.journalHistory(this.plugin.rows,day);
      if(!rows.length)element(history,'p','No earlier journal entries for this date.','fjg-cr-status');
      renderRows(history,rows);
    }
  }
  renderResults() {
    const root = this.results; if (!root) return; root.replaceChildren();
    const tag=this.filters.tag;
    const rows=core.filterRows(this.plugin.rows,this.filters);
    const tagNotes=tag&&!this.filters.relation&&!this.filters.field&&!this.filters.reviewBy&&!this.filters.program ? this.plugin.noteMatches(tag,this.filters) : [];
    const status=element(root,'p',`${rows.length} ${rows.length===1?'capture':'captures'}${tag ? ` · ${tagNotes.length} tagged ${tagNotes.length===1?'note':'notes'}` : ''}`,'fjg-cr-status');
    status.setAttribute('role','status'); this.renderScope(root);
    if(!rows.length&&!tagNotes.length)element(root,'p',this.plugin.scopeCount===0?'No notes are in scope. Add an exact folder or note in plugin settings.':'No matching captures or tagged notes. Try another tag or reset filters.','fjg-cr-status');
    const visible=rows.slice(0,400);
    if(rows.length){
      element(root,'h4','Tagged captures','fjg-cr-section-title');
      const duplicate=new Map();
      for(const path of new Set(visible.map(r=>r.path))){const label=shortPath(path);duplicate.set(label,(duplicate.get(label)||0)+1);}
      if(this.layout==='table'){
        const table=element(root,'table');
        const head=element(element(table,'thead'),'tr');
        for(const title of ['Capture','Source note'])element(head,'th',title).scope='col';
        const body=element(table,'tbody');
        for(const row of visible){const tr=element(body,'tr');this.renderCapture(element(tr,'td'),row);element(tr,'td',shortPath(row.path)).title=row.path;}
      }else{
        const groups=new Map();
        for(const row of visible){if(!groups.has(row.path))groups.set(row.path,[]);groups.get(row.path).push(row);}
        for(const [path,group] of groups){
          const section=element(root,'section',undefined,'fjg-cr-group');
          const heading=element(section,'h5',shortPath(path));heading.title=path;
          if(duplicate.get(shortPath(path))>1)element(section,'div',path.includes('/')?path.slice(0,path.lastIndexOf('/')):'Vault root','fjg-cr-status');
          for(const row of group)this.renderCapture(section,row);
        }
      }
    }
    if(tagNotes.length){
      const notes=element(root,'section',undefined,'fjg-cr-group');
      element(notes,'h4','Tagged notes','fjg-cr-section-title');
      this.renderDocumentLinks(notes,tagNotes.map(path=>({path,anchor:''})));
    }
    const links=tag?this.plugin.tagLinks(visible):[];
    if(tag && links.length){
      const related=element(root,'section',undefined,'fjg-cr-group');
      element(related,'h4','Linked documents','fjg-cr-section-title');
      this.renderDocumentLinks(related,links);
    }
    if(rows.length>400||tagNotes.length>200||links.length>200)element(root,'p','Showing the first matches. Narrow your filters to see more.','fjg-cr-status');
  }
  renderDocumentLinks(parent,docs){
    const list=element(parent,'ul',undefined,'fjg-cr-docs');
    const counts=new Map();
    for(const {path} of docs){const title=shortPath(path);counts.set(title,(counts.get(title)||0)+1);}
    for(const {path,anchor} of docs.slice(0,200)){
      const item=element(list,'li');
      const title=shortPath(path);
      const b=button(item,title,()=>this.plugin.openDocument(path,anchor,this.leaf,this.contentEl.clientWidth));
      b.className='fjg-cr-result-title';b.title=path+(anchor?'#'+anchor:'');
      if(counts.get(title)>1)element(item,'span',path.includes('/')?path.slice(0,path.lastIndexOf('/')):'Vault root','fjg-cr-status');
    }
  }
  renderCapture(parent,row){
    const item=element(parent,'div',undefined,'fjg-cr-compact-result');
    const title=button(item,captureTitle(row).replace(/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/,'').trim() || 'Open capture',()=>this.openSource(row));
    title.className='fjg-cr-result-title';title.title=row.uniqueId?'Open original bullet':'Open source note';
    const more=element(item,'details',undefined,'fjg-cr-more');
    const summary=element(more,'summary','⋯');summary.setAttribute('aria-label','More capture actions');summary.title='More capture actions';
    const actions=element(more,'div',undefined,'fjg-cr-more-actions');
    element(actions,'div',`${row.path}:${row.line+1}`,'fjg-cr-status');
    for(const [key,value] of Object.entries(row.fields))element(actions,'div',`${key}: ${value}`,'fjg-cr-field');
    if(row.uniqueId && row.editableLine && Object.keys(row.fields).length)button(actions,'Edit field',()=>new FieldEditModal(this.plugin,row).open());
    for(const tag of row.tags.filter(t=>t!==this.filters.tag))button(actions,'#kind/'+tag,()=>this.plugin.openTag(tag));
    button(actions,row.uniqueId?'Context':'Note context',()=>this.setContext(row));
    if(row.uniqueId){const card=element(actions,'details',undefined,'fjg-cr-inline-details');element(card,'summary','Expand capture card');const host=element(card,'div');card.addEventListener('toggle',()=>{if(card.open)renderInlineExisting(this.plugin,host,row,{leaf:this.leaf});});}
    for(const {path,anchor} of this.plugin.tagLinks([row]))button(actions,'Open '+shortPath(path),()=>this.plugin.openDocument(path,anchor,this.leaf,this.contentEl.clientWidth)).title=path;
    if(row.uniqueId){
      const bridge=objectivePlugin(this.plugin.app);
      if(typeof bridge?.createActionFromCaptureV1==='function'){
        for(const path of new Set(row.relations.map(link=>link.resolved).filter(Boolean))){
          const file=this.plugin.app.vault.getAbstractFileByPath(path);
          if(!file||!bridge.resolveVoiceObjective?.(file))continue;
          const descriptor=this.plugin.actionSource(row,path);
          if(!descriptor)continue;
          button(actions,'Create action from capture: '+shortPath(path),()=>{
            void Promise.resolve().then(()=>bridge.createActionFromCaptureV1(path,descriptor)).catch(e=>new Notice(e.message));
          });
        }
      }
      button(actions,'Create linked note',()=>new LinkedNoteModal(this.plugin,row).open());
      button(actions,'Copy native embed',async()=>{try{await navigator.clipboard.writeText(`![[${row.path}#^${row.id}]]`);new Notice('Native block embed copied.');}catch{new Notice('Clipboard unavailable.');}});
    }
  }
}
class SavedViewModal extends Modal {
  constructor(plugin,filters,view=null,index=-1){super(plugin.app);this.plugin=plugin;this.filters={...filters};this.view=view;this.index=index;}
  onOpen(){
    element(this.contentEl,'h2',this.view?'Manage saved view':'Save capture view');
    let name=this.view?.name||'';
    new Setting(this.contentEl).setName('View name').addText(t=>t.setValue(name).onChange(v=>name=v));
    button(this.contentEl,'Save view',()=>{
      name=name.trim();
      if(!name||name.length>60){new Notice('Enter a view name (up to 60 characters).');return;}
      const views=[...this.plugin.settings.views];
      if(views.some((view,i)=>i!==this.index&&view.name.toLowerCase()===name.toLowerCase())){new Notice('A view already has that name.');return;}
      if(this.index<0 && views.length>=20){new Notice('Remove a saved view before adding another.');return;}
      const view={name,filters:{...this.filters}};
      if(this.index<0)views.push(view);else if(views[this.index]===this.view)views[this.index]=view;else return;
      this.save(views);
    });
    if(this.view)button(this.contentEl,'Remove saved view',()=>{
      if(this.plugin.settings.views[this.index]===this.view)this.save(this.plugin.settings.views.filter((_,i)=>i!==this.index));
    });
  }
  save(views){this.plugin.settings.views=views;void this.plugin.persist();this.plugin.renderViews();this.close();}
  onClose(){this.contentEl.replaceChildren();}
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
        this.plugin.settings.folders = fs; this.plugin.settings.notes = ns; this.plugin.rows = []; this.plugin.noteTags = []; this.plugin.scopeCount = null; this.plugin.status = 'Refreshing'; this.plugin.persist(); this.plugin.scheduleRefresh(); this.plugin.renderViews(); new Notice('Scope applied.');
      } catch (error) {new Notice(error.message);}
    });
    element(this.containerEl,'p','Filters start collapsed. Open a tag or All captures, then choose Show filters.');
  }
}
class CaptureRelatePlugin extends Plugin {
  async onload() {
    const saved = await this.loadData(); this.settings = defaults();
    if (saved && typeof saved === 'object') {for (const key of ['folders', 'notes']) if (Array.isArray(saved[key])) this.settings[key] = saved[key].filter(x => typeof x === 'string').map(core.normalizePath).filter(Boolean); this.settings.hideToolbar = !!saved.hideToolbar;}
    if(Array.isArray(saved?.views))this.settings.views=saved.views.slice(0,20).filter(v=>typeof v?.name==='string'&&v.name.trim()&&v.name.length<=60)
      .map(v=>({name:v.name,filters:Object.fromEntries(Object.entries(v.filters||{}).filter(([k,val])=>['tag','text','folder','relation','field','fieldValue','program','reviewBy'].includes(k)&&typeof val==='string'))}));
    this.todayMounts=new Set(); this.objectMounts=new Set(); this.inlineOpen=new Set();
    this.rows = []; this.noteTags = []; this.scopeCount = null; this.status = 'Refreshing'; this.epoch = 0; this.disposed = false; this.timer = null; this.saves = Promise.resolve();
    this.registerView(VIEW, leaf => new CaptureView(leaf, this));
    registerInlineEditor(this); registerMentionSuggest(this);
    this.addSettingTab(new ScopeSettings(this.app, this));
    this.addCommand({id: 'open-view', name: 'Browse capture tags', callback: () => this.openTag('')});
    this.addCommand({id:'search-captures',name:'Search captures from anywhere',callback:()=>this.openQuickSearch()});
    this.addCommand({id:'today-related',name:'Open Today & Related',callback:()=>this.openToday()});
    this.addRibbonIcon?.('list-filter','Search captures',()=>this.openQuickSearch());
    this.addCommand({id: 'capture-bullet', name: 'Capture or classify current bullet', editorCallback: (editor, view) => {const live=this.app.workspace.getActiveViewOfType(MarkdownView); if(live?.file && live.editor===editor && live.file.path===view?.file?.path) new CaptureModal(this, live, editor).open();}});
    this.addCommand({id:'capture-journal',name:'Capture current bullet as journal',editorCallback:(editor,view)=>{const live=this.app.workspace.getActiveViewOfType(MarkdownView);if(live?.file && live.editor===editor && live.file.path===view?.file?.path)new CaptureModal(this,live,editor,'journal').open();}});
    this.addCommand({id:'open-journal',name:'Open Journal feed',callback:()=>this.openView('journal')});
    this.addCommand({id:'open-connections',name:'Open linked-note Connections',callback:()=>this.openView('connections')});
    this.addCommand({id:'open-object',name:'Open connected object view',callback:()=>{const f=this.app.workspace.getActiveFile?.();return this.openView('object',f?{path:f.path}:null);}});
    this.addCommand({id:'context-this-note',name:'Show Capture & Relate context for this note',checkCallback:checking=>{const view=this.app.workspace.getActiveViewOfType(MarkdownView);if(!view?.file)return false;if(!checking)void this.openView('connections',{path:view.file.path});return true;}});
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
      if(typeof HTMLElement!=="undefined"&&el instanceof HTMLElement)decorateReadingCaptures(this,el,sourcePath);
    });
    this.scheduleRefresh();
  }
  persist() {const data = {folders: [...this.settings.folders], notes: [...this.settings.notes], hideToolbar: this.settings.hideToolbar,...(this.settings.views.length?{views:this.settings.views}: {})}; this.saves = this.saves.then(() => this.saveData(data)).catch(() => {new Notice('Settings could not be saved; this session still uses the selected scope.');}); return this.saves;}
  scheduleRefresh() {if (this.disposed) return; this.epoch++; clearTimeout(this.timer); this.timer = setTimeout(() => {this.timer = null; void this.refresh();}, 80);}
  async refresh() {
    const epoch = ++this.epoch, scope = {folders: [...this.settings.folders], notes: [...this.settings.notes]}, result = [], noteTags = []; let failed = 0;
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
        const metadata=this.app.metadataCache.getFileCache?.(file);
        const tags=propertyTags(metadata);
        if(tags.length)noteTags.push({path,tags});
        const byLine=new Map();
        for(const entry of [...(metadata?.links||[]),...(metadata?.embeds||[])]){
          const line=entry.position?.start?.line;
          if(!Number.isInteger(line) || typeof entry.link!=='string')continue;
          const [target,...parts]=entry.link.split('#');
          if(!target)continue;
          const dest=this.app.metadataCache.getFirstLinkpathDest(target,path)?.path;
          if(!dest)continue;
          if(!byLine.has(line))byLine.set(line,[]);
          byLine.get(line).push({path:dest,anchor:parts.join('#')});
        }
        for(const row of rows)row.tagDocuments=byLine.get(row.line)||[];
        result.push(...rows);
      } catch {failed++;}
    }
    if (!this.disposed && epoch === this.epoch) {this.rows = result; this.noteTags=noteTags; this.scopeCount=files.length; this.status = `${files.length} scoped notes${failed ? `; ${failed} unreadable` : ''}`; this.renderViews(); for(const mount of this.todayMounts)mount();for(const mount of this.objectMounts)mount();}
  }
  tagStats(){
    const tally=new Map();
    for(const row of [...this.rows,...this.noteTags]){
      if(!core.inScope(row.path,this.settings))continue;
      for(const tag of new Set(row.tags))tally.set(tag,(tally.get(tag)||0)+1);
    }
    return [...tally].sort(([a],[b])=>a.localeCompare(b)).map(([tag,count])=>({tag,count}));
  }
  noteMatches(tag,filters){
    return this.noteTags.filter(({path,tags})=>core.inScope(path,this.settings)&&tags.includes(tag)&&
      (!filters.folder||(path.includes('/')?path.slice(0,path.lastIndexOf('/')):'').toLowerCase()===filters.folder.toLowerCase())&&
      (!filters.text||path.toLowerCase().includes(filters.text.trim().toLowerCase()))).map(n=>n.path).sort();
  }
  tagLinks(rows){
    const links=new Map();
    for(const row of rows){
      if(!core.inScope(row.path,this.settings))continue;
      for(const doc of [...row.relations.filter(r=>r.resolved).map(r=>({path:r.resolved,anchor:r.anchor||''})),...(row.tagDocuments||[])]){
        if(doc.path===row.path || !core.normalizePath(doc.path))continue;
        if(!links.has(doc.path)||(!links.get(doc.path).anchor&&doc.anchor))links.set(doc.path,doc);
      }
    }
    return [...links.values()].sort((a,b)=>shortPath(a.path).localeCompare(shortPath(b.path))||a.path.localeCompare(b.path));
  }
  async openDocument(path,anchor,from,width){
    const file=this.app.vault.getAbstractFileByPath(path);
    if(!file||this.disposed||file.path!==path){new Notice('This document is no longer available. Refresh the view.');return false;}
    try{
      if(await this.openBeside(file,anchor,from,width))return true;
      if(anchor)await this.app.workspace.openLinkText(path+'#'+anchor,path,true);
      else await this.app.workspace.getLeaf('tab').openFile(file);
      return true;
    }catch{new Notice('Could not open this document.');return false;}
  }
  async openBeside(file,anchor,from,width){
    const workspace=this.app.workspace;
    if(!from||typeof workspace.createLeafBySplit!=='function')return false;
    const existing=from.view?.sourcePreview;
    const reuse=existing&&workspace.getLeavesOfType('markdown').includes(existing);
    if(!reuse&&!(width>=820))return false;
    const leaf=reuse?existing:workspace.createLeafBySplit(from,'vertical');
    if(!leaf||leaf===from||typeof leaf.openFile!=='function')return false;
    if(from.view)from.view.sourcePreview=leaf;
    await leaf.openFile(file,anchor?{eState:{subpath:'#'+anchor}}:{});
    await workspace.revealLeaf(leaf);
    return true;
  }
  renderViews() {for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) if(leaf.view.mode!=='object'||!leaf.view.objectDispose)leaf.view.render();}
  async findView() {
    let leaf=this.app.workspace.getLeavesOfType(VIEW)[0];
    if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:VIEW,active:true});}
    return leaf;
  }
  async openView(mode, context) {
    const leaf=await this.findView();
    leaf.view.mode=mode;
    leaf.view.context=context||null;
    leaf.view.render();
    await this.app.workspace.revealLeaf(leaf);
  }
  async openTag(tag, relation = '') {
    const leaf=await this.findView();
    leaf.view.mode='captures';
    leaf.view.filters={...freshFilters(),tag,relation};leaf.view.showAll=false;leaf.view.context=null;leaf.view.render();leaf.view.contentEl.scrollTop=0;
    await this.app.workspace.revealLeaf(leaf);
  }
  async openQuickSearch() {
    const leaf=await this.findView();
    const view=leaf.view;if(view.getViewType?.()!==VIEW)return;view.mode='captures';view.filters=freshFilters();view.showAll=true;view.context=null;view.toolbarHidden=false;
    view.render();await this.app.workspace.revealLeaf(leaf);
    view.contentEl.querySelector?.('[aria-label="Filter text"]')?.focus();
  }
  openToday(){
    const file=this.app.workspace.getActiveFile?.();
    return this.openView('today',file?{path:file.path}:null);
  }
  mountReadingCardsV1(root,path,options={}) {decorateReadingCaptures(this,root,path,options);}
  mountObjectTabsV1(root,path,leaf,options={}) {return objectPanel(this,root,path,{...options,leaf});}
  mountTodayRelatedV1(root, path, leaf) {
    const mount=()=> {
      if(this.disposed){root.replaceChildren();element(root,'p','Enable Capture & Relate to show this overview.','fjg-cr-status');return;}
      this.renderTodayContent(root,path,leaf);
    };
    this.todayMounts.add(mount);mount();
    return ()=>{this.todayMounts.delete(mount);root.replaceChildren();};
  }
  renderTodayContent(root,path,leaf) {
    root.replaceChildren();root.classList.add('fjg-cr-today');
    element(root,'h3','Today & Related');
    const controls=element(root,'div',undefined,'fjg-cr-actions');
    button(controls,'Search captures',()=>this.openQuickSearch());
    button(controls,'Browse tags',()=>this.openTag(''));
    const planner=objectivePlugin(this.app);if(planner?.openWeeklyPlannerV1)button(controls,'Weekly plan',()=>planner.openWeeklyPlannerV1());
    const day=core.localDay();
    const {review,related}=core.todayRows(this.rows,day,path);
    const renderList=(label,rows,empty,onAll)=>{
      const group=element(root,'section',undefined,'fjg-cr-today-group');
      element(group,'h4',label);
      if(this.scopeCount===null){element(group,'p','Loading scoped captures…','fjg-cr-status');return;}
      if(!rows.length){element(group,'p',empty,'fjg-cr-status');return;}
      const list=element(group,'ul');
      for(const row of rows.slice(0,5)){
        const item=element(list,'li');
        const title=button(item,captureTitle(row)||'Open capture',()=>this.navigate(row,leaf,root.clientWidth));
        title.className='fjg-cr-today-result';title.title=row.uniqueId?'Open original bullet':'Open source note';
        element(item,'small',shortPath(row.path)+(row.fields.review&&label==='Review today'?' · '+row.fields.review:''));
      }
      if(rows.length>5)button(group,`View all ${rows.length}`,onAll);
    };
    renderList('Review today',review,'No captures scheduled for review today or earlier.',async()=>{
      const result=await this.findView();result.view.mode='captures';result.view.context=null;result.view.showAll=true;
      result.view.filters={...freshFilters(),reviewBy:'today'};result.view.render();
      await this.app.workspace.revealLeaf(result);
    });
    renderList(path?'Related to '+shortPath(path):'Related',related,path?'No scoped captures link to this note.':'Open Today & Related from a note to see its linked captures.',()=>this.openTag('',path));
  }
  actionSource(row, objectivePath) {
    if(!row.uniqueId || !row.id || /[\[\]|#\r\n]/.test(row.path))return null;
    const path=row.path,id=row.id, title=captureTitle(row,true).replace(/^\[[ xX]\]\s*/,'').slice(0,150).trim();
    if(!title)return null;
    return {sourcePath:path,blockId:id,title,validate:async()=>{
      const file=this.app.vault.getAbstractFileByPath(path);
      const valid=()=>!this.disposed&&file&&file.path===path&&this.app.vault.getAbstractFileByPath(path)===file&&core.inScope(path,this.settings);
      if(!valid())return false;
      const editors=this.sourceEditors(file);
      if(editors.length>1)return false;
      const text=editors.length===1?editors[0].getValue():await this.app.vault.cachedRead(file);
      const current=core.findOriginal(text,path,id);
      return !!(valid()&&current&&captureTitle(current,true).replace(/^\[[ xX]\]\s*/,'').slice(0,150).trim()===title&&current.relations.some(link=>link.target&&this.app.metadataCache.getFirstLinkpathDest(link.target,path)?.path===objectivePath));
    }};
  }
  objectiveCapturesV1(objectivePath) {
    const path=core.normalizePath(objectivePath);
    const objective=path.endsWith('.md') && this.app.vault.getAbstractFileByPath(path);
    if(this.disposed || path!==objectivePath || !objective) return {total:0,entries:[]};
    const hasLink = row=>row.relations.some(link=>link.target && this.app.metadataCache.getFirstLinkpathDest(link.target,row.path)?.path===path);
    const matches=this.rows.filter(row=>row.path!==path && core.inScope(row.path,this.settings) &&
      this.app.vault.getAbstractFileByPath(row.path) && hasLink(row));
    return {total:matches.length,entries:matches.slice(0,40).map(row=>({
      sourcePath:row.path,line:row.line+1,anchored:row.uniqueId,
      preview:captureTitle(row).slice(0,280),
      actionSource:this.actionSource(row,path),
      open:async()=>{
        const file=this.app.vault.getAbstractFileByPath(row.path);
        const valid=()=>!this.disposed && file && file.path===row.path && this.app.vault.getAbstractFileByPath(path)===objective &&
          this.app.vault.getAbstractFileByPath(row.path)===file && core.inScope(row.path,this.settings);
        if(!valid()) throw Error('This capture is no longer available. Reopen Related captures.');
        const editors=this.sourceEditors(file);
        if(editors.length>1)throw Error('This note is open for editing in multiple panes. Close one and try again.');
        const text=editors.length===1?editors[0].getValue():await this.app.vault.cachedRead(file);
        const current=core.parseNote(text,row.path,editors.length===1?null:listLines(this.app.metadataCache,file)).find(candidate=>
          row.uniqueId ? candidate.uniqueId && candidate.id===row.id : candidate.line===row.line && candidate.text===row.text);
        if(!valid() || !current || !hasLink(current)) throw Error('This capture or its objective link changed. Reopen Related captures.');
        if(!await this.navigate(current)) throw Error('Could not open the source note.');
      }
    }))};
  }
  sourceEditors(file){
    const views=this.app.workspace.getLeavesOfType('markdown');
    return [...new Set(views.filter(l=>l.view?.file===file && l.view.getMode?.()==='source' && l.view.editor).map(l=>l.view.editor))];
  }
  async createLinkedNote(row,title) {
    const clean=String(title||'').trim().replace(/\.md$/i,'').trim();
    if(!clean || clean.length>100 || clean.startsWith('.') || /[\\/:*?"<>|#^\[\]\r\n]/.test(clean)) throw Error('Enter a short note title without path or Markdown link characters.');
    if(!row.uniqueId || !/^[A-Za-z0-9-]+$/.test(row.id||'')) throw Error('The original needs a unique block link.');
    const file=this.app.vault.getAbstractFileByPath(row.path);
    const verify=()=>{if(!file || this.disposed || file.path!==row.path || this.app.vault.getAbstractFileByPath(row.path)!==file || !core.inScope(row.path,this.settings))throw Error('The source moved or is no longer in scope. Refresh and try again.');};
    verify();
    const editors=this.sourceEditors(file);
    if(editors.length>1)throw Error('The source is open for editing in more than one pane. Close the duplicate and try again.');
    const raw=editors.length===1?editors[0].getValue():await this.app.vault.cachedRead(file);
    verify();
    const currentEditors=this.sourceEditors(file);
    if(currentEditors.length!==editors.length || currentEditors[0]!==editors[0])throw Error('The source editor changed. Try again.');
    const current=core.parseNote(raw,row.path,editors.length?null:listLines(this.app.metadataCache,file)).find(x=>x.id===row.id && x.uniqueId);
    if(!current || current.text!==row.text)throw Error('The original bullet changed. Refresh before creating a note.');
    // For an open editor, an unsaved anchor might never reach disk. Require a durable source link.
    if(editors.length){
      const disk=await this.app.vault.cachedRead(file);
      verify();
      const open=this.sourceEditors(file);
      if(open.length!==1 || open[0]!==editors[0] || open[0].getValue()!==raw ||
          !core.parseNote(disk,row.path,listLines(this.app.metadataCache,file)).some(x=>x.id===row.id && x.uniqueId && x.text===row.text))
        throw Error('Save the original bullet first so its link works after reopening.');
    }
    const slash=row.path.lastIndexOf('/');
    const dest=(slash<0?'':row.path.slice(0,slash+1))+clean+'.md';
    if(this.app.vault.getAbstractFileByPath(dest))throw Error('A note already exists at this destination. Use a different name or link to it from the original.');
    const link=this.app.fileManager.generateMarkdownLink(file,dest,'#^'+row.id,'Original capture');
    // Vault.create refuses a concurrent name collision; never overwrites an existing file.
    const kinds=current.tags.filter(tag=>/^[A-Za-z0-9_-]+$/.test(tag));
    return this.app.vault.create(dest,`---\ncapture_kinds: ${JSON.stringify(kinds)}\n---\n\nSource: ${link}\n\n`);
  }
  async addInlineRelation(row,path){
    if(!row.uniqueId||!row.id||!core.inScope(row.path,this.settings)||!this.app.vault.getAbstractFileByPath(path))throw Error('The capture or relation is unavailable.');
    const file=this.app.vault.getAbstractFileByPath(row.path);
    const verify=()=>!this.disposed&&file&&file.path===row.path&&this.app.vault.getAbstractFileByPath(row.path)===file&&core.inScope(row.path,this.settings);
    const patch=text=>{
      if(!verify())throw Error('The source moved or is outside scope.');
      const found=core.findOriginal(text,row.path,row.id);
      if(!found||found.text!==row.text)throw Error('The source changed. Reopen the card.');
      if(found.relations.some(r=>this.app.metadataCache.getFirstLinkpathDest(r.target,row.path)?.path===path))return {text,found};
      const edit=core.captureEdit({text,line:found.line,tag:found.tags[0],extraRelations:[path],newId:found.id});
      return {...edit,found};
    };
    const editors=this.sourceEditors(file);
    if(editors.length>1)throw Error('Close the duplicate editor first.');
    let after;
    if(editors.length===1){
      const editor=editors[0],edit=patch(editor.getValue());after=edit.text;
      if(edit.changed)editor.replaceRange(edit.replacement,{line:edit.line,ch:0},{line:edit.line,ch:editor.getLine(edit.line).length});
      const live=this.app.workspace.getLeavesOfType('markdown').find(l=>l.view?.file===file&&l.view.editor===editor)?.view;
      if(edit.changed&&typeof live?.save==='function')await live.save(false);
    }else await this.app.vault.process(file,text=>{
      if(this.sourceEditors(file).length)throw Error('The source opened during editing. Try again.');
      const edit=patch(text);after=edit.text;return after;
    });
    const result=core.findOriginal(after,row.path,row.id);if(!result)throw Error('Could not resolve the edited capture.');
    this.scheduleRefresh();return resolveCaptureRelations(this,result);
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
  async navigate(row, from, width) {
    const file = this.app.vault.getAbstractFileByPath(row.path);
    if (this.disposed || !file || !core.inScope(row.path, this.settings)) {new Notice('Source changed; refresh the view.'); return false;}
    // Recheck anchor uniqueness immediately before navigating; stale rows never select an ambiguous ID.
    try {const editors=this.sourceEditors(file); const noteText=editors.length===1?editors[0].getValue():await this.app.vault.cachedRead(file);
      const rows = editors.length===1 ? [core.findOriginal(noteText,row.path,row.id)].filter(Boolean) : core.parseNote(noteText, row.path, listLines(this.app.metadataCache,file)); if (this.disposed || file.path!==row.path || !core.inScope(row.path,this.settings)) return false; const current = rows.find(r => r.id === row.id && r.uniqueId);
      if (row.uniqueId && current) {
        // A native block link opens Reading view at the anchor. In source
        // mode put the caret on the verified bullet as well, including an
        // already open editor whose on-disk snapshot may be behind.
        const live=editors.length===1?this.app.workspace.getLeavesOfType('markdown').find(l=>l.view?.file===file&&l.view.editor===editors[0]):null;
        if(live) await this.app.workspace.revealLeaf(live);
        else if(!await this.openBeside(file,'^'+row.id,from,width)) await this.app.workspace.openLinkText(`${row.path}#^${row.id}`, row.path, true);
        const view=(live||from?.view?.sourcePreview||this.app.workspace.getMostRecentLeaf?.())?.view;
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
        if(!await this.openBeside(file,'',from,width)) await this.app.workspace.getLeaf('tab').openFile(file);
      }
      return true;
    } catch {new Notice('Could not open the source note.');return false;}
  }
  onunload() {this.disposed = true; this.epoch++; clearTimeout(this.timer); this.rows = []; this.noteTags=[]; this.scopeCount=0; for(const mount of this.todayMounts)mount(); this.todayMounts.clear(); for(const mount of this.objectMounts)mount(); this.objectMounts.clear(); this.inlineOpen.clear(); this.app.workspace.detachLeavesOfType(VIEW);}
}
module.exports = CaptureRelatePlugin;
