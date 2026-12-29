'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {DEFAULT_FOLDER} = require('../core.cjs');
const PATH = `${DEFAULT_FOLDER}/Fictional.md`;
function harness(saved) {
  const callbacks = {}, reads = [], notices = [], opened = [], modals = [], settings = [], dom = [];
  class El {constructor(tag) {this.tag = tag; this.children = []; this.listeners = {}; this.classList = {add() {}};} appendChild(e) {this.children.push(e);} replaceChildren() {this.children = [];} setAttribute(k,v) {this[k] = v;} addEventListener(k,fn) {this.listeners[k] = fn;} }
  class Plugin {async loadData() {return saved;} async saveData(d) {this.saved = d;} registerView(t,f) {this.factory = f;} addSettingTab() {} addCommand(c) {(this.commands ||= []).push(c);} registerEvent(e) {(this.events ||= []).push(e);} registerMarkdownPostProcessor(fn) {this.processor = fn;} registerDomEvent(el,event,fn) {dom.push({el,event,fn});} }
  class Modal {constructor(app) {this.app = app; this.contentEl = new El('modal'); modals.push(this);} open() {this.onOpen();} close() {this.onClose();} }
  class ItemView {constructor(leaf) {this.leaf = leaf; this.contentEl = new El('view');} }
  class Setting {constructor() {settings.push(this);} setName(n) {this.name = n; return this;} setDesc() {return this;} control(fn) {const x = {addOption() {return this;}, setValue() {return this;}, onChange: f => {this.change = f; return x;}}; fn(x); return this;} addButton(fn) {fn({setButtonText(){return this;},onClick(){return this;}});return this;} addText(fn) {return this.control(fn);} addTextArea(fn) {return this.control(fn);} addDropdown(fn) {return this.control(fn);} addToggle(fn) {return this.control(fn);} }
  class MarkdownView {}
  const obsidian = {Plugin, Modal, ItemView, Setting, MarkdownView, PluginSettingTab: class {}, Notice: class {constructor(s) {notices.push(s);}}, MarkdownRenderChild: class {registerDomEvent(el,event,fn) {dom.push({el,event,fn});}}};
  const files = [{path: PATH}, {path: 'Private/Unrelated.md'}, {path: `${DEFAULT_FOLDER}/Sub/Excluded.md`}];
  const data = new Map([[PATH, '- Fictional fair #kind/event [[Garden#^fair]] ^unique']]);
  const leaves = [];
  const app = {vault: {getMarkdownFiles: () => files, cachedRead: async f => {reads.push(f.path); if (!data.has(f.path)) throw Error('Excluded file read'); return data.get(f.path);}, getAbstractFileByPath: p => files.find(f => f.path === p), on: (e,f) => {callbacks[e] = f; return e;}}, metadataCache: {getFirstLinkpathDest: t => t === 'Garden' ? {path: 'Garden.md'} : null, on: (e,f) => {callbacks[e] = f; return e;}}, workspace: {getLeavesOfType: () => leaves, getLeaf: () => ({openFile: async f => opened.push(f.path)}), openLinkText: async p => opened.push(p), detachLeavesOfType() {leaves.length = 0;}, getActiveViewOfType: () => app.active}};
  const context = {module: {exports: {}}, require: name => {assert.equal(name, 'obsidian'); return obsidian;}, setTimeout, clearTimeout, document: {createElement: t => new El(t)}, crypto: {randomUUID: () => 'mock-id'}};
  vm.runInNewContext(fs.readFileSync('main.js', 'utf8'), context);
  const plugin = new context.module.exports(); plugin.app = app;
  const start = async () => {await plugin.onload(); clearTimeout(plugin.timer); await plugin.refresh();};
  const capture = (initial='- Fictional plan') => {let text = initial, cursor = {line: 0, ch: 3}; const editor = {getValue: () => text, getCursor: () => cursor, lastLine: () => text.split('\n').length - 1, getLine: n => text.split('\n')[n], replaceRange: v => text = v}; const view = {file: files[0], editor}; app.active = view; plugin.commands.find(c => c.id === 'capture-bullet').editorCallback(editor, view); const modal = modals.at(-1); return {modal, submit: () => modal.contentEl.children.find(e => e.textContent === 'Save capture').listeners.click(), text: () => text, move: () => cursor = {line: 0, ch: 5}, edit: () => text += ' changed', view};};
  return {plugin, app, start, reads, files, data, callbacks, notices, opened, capture, settings, dom, leaves, modals};
}
test('bundle loads offline, registers commands/events, reads exact scope and resolves relations', async () => {
  const h = harness(); await h.start();
  assert.deepEqual(h.reads, [PATH]); assert.equal(h.plugin.rows.length, 1); assert.equal(h.plugin.rows[0].relations[0].resolved, 'Garden.md');
  assert.equal(h.plugin.commands.length, 10); assert.deepEqual(Object.keys(h.callbacks).sort(), ['create','delete','modify','rename','resolved']);
  h.plugin.onunload(); assert.equal(h.plugin.rows.length, 0);
});
test('stale asynchronous refresh cannot replace newer results or publish after unload', async () => {
  const h = harness(); await h.start(); let release;
  h.app.vault.cachedRead = () => new Promise(resolve => release = resolve);
  const old = h.plugin.refresh();
  h.plugin.settings.folders = []; await h.plugin.refresh(); release('- stale #kind/event'); await old;
  assert.equal(h.plugin.rows.length, 0);
  h.plugin.settings.folders = [DEFAULT_FOLDER]; const pending = h.plugin.refresh(); h.plugin.onunload(); release('- late #kind/event'); await pending; assert.equal(h.plugin.rows.length, 0);
});
test('source navigation rechecks duplicate anchors and handles unanchored rows', async () => {
  const h = harness(); await h.start(); const row = h.plugin.rows[0];
  await h.plugin.navigate(row); assert.equal(h.opened.pop(), `${PATH}#^unique`);
  h.data.set(PATH, '- Fictional fair #kind/event ^unique\nParagraph ^unique'); await h.plugin.navigate(row); assert.equal(h.opened.pop(), PATH);
  await h.plugin.navigate({...row, id: '', uniqueId: false}); assert.equal(h.opened.pop(), PATH); h.plugin.onunload();
});
test('capture submits once, preserves source and cancels editor/cursor/file changes', async () => {
  const h = harness(); await h.start();
  for (const change of ['move', 'edit', 'file']) {const c = h.capture(); h.settings.findLast(s => s.name === 'Kind').change('event'); if (change === 'file') h.app.active = {}; else c[change](); const before = c.text(); c.submit(); assert.equal(c.text(), before); assert.match(h.notices.at(-1), /Source or cursor changed/);}
  const c = h.capture(); h.settings.findLast(s => s.name === 'Kind').change('event'); const submit = c.modal.contentEl.children.find(e => e.textContent === 'Save capture').listeners.click; submit(); submit();
  assert.equal(c.text(), '- Fictional plan #kind/event ^fjg-mock-id'); h.plugin.onunload();
});
test('out-of-scope capture requires explicit exact-note consent; saved data contains no content', async () => {
  const h = harness({folders: [], notes: []}); await h.start(); assert.equal(h.reads.length, 0);
  const c = h.capture(); h.settings.findLast(s => s.name === 'Kind').change('event'); c.submit(); assert.match(h.notices.at(-1), /Include|include/); assert.equal(c.text(), '- Fictional plan');
  h.settings.findLast(s => s.name === 'Include this exact note in the index').change(true); c.submit(); await h.plugin.saves;
  assert.equal(h.plugin.saved.notes[0], PATH); assert.deepEqual(Object.keys(h.plugin.saved).sort(), ['folders', 'hideToolbar', 'notes']); h.plugin.onunload();
});
test('rename preserves exact-note consent and deletion refresh removes rows', async () => {
  const h = harness({folders: [], notes: [PATH]}); await h.start(); h.files[0].path = 'Moved/Fictional.md'; h.data.set(h.files[0].path, h.data.get(PATH)); h.callbacks.rename(h.files[0], PATH); clearTimeout(h.plugin.timer); await h.plugin.refresh();
  assert.equal(h.plugin.settings.notes[0], 'Moved/Fictional.md'); assert.equal(h.plugin.rows[0].path, 'Moved/Fictional.md');
  h.files.shift(); h.callbacks.delete(); clearTimeout(h.plugin.timer); await h.plugin.refresh(); assert.equal(h.plugin.rows.length, 0); h.plugin.onunload();
});
test('postprocessor touches only scoped native kind tags and registers cleanup-owned handlers', async () => {
  const h = harness(); await h.start(); const anchors = ['#kind/event', '#other', '#kind/event/nested'].map(href => ({getAttribute: () => href, replaceWith(chip){this.chip=chip;}}));
  h.plugin.processor({querySelectorAll: () => anchors}, {sourcePath: PATH});
  assert.equal(anchors[0].chip['data-fjg-kind'],'event'); assert.equal(anchors[1].chip,undefined);
  const excluded={getAttribute:()=> '#kind/event',replaceWith(){throw Error('Outside scope');}};
  h.plugin.processor({querySelectorAll: () => [excluded]}, {sourcePath:'Private/Unrelated.md'});
  anchors[0].chip.getAttribute = key=>anchors[0].chip[key];
  let opened=null; h.plugin.openTag=x=>opened=x;
  h.dom[0].fn({target:{closest:()=>anchors[0].chip},preventDefault(){},stopPropagation(){}});
  assert.equal(opened,'event'); h.plugin.onunload();
});
test('list/table views render with accessible filters and a recoverable hidden toolbar', async () => {
  const h = harness(); await h.start(); const view = h.plugin.factory({}); await view.onOpen();
  const walk = e => [e, ...e.children.flatMap(walk)];
  assert(!walk(view.contentEl).some(e=>e['aria-label']==='Relationship'));
  walk(view.contentEl).find(e=>e.textContent==='All captures').listeners.click();
  walk(view.contentEl).find(e=>e.textContent==='Show filters').listeners.click();
  assert(walk(view.contentEl).some(e => e['aria-label'] === 'Relationship'));
  view.layout = 'table'; view.renderResults(); assert(walk(view.contentEl).some(e => e.tag === 'table'));
  view.toolbarHidden = true; view.render(); assert(walk(view.contentEl).some(e => e.textContent === 'Show filters')); assert(!walk(view.contentEl).some(e => e['aria-label'] === 'Filter text')); h.plugin.onunload();
});
test('read errors are bounded and reported without retaining stale note content', async () => {
  const h = harness(); await h.start(); h.data.delete(PATH); await h.plugin.refresh();
  assert.equal(h.plugin.rows.length, 0); assert.equal(h.plugin.status, '1 scoped notes; 1 unreadable'); h.plugin.onunload();
});
test('metadata resolution never causes target note body reads', async () => {
  const h = harness(); await h.start(); assert.equal(h.plugin.rows[0].relations[0].resolved, 'Garden.md');
  assert(!h.reads.includes('Garden.md')); h.plugin.onunload();
});

