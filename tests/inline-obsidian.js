(async()=>{
 if(app.vault.getName()!=='obsidian-books-test')throw Error('Fixture only');
 const plugin=app.plugins.getPlugin('fjg-capture-relate'),w=app.workspace;
 const folder='QA Tana Capture '+Date.now(),source=folder+'/Meeting.md',person=folder+'/Person QA.md';
 const wait=(ms=100)=>new Promise(r=>setTimeout(r,ms)),check=(v,m)=>{if(!v)throw Error(m)},until=async(f,m)=>{for(let i=0;i<60;i++){if(f())return;await wait()}throw Error(m)};
 const priorNotes=[...plugin.settings.notes];let leaf;
 try{
  await app.vault.createFolder(folder);
  const target=await app.vault.create(person,'# Synthetic person');
  const file=await app.vault.create(source,'Review the tracking sheet #decision');
  leaf=w.getLeaf('tab');await leaf.openFile(file,{state:{mode:'source',source:false}});await w.revealLeaf(leaf);let editor=leaf.view.editor;
  editor.setCursor({line:0,ch:editor.getLine(0).length});editor.focus();
  const query=s=>leaf.view.containerEl.querySelector(s);
  await until(()=>query('.fjg-cr-inline-widget summary'),'Inline widget did not render');
  query('.fjg-cr-inline-widget summary').click();await until(()=>query('.fjg-cr-inline-card'),'Inline card did not expand');
  const opt=query('.fjg-cr-inline-card input[type=checkbox]');check(opt,'Out-of-scope consent is missing');opt.click();
  const btn=()=>[...leaf.view.containerEl.querySelectorAll('.fjg-cr-inline-card button')].find(b=>b.textContent==='Save capture');
  btn().click();
  await until(()=>/\#kind\/decision \^fjg-/.test(editor.getValue()),'Classification did not save');
  await until(()=>query('.fjg-cr-inline-title'),'Captured card did not remain expanded');
  check(editor.getValue().startsWith('- Review the tracking sheet'),'Original prose not retained');
  const rel=query('.fjg-cr-relationship input');check(rel,'Relationship picker missing');rel.value='Person QA';rel.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>query('.fjg-cr-relationship-results button'),'No matching relation');
  query('.fjg-cr-relationship-results button').click();
  await until(()=>editor.getValue().includes('[['+person+']]'),'Exact relation not saved');
  await plugin.refresh();
  // Object tabs must render the same captured source row for this person.
  await plugin.openView('object',{path:person});
  const cr=w.getLeavesOfType('fjg-capture-relate-view')[0].view.contentEl;
  await until(()=>cr.querySelector('.fjg-cr-object-tabs'),'Object tabs not mounted');
  const tab=(name)=>[...cr.querySelectorAll('.fjg-cr-object-tabs button')].find(b=>b.textContent.startsWith(name));
  tab('Decisions').click();await until(()=>cr.innerText.includes('Review the tracking sheet'),'Decision missing from person object tab');
  check(await app.vault.cachedRead(file).then(s=>s.includes('Review the tracking sheet')),'Source note lost');
  tab('Connections').click();await until(()=>cr.innerText.includes('Review the tracking sheet'),'Connection absent');
  return 'PASS native inline shorthand, opt-in, no copied prose, exact linked note and tabbed object view.';
 }finally{
  if(leaf)leaf.detach();
  for(const l of w.getLeavesOfType('fjg-capture-relate-view'))l.detach();
  plugin.settings.notes=priorNotes;await plugin.persist();
  const f=app.vault.getAbstractFileByPath(folder);if(f)await app.vault.trash(f,true);await plugin.refresh();
 }
})().catch(e=>'FAIL '+e.stack)
