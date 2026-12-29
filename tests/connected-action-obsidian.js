// Isolated fixture: capture -> canonical OM action -> person agenda -> weekly plan -> VCC connections.
(async()=>{
 const {vault,workspace:w}=app;if(vault.getName()!=='obsidian-books-test')throw Error('Fixture only');
 const cr=app.plugins.getPlugin('fjg-capture-relate'),om=app.plugins.getPlugin('fjg-task-manager'),svc=om.workspaceService,vcc=app.plugins.getPlugin('vault-control-center'),agenda=app.plugins.getPlugin('agenda-capture');
 const stamp=Date.now().toString(),area='03 Areas/ICOR QA '+stamp,name='ICOR QA Person '+stamp,folder='05 People/Agenda Items',personPath='05 People/'+name+'.md',agendaPath=folder+'/'+name+'.md',rosterPath=folder+'/_roster.json';
 const priorNotes=[...cr.settings.notes],made=[],delay=(ms=100)=>new Promise(r=>setTimeout(r,ms)),check=(ok,m)=>{if(!ok)throw Error(m)},until=async(f,m)=>{for(let i=0;i<90;i++){const v=f();if(v)return v;await delay()}throw Error(m)};
 const ensure=async path=>{let p='';for(const part of path.split('/')){p=p?p+'/'+part:part;if(!vault.getAbstractFileByPath(p)){await vault.createFolder(p);made.push(p)}}};
 let roster,originalRoster=null,person,agendaFile,noteLeaf,vccLeaf,plannerLeaf,agendaLeaf,sourceFile;
 const button=(root,t)=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
 const set=(root,label,val)=>{const el=root.querySelector('[aria-label="'+label+'"]');check(el,'Missing '+label);el.value=val;el.dispatchEvent(new Event('change',{bubbles:true}));return el;};
 const day=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
 try{
  await ensure(area);await ensure(folder);
  person=await vault.create(personPath,'# '+name);agendaFile=await vault.create(agendaPath,'# Synthetic agenda\n- [ ] Fixture topic');
  roster=vault.getFileByPath(rosterPath);originalRoster=roster?await vault.read(roster):null;
  const data=originalRoster?JSON.parse(originalRoster):{members:[]};
  const next=JSON.stringify({...data,members:[...(data.members||[]),name]});
  if(roster)await vault.modify(roster,next);else roster=await vault.create(rosterPath,next);
  await svc.refresh();check(svc.peopleNames().includes(name),'Roster missing person');
  const objective=await svc.createTask({title:'ICOR Fixture Objective '+stamp,status:'do-soon',destination:area,details:'Synthetic objective'});
  const sourcePath=area+'/Meeting '+stamp+'.md',title='Review tracking sheet '+stamp;
  sourceFile=await vault.create(sourcePath,title+' #action');
  noteLeaf=w.getLeaf('tab');await noteLeaf.openFile(sourceFile,{state:{mode:'source',source:false}});await w.revealLeaf(noteLeaf);
  const e=noteLeaf.view.editor,root=()=>noteLeaf.view.containerEl,query=s=>root().querySelector(s);
  e.setCursor({line:0,ch:e.getLine(0).length});e.focus();
  await until(()=>query('.fjg-cr-inline-widget summary'),'Inline widget missing');query('.fjg-cr-inline-widget summary').click();
  await until(()=>query('.fjg-cr-relationship input'),'Capture draft missing');
  const input=query('.fjg-cr-relationship input');input.value='ICOR Fixture Objective '+stamp;input.dispatchEvent(new Event('input',{bubbles:true}));
  const objectiveButton=await until(()=>[...query('.fjg-cr-relationship-results').querySelectorAll('button')].find(b=>b.title===objective.taskFile.path),'Objective relation missing');
  objectiveButton.click();query('.fjg-cr-inline-card input[type=checkbox]').click();
  button(root(),'Save capture').click();
  await until(()=>e.getValue().includes('#kind/action')&&e.getValue().includes(objective.taskFile.path),'Original was not classified and related');
  // Index resolution may lag the editor; wait for anchored card to show canonical fields.
  await until(()=>query('[aria-label="Action title"]'),'Canonical action fields unavailable: '+root().innerText.slice(-500));
  const original=e.getValue(),id=objective.record.task_id,source=()=>svc.getById(id).record.subtasks;
  set(root(),'When to work on it',day(0));set(root(),'Deadline',day(10));set(root(),'Estimated minutes','30');set(root(),'Assign person',name);
  button(root(),'Save action').click();
  const saved=await until(()=>source().find(a=>a.title===title),'Action did not save to Objective Manager');
  check(saved.scheduled_for===day(0)&&saved.due===day(10)&&saved.estimated_minutes===30&&saved.people.includes(name),'Canonical fields incorrect: '+JSON.stringify(saved));
  check(e.getValue()===original&&source().length===1,'Original was copied/changed or action duplicated');
  check(saved.notes.includes(sourcePath+'#^'),'Canonical action missing exact source link');
  await until(()=>button(root(),'Save action changes'),'Existing action was not found inline');
  set(root(),'Estimated minutes','45');button(root(),'Save action changes').click();
  await until(()=>source().length===1&&source()[0].estimated_minutes===45,'Inline update did not preserve same action');
  // Link the person as knowledge context too, independently of assigning the action.
  await until(()=>query('.fjg-cr-inline-card .fjg-cr-relationship input'),'Relationship picker not available after save');
  const relation=query('.fjg-cr-inline-card .fjg-cr-relationship input');relation.value=name;relation.dispatchEvent(new Event('input',{bubbles:true}));
  const linkPerson=await until(()=>[...query('.fjg-cr-relationship-results').querySelectorAll('button')].find(b=>b.title===personPath),'Person relation absent');
  linkPerson.click();await until(()=>e.getValue().includes(personPath),'Person relation not added');
  await cr.refresh();
  // Person object view retrieves open assigned action; Agenda Center uses same assignment.
  await cr.openView('object',{path:personPath});const objectLeaf=w.getLeavesOfType('fjg-capture-relate-view')[0],objectRoot=()=>objectLeaf.view.contentEl;
  await until(()=>objectRoot().querySelector('.fjg-cr-object-tabs'),'Object tabs missing');
  const actionTab=[...objectRoot().querySelectorAll('.fjg-cr-object-tabs button')].find(b=>b.textContent.startsWith('Actions'));actionTab.click();
  await until(()=>objectRoot().innerText.includes(title),'Assigned action not in person Object view');
  await agenda.activateDashboard();agendaLeaf=w.getLeavesOfType('fjg-agenda-dashboard')[0];await agendaLeaf.view.refresh(true);
  check(agendaLeaf.view.agendas.find(a=>a.name===name)?.tasks.some(t=>t.actionId===saved.id),'Assigned action missing on agenda');
  await om.openWeeklyPlannerV1();plannerLeaf=w.getLeavesOfType('fjg-objective-weekly-planner')[0];
  let card=await until(()=>[...plannerLeaf.view.contentEl.querySelectorAll('.fjg-planner-card')].find(c=>c.textContent.includes(title)),'Planner card missing');
  const when=card.querySelector('input[type=date]');when.value=day(2);when.dispatchEvent(new Event('change',{bubbles:true}));
  await until(()=>source()[0].scheduled_for===day(2),'Planner reschedule failed');
  check(source()[0].due===day(10)&&source()[0].id===saved.id&&source()[0].estimated_minutes===45,'Planner changed deadline/identity/estimate');
  // VCC note reader + tabbed connections without opening another native file tab.
  await vcc.openDashboard();vccLeaf=w.getLeavesOfType('fjg-vault-control-center')[0];
  await vcc.companionBridge.previewFromNavigator(vccLeaf,person);
  let preview=()=>vccLeaf.view.previewPaneEl;
  const conn=await until(()=>preview()?.querySelector('.fjg-vcc-preview-connections'),'VCC Connections toggle missing');
  const leavesBefore=w.getLeavesOfType('markdown').length;conn.click();
  await until(()=>preview().querySelector('.fjg-cr-object-tabs'),'VCC connected object tabs missing');
  let tab=[...preview().querySelectorAll('.fjg-cr-object-tabs button')].find(b=>b.textContent.startsWith('Actions'));tab.click();
  await until(()=>preview().innerText.includes(title),'VCC person actions absent');
  check(w.getLeavesOfType('markdown').length===leavesBefore,'VCC opened another native file tab');
  const objectTabs=()=>preview().querySelector('.fjg-cr-object-tabs');
  tab=[...objectTabs().querySelectorAll('button')].find(b=>b.textContent.startsWith('Connections'));tab.click();
  const sourceLink=await until(()=>[...preview().querySelectorAll('.fjg-cr-object-row>button')].find(b=>b.textContent.includes(title)),'Person capture source not in Connections');
  // Test narrow Duo-width presentation before opening source.
  const vroot=vccLeaf.view.rootEl,oldWidth=vroot.style.width,wasMobile=document.body.classList.contains('is-mobile');
  try{for(const width of [1050,740,390,320]){
    document.body.classList.toggle('is-mobile',width<1050);vroot.style.width=width+'px';await delay(100);
    const panel=preview().querySelector('.fjg-vcc-connected-object'),nav=objectTabs();
    check(panel.scrollWidth<=panel.clientWidth+2,'Object panel overflows '+width);
    check(nav.scrollWidth>=nav.clientWidth&&nav.clientWidth>80,'Tab strip clipped '+width);
  }}finally{vroot.style.width=oldWidth;document.body.classList.toggle('is-mobile',wasMobile);}
  button(preview(),'Note').click();await until(()=>!preview().querySelector('.fjg-vcc-preview-body').hidden,'Note did not return');
  preview().querySelector('.fjg-vcc-preview-connections').click();
  await until(()=>sourceLink.isConnected,'Source link lost after Note toggle');sourceLink.click();
  await until(()=>vccLeaf.view.activePreviewFile?.path===sourcePath,'Original did not open inside VCC');
  check(w.getLeavesOfType('markdown').length===leavesBefore,'Source link opened another native tab');
  await delay(400);const marked=preview().querySelector('[data-fjg-cr-block-id]');check(marked,'VCC reader did not decorate the source anchor '+JSON.stringify({lis:[...preview().querySelectorAll('li')].map(x=>[x.textContent,x.innerHTML.slice(0,600)]),rows:cr.rows.filter(x=>x.path===sourcePath),body:preview().querySelector('.fjg-vcc-preview-body')?.className}));
  check(marked.classList.contains('fjg-vcc-connected-anchor'),'VCC did not highlight exact linked source line');
  
  return 'PASS inline action create/edit exact source, People + Agenda, 45-min estimate, planner When reschedule without changing Due, VCC same reader note/object connections.';
 }finally{
  noteLeaf?.detach();plannerLeaf?.detach();if(vccLeaf)await vccLeaf.view.closePreview({restoreFocus:false});
  for(const l of w.getLeavesOfType('fjg-capture-relate-view'))l.detach();
  cr.settings.notes=priorNotes;await cr.persist();
  if(roster&&vault.getAbstractFileByPath(rosterPath)===roster){if(originalRoster===null)await vault.trash(roster,true);else await vault.modify(roster,originalRoster);}
  for(const file of [person,agendaFile])if(file&&vault.getAbstractFileByPath(file.path)===file)await vault.trash(file,true);
  const f=vault.getFolderByPath(area);if(f)await vault.trash(f,true);
  await svc.refresh();await cr.refresh();agenda.refreshDashboard();
 }
})().catch(e=>'FAIL '+e.stack)