test('closed file uses atomic processing, refuses an open-buffer race, and preserves unrelated text',async()=>{
 const h=harness();await h.start();
 const source=h.files[0];let s='Intro\n- Sample #kind/idea [status:: old] ^a\nLast';let processed=0;
 h.app.vault.process=async(f,fn)=>{assert.equal(f,source);s=fn(s);processed++};const row={path:source.path,id:'a',uniqueId:true,fields:{status:'old'}};
 await h.plugin.updateField(row,'status','old','new');assert.equal(s,'Intro\n- Sample #kind/idea [status:: new] ^a\nLast');assert.equal(processed,1);
 await assert.rejects(h.plugin.updateField(row,'status','old','lost'),/changed/);
 h.app.vault.process=async(f,fn)=>{h.leaves.push({view:{file:source,getMode:()=> 'source',editor:{}}});s=fn(s);};
 await assert.rejects(h.plugin.updateField(row,'status','new','lost'),/opened during/);assert.match(s,/status:: new/);
 h.plugin.onunload();
});
test('an open note changes only its current editor range; conflicting open panes refuse the edit',async()=>{
 const h=harness();await h.start();const file=h.files[0];
 const s='- Sample #kind/idea [status:: old] ^a';let range;
 h.app.vault.process=async()=>{throw Error('Unexpected disk write');};
 const editor={getValue:()=>s,replaceRange:(value,from,to)=>range={value,from,to}};
 h.leaves.push({view:{file,editor,getMode:()=> 'source'}});
 const row={path:file.path,id:'a',uniqueId:true,fields:{status:'old'}};
 await h.plugin.updateField(row,'status','old','new');assert.equal(range.value,'new');assert.equal(s.slice(range.from.ch,range.to.ch),'old');
 h.leaves.push({view:{file,editor:{},getMode:()=> 'source'}});
 await assert.rejects(h.plugin.updateField(row,'status','old','new'),/more than one pane/);
 h.plugin.onunload();
});

test('journal command adds the native kind and pin field without duplicating the bullet', async ()=>{
  const h=harness();await h.start();
  const c=h.capture();
  const command=h.plugin.commands.find(x=>x.id==='capture-journal');
  command.editorCallback(c.view.editor,c.view);
  h.modals.at(-1).contentEl.children.find(e=>e.textContent==='Save capture').listeners.click();
  assert.equal(c.text(),'- Fictional plan #kind/journal [pinned:: false] ^fjg-mock-id');
  const view=h.plugin.factory({});
  h.data.set(PATH,'- Field journal #kind/journal [date:: 2026-12-11] [pinned:: true] ^today\n- Historical journal #kind/journal [date:: 2025-12-11] ^earlier\n- Unrelated idea #kind/idea ^idea');
  await h.plugin.refresh(); await view.onOpen();
  const walk=e=>[e,...e.children.flatMap(walk)];
  walk(view.contentEl).find(e=>e.textContent==='Journal').listeners.click();
  let nodes=walk(view.contentEl);
  assert(nodes.some(e=>e.textContent==='Field journal')); assert(!nodes.some(e=>e.textContent==='Unrelated idea'));
  assert(nodes.some(e=>e.textContent==='Unpin'));
  nodes.find(e=>e.textContent==='Context'&&e.tag==='button').listeners.click();
  nodes=walk(view.contentEl);
  assert(nodes.some(e=>e.textContent==='On this day in earlier years'));
  assert(nodes.some(e=>e.textContent==='Historical journal' && e.tag==='span'));
  await nodes.find(e=>e.textContent==='Open original').listeners.click();
  assert.equal(h.opened.at(-1),PATH+'#^today');
  h.plugin.onunload();
});

test('linked note is explicit, non-overwriting, typed, and never writes the original', async ()=>{
  const h=harness();await h.start();
  const source=h.files[0],before=h.data.get(PATH),row=h.plugin.rows[0],writes=[];
  h.app.fileManager={generateMarkdownLink:(f,d,sub,alias)=>{assert.equal(f,source);return `[[${f.path}${sub}|${alias}]]`;}};
  h.app.vault.create=async(path,body)=>{writes.push({path,body});const file={path};h.files.push(file);return file;};
  await assert.rejects(h.plugin.createLinkedNote(row,'../outside'),/short note title/);
  await assert.rejects(h.plugin.createLinkedNote(row,'Fictional'),/already exists/);
  const file=await h.plugin.createLinkedNote(row,'Related notebook');
  assert.equal(file.path,`${DEFAULT_FOLDER}/Related notebook.md`);
  assert.match(writes[0].body,/capture_kinds: \["event"\]/);
  assert(writes[0].body.includes(PATH+'#^unique'));
  assert(!writes[0].body.includes('Fictional fair'));
  assert.equal(h.data.get(PATH),before);
  h.data.set(PATH,before.replace('Fictional fair','Changed bullet'));
  await assert.rejects(h.plugin.createLinkedNote(row,'Outdated result'),/changed/);
  assert.equal(writes.length,1);
  h.plugin.onunload();
});

test('recapture rejects explicitly requested changes to an existing date or pin', async ()=>{
  const h=harness();await h.start();
  const original='- Entry #kind/journal [date:: 2026-12-10] [pinned:: false] ^entry';
  const c=h.capture(original);
  h.settings.findLast(s=>s.name==='Kind').change('journal');
  h.settings.findLast(s=>s.name==='Entry date (optional)').change('2026-12-11');
  c.submit();
  assert.match(h.notices.at(-1),/Change it with Edit field/);
  assert.equal(c.text(),original);
  h.settings.findLast(s=>s.name==='Entry date (optional)').change('');
  h.settings.findLast(s=>s.name==='Pin in Journal').change(true);
  c.submit();
  assert.match(h.notices.at(-1),/Pin or Unpin/);
  assert.equal(c.text(),original);
  h.plugin.onunload();
});
test('unanchored context is visibly labeled as whole-note context', async ()=>{
  const h=harness();await h.start();
  h.data.set(PATH,'- Manual entry #kind/journal [[Garden]]');
  await h.plugin.refresh();
  const view=h.plugin.factory({});await view.onOpen();
  const walk=e=>[e,...e.children.flatMap(walk)];
  walk(view.contentEl).find(e=>e.textContent==='All captures').listeners.click();
  walk(view.contentEl).find(e=>e.textContent==='Note context').listeners.click();
  assert(walk(view.contentEl).some(e=>e.textContent===PATH+' · whole note'));
  h.plugin.onunload();
});

test('objective integration returns only scoped bullets resolved to the exact note and rechecks the live link', async ()=>{
  const h=harness();await h.start();
  const target={path:'Program A/Contact - Objective.md'},other={path:'Program B/Contact - Objective.md'};
  h.files.push(target,other);
  const original='- Good #kind/decision [[Exact|Contact]] [[Exact#Overview]] ^source\n- Other objective #kind/journal [[Wrong]] ^wrong\n- Unclassified [[Exact]]\n- Embed only #kind/idea ![[Exact]] ^embed';
  h.data.set(PATH,original);
  h.app.metadataCache.getFirstLinkpathDest=(text)=>text==='Exact'?target:text==='Wrong'?other:null;
  await h.plugin.refresh();h.reads.length=0;
  const related=h.plugin.objectiveCapturesV1(target.path);
  assert.equal(related.total,1);
  assert.equal(related.entries[0].sourcePath,PATH);
  assert.deepEqual(h.reads,[]);
  await related.entries[0].open();
  assert.equal(h.opened.pop(),PATH+'#^source');
  assert(h.reads.every(path=>path===PATH));
  h.data.set(PATH,original.replace('[[Exact|Contact]] [[Exact#Overview]]','[[Wrong]]'));
  await assert.rejects(related.entries[0].open(),/objective link changed/);
  h.plugin.settings.folders=[];h.reads.length=0;
  assert.equal(h.plugin.objectiveCapturesV1(target.path).total,0);
  await assert.rejects(related.entries[0].open(),/no longer available/);
  assert.deepEqual(h.reads,[]);
  h.plugin.onunload();
});

test('tag browser groups scoped captures, separates property-tagged notes and dedupes resolved PDFs',async()=>{
  const h=harness({folders:[DEFAULT_FOLDER,'Other'],notes:[]});
  const one=PATH, two='Other/Fictional.md', docs='Reference/Example.pdf';
  h.files.push({path:two});h.data.set(one,'- First question #kind/question ![[Example.pdf#page=4]] ^first');
  h.data.set(two,'- Second question #kind/question [PDF](Example.pdf)');
  const pos={start:{line:0}};
  h.app.metadataCache.getFileCache=f=>({listItems:[{position:pos}],frontmatter:f.path===two?{tags:['kind/Question','other']}:undefined,
    embeds:f.path===one?[{position:pos,link:'Example.pdf#page=4'}]:[],
    links:f.path===two?[{position:pos,link:'Example.pdf'}]:[]});
  h.app.metadataCache.getFirstLinkpathDest=t=>t==='Example.pdf'?{path:docs}:null;
  await h.start();
  assert.deepEqual(h.reads,[one,two]);assert.equal(h.plugin.objectiveCapturesV1(docs).total,0);
  const view=h.plugin.factory({}); await view.onOpen();
  const walk=e=>[e,...e.children.flatMap(walk)]; const nodes=()=>walk(view.contentEl);
  const search=nodes().find(e=>e['aria-label']==='Search tags');
  search.value='quest';search.listeners.input();assert(!nodes().some(e=>e['aria-label']==='Other, 1 match'));
  view.contentEl.scrollTop=41;
  nodes().find(e=>e['aria-label']==='Question, 3 matches').listeners.click();
  assert.equal(nodes().filter(e=>e.tag==='h5'&&e.textContent==='Fictional').length,2);
  assert(nodes().some(e=>e.textContent==='Tagged notes'));
  assert(nodes().some(e=>e.textContent==='Linked documents'));
  const doc=nodes().find(e=>e.className==='fjg-cr-result-title'&&e.textContent==='Example.pdf');
  assert.equal(doc.title,docs+'#page=4');
  assert.equal(nodes().filter(e=>e.className==='fjg-cr-result-title'&&e.textContent==='Example.pdf').length,1);
  await nodes().find(e=>e.tag==='button'&&e.textContent.startsWith('First question')).listeners.click();
  assert.equal(h.opened.at(-1),one+'#^first');
  await nodes().find(e=>e.tag==='button'&&e.textContent.startsWith('Second question')).listeners.click();
  assert.equal(h.opened.at(-1),two);
  assert(nodes().some(e=>e.textContent==='Linked documents'));
  nodes().find(e=>e['aria-label']==='Back to tags').listeners.click();
  assert.equal(nodes().find(e=>e['aria-label']==='Search tags').value,'quest');
  assert.equal(view.contentEl.scrollTop,41);
  h.plugin.onunload();
});
test('a wide result view reuses its adjacent source pane without replacing the tag view',async()=>{
  const h=harness(); await h.start(); const ws=h.app.workspace;
  const calls=[];const source={openFile:async(file,state)=>calls.push([file.path,state]),view:{file:h.files[0]}};
  const from={view:{}};let splits=0;
  ws.createLeafBySplit=(leaf,direction)=>{assert.equal(leaf,from);assert.equal(direction,'vertical');splits++;h.leaves.push(source);return source;};
  ws.revealLeaf=async leaf=>assert.equal(leaf,source);
  await h.plugin.openDocument(PATH,'^unique',from,900);
  await h.plugin.openDocument(PATH,'',from,450);
  assert.equal(splits,1);assert.equal(calls[0][1].eState.subpath,'#^unique');assert.equal(calls.length,2);
  h.plugin.onunload();
});

test('Today & Related shows due and linked captures without reading more files', async()=>{
  const h=harness();await h.start();
  h.data.set(PATH,'- Review referral form #kind/decision [review:: 2020-03-08] [[Garden]] ^review\n- Not yet #kind/question [review:: 2090-08-10] ^later');
  await h.plugin.refresh();const initialReads=h.reads.length;
  const view=h.plugin.factory({});view.mode='today';view.context={path:'Garden.md'};view.render();
  const walk=e=>[e,...e.children.flatMap(walk)];const labels=walk(view.contentEl).map(e=>e.textContent);
  assert(labels.includes('Tags'));assert(labels.includes('Review today'));assert(labels.includes('Related to Garden'));
  assert(!labels.includes('Not yet'));assert.equal(h.reads.length,initialReads);
  const root=new view.contentEl.constructor('div');const stop=h.plugin.mountTodayRelatedV1(root,'Garden.md',{});
  assert(root.children.length>0);stop();assert.equal(root.children.length,0);h.plugin.onunload();
});

test('saved views load and persist filter settings without capture content', async()=>{
  const h=harness({views:[{name:'Questions to review',filters:{tag:'question',reviewBy:'today',unknown:'secret'}},{name:'',filters:{tag:'reference'}}]});
  await h.start();await h.plugin.persist();
  assert.equal(h.plugin.saved.views.length,1);assert.equal(h.plugin.saved.views[0].filters.reviewBy,'today');
  assert.equal(h.plugin.saved.views[0].filters.unknown,undefined);h.plugin.onunload();
});
