// Inline capture and connected-object UI. Runtime loaded after plugin class definitions.
const uiKinds=[['action','Action'],['decision','Decision'],['question','Question'],['reference','Reference'],['journal','Journal'],['topic','Topic'],['meeting','Meeting']];
const uiKindLabel=id=>uiKinds.find(([key])=>key===id)?.[1]||prettyTag(id);
const actionStatuses=[['inbox','Inbox'],['do-first','Do First'],['do-soon','Do Soon'],['ongoing','Ongoing'],['delegate','Delegated'],['waiting','Waiting'],['on-hold','On Hold'],['completed','Completed']];
const nativeOpen=(plugin,row,options={})=>options.openSource ? options.openSource(row.path,row.uniqueId?'^'+row.id:'') : plugin.navigate(row,options.leaf,options.root?.clientWidth);
function resolveCaptureRelations(plugin,row){
  for(const rel of row.relations)rel.resolved=rel.target?plugin.app.metadataCache.getFirstLinkpathDest(rel.target,row.path)?.path||'':row.path;
  return row;
}
function relationshipInput(plugin,root,selected,placeholder='@ Link note, person, program or objective'){
  const wrap=element(root,'div',undefined,'fjg-cr-relationship');
  const input=element(wrap,'input');input.type='search';input.placeholder=placeholder;input.setAttribute('aria-label',placeholder);
  const list=element(wrap,'div',undefined,'fjg-cr-relationship-results');
  input.addEventListener('input',()=>{
    list.replaceChildren();
    for(const f of core.relationshipMatches(plugin.app.vault.getMarkdownFiles(),input.value)){
      const b=button(list,shortPath(f.path),()=>{input.value='';list.replaceChildren();selected(f.path);});
      b.title=f.path; element(b,'small',f.path);
    }
  });
  return input;
}
function makeField(root,label,type,value='',choices){
  const field=element(root,'label',undefined,'fjg-cr-inline-field');element(field,'span',label);
  const input=element(field,choices?'select':'input');
  if(choices){for(const [v,name] of choices){const o=element(input,'option',name);o.value=v;}}
  else input.type=type;
  input.value=value||'';input.setAttribute('aria-label',label);
  return input;
}
function renderCanonicalAction(plugin,root,row,options){
  const bridge=objectivePlugin(plugin.app);
  const group=element(root,'section',undefined,'fjg-cr-action-card');
  const status=element(group,'p','Select a linked objective to create or edit its action.','fjg-cr-status');
  const objectivePaths=[...new Set(row.relations.map(rel=>rel.resolved).filter(path=>{const file=plugin.app.vault.getAbstractFileByPath(path);return file&&bridge?.resolveVoiceObjective?.(file);}))];
  if(!objectivePaths.length){status.textContent='Link an existing objective using @ before creating an action.';return;}
  const select=makeField(group,'Parent objective','',objectivePaths[0],objectivePaths.map(p=>[p,shortPath(p)]));
  const form=element(group,'div');let request=0;
  async function load(){
    const current=++request,path=select.value;form.replaceChildren();
    const source=plugin.actionSource(row,path);
    if(!source){status.textContent='Anchor this capture first.';return;}
    if(typeof bridge?.captureActionV2!=='function'||typeof bridge?.saveCaptureActionV2!=='function'){
      status.textContent='Update Objective Manager to edit inline. You can still review a draft.';
      if(bridge?.createActionFromCaptureV1)button(form,'Create action from capture',()=>void bridge.createActionFromCaptureV1(path,source).catch(e=>new Notice(e.message)));
      return;
    }
    let existing;
    try{existing=await bridge.captureActionV2(path,source);}catch(error){if(current===request)status.textContent=error.message;return;}
    if(current!==request||!group.isConnected)return;
    status.textContent=existing?'Editing the actual Objective Manager action.':'Draft only until you save the action.';
    const fields=element(form,'div',undefined,'fjg-cr-inline-fields');
    const title=makeField(fields,'Action title','text',existing?.title||source.title);
    const statuses=[...actionStatuses];if(existing?.status&&!statuses.some(([id])=>id===existing.status))statuses.push([existing.status,existing.status]);
    const state=makeField(fields,'Status','',existing?.status||'do-soon',statuses);
    const when=makeField(fields,'When to work on it','date',existing?.when);
    const due=makeField(fields,'Deadline','date',existing?.due);
    const minutes=makeField(fields,'Estimated minutes','number',existing?.minutes==null?'':String(existing.minutes));minutes.min='1';minutes.max='1440';minutes.step='1';
    let who=[...(existing?.people||[])];
    // The canonical roster picker supplies selectable names, never inferred assignments.
    const peopleBox=element(form,'div',undefined,'fjg-cr-assignees');
    element(peopleBox,'strong','People');
    const chips=element(peopleBox,'div',undefined,'fjg-cr-actions');
    const paint=()=>{chips.replaceChildren();for(const name of who)button(chips,name+' ×',()=>{who=who.filter(p=>p!==name);paint();});};paint();
    const roster=bridge.capturePeopleV1?.()||bridge.workspaceService?.peopleNames?.()||[];
    const names=Array.isArray(roster)?roster.filter(x=>typeof x==='string'):[];
    const person=makeField(peopleBox,'Assign person','', '',[['','Select person…'],...names.map(x=>[x,x])]);
    person.addEventListener('change',()=>{if(person.value&&!who.includes(person.value)){who.push(person.value);paint();}person.value='';});
    if(!names.length)element(peopleBox,'p','Use Objective Manager’s People picker if the roster is unavailable.','fjg-cr-status');
    const err=element(form,'p','','fjg-cr-status');err.setAttribute('role','status');
    const save=button(form,existing?'Save action changes':'Save action',async()=>{
      save.disabled=true;err.textContent='';
      try{
        if(!title.value.trim())throw Error('Enter an action title.');
        if(minutes.value&&!minutes.checkValidity())throw Error('Enter estimated minutes between 1 and 1440, or leave blank.');
        let result=await bridge.saveCaptureActionV2(path,source,{title:title.value.trim(),status:state.value,when:when.value,due:due.value,people:who,minutes:minutes.value?Number(minutes.value):null},existing||null);
        status.textContent='Saved to Objective Manager.';existing=result;await load();
        plugin.scheduleRefresh();new Notice('Action saved. Original bullet retained.');
      }catch(e){err.textContent=String(e.message||e);save.disabled=false;}
    });
    if(existing&&bridge.openCaptureActionV1)button(form,'Open action details',()=>bridge.openCaptureActionV1(existing.taskId,existing.actionId));
  }
  select.addEventListener('change',()=>void load());void load();
}
function renderInlineExisting(plugin,root,row,options={}){
  resolveCaptureRelations(plugin,row);
  root.replaceChildren();root.classList.add('fjg-cr-inline-card','fjg-cr');
  const kinds=row.tags.map(uiKindLabel).join(' · ');
  element(root,'strong',kinds+' · '+(captureTitle(row,true)||'Capture'),'fjg-cr-inline-title');
  const relations=element(root,'div',undefined,'fjg-cr-actions');
  for(const rel of row.relations.filter(r=>r.resolved)){
    button(relations,shortPath(rel.resolved),()=>options.openSource?options.openSource(rel.resolved,rel.anchor):plugin.openDocument(rel.resolved,rel.anchor,options.leaf,root.clientWidth)).title=rel.resolved;
  }
  relationshipInput(plugin,root,async path=>{
    try{const current=await plugin.addInlineRelation(row,path);renderInlineExisting(plugin,root,current,options);}
    catch(e){new Notice(e.message);}
  });
  const details=element(root,'div',undefined,'fjg-cr-inline-fields');
  for(const [field,value] of Object.entries(row.fields)){
    const input=makeField(details,field,field==='review'||field==='date'?'date':'text',value);
    button(details,'Save '+field,async()=>{try{await plugin.updateField(row,field,value,input.value);new Notice('Field saved to original.');}catch(e){new Notice(e.message);}});
  }
  if(row.tags.includes('action'))renderCanonicalAction(plugin,root,row,options);
  button(root,'Connections',()=>options.openConnections?options.openConnections():plugin.openView('object',{path:row.path}));
  if(options.openSource)button(root,'Open source',()=>nativeOpen(plugin,row,options));
}
function renderInlineDraft(plugin,root,info,editor,line,draft){
  root.classList.add('fjg-cr-inline-card','fjg-cr');
  root.replaceChildren();
  const chosen=makeField(root,'Capture type','',draft.kind,uiKinds);
  let links=[];
  const relationList=element(root,'div',undefined,'fjg-cr-actions');
  relationshipInput(plugin,root,path=>{
    if(links.includes(path))return;links.push(path);
    const b=button(relationList,shortPath(path)+' ×',()=>{links=links.filter(x=>x!==path);b.remove();});
  });
  const review=makeField(root,'Review date (optional)','date','');
  let optIn=null;
  if(!core.inScope(info.file.path,plugin.settings)){
    const label=element(root,'label',' Include this exact note in Capture & Relate');
    optIn=element(label,'input');optIn.type='checkbox';
  }
  const error=element(root,'p','','fjg-cr-status');error.setAttribute('role','status');
  const save=button(root,'Save capture',async()=>{
    if(save.disabled)return;
    try{
      const file=info.file,path=file?.path,text=editor.getValue();
      if(!path||plugin.app.vault.getAbstractFileByPath(path)!==file || editor.getLine(line)!==draft.raw)throw Error('The source line changed. Reopen the capture.');
      if(!core.inScope(path,plugin.settings)&&!optIn?.checked)throw Error('Choose to include this exact note before saving.');
      if(review.value&&!core.validDate(review.value))throw Error('Choose a valid review date.');
      const edit=core.inlineCaptureEdit({text,line,kind:chosen.value,relations:links,fields:{review:review.value},newId:'fjg-'+globalThis.crypto.randomUUID()});
      save.disabled=true;
      if(!core.inScope(path,plugin.settings)){plugin.settings.notes.push(path);await plugin.persist();}
      // Recheck before a write following persistence.
      if(info.file!==file||editor.getValue()!==text)throw Error('The source changed. Reopen the capture.');
      plugin.inlineOpen.add(path+'#'+edit.id);
      editor.replaceRange(edit.replacement,{line,ch:0},{line,ch:editor.getLine(line).length});
      if(typeof info.save==='function')await info.save(false);
      plugin.scheduleRefresh();new Notice('Capture saved at its original location.');
    }catch(e){error.textContent=String(e.message||e);save.disabled=false;}
  });
}
function registerInlineEditor(plugin){
  if(typeof plugin.registerEditorExtension!=='function'||!editorInfoField)return;
  try{
    const {StateField}=require('@codemirror/state'),{Decoration,EditorView,WidgetType}=require('@codemirror/view');
    class InlineWidget extends WidgetType{
      constructor(path,line,draft){super();this.path=path;this.line=line;this.draft=draft;}
      eq(other){return this.path===other.path&&this.line===other.line&&this.draft.raw===other.draft.raw;}
      toDOM(view){
        const div=view.dom.ownerDocument.createElement('div');div.className='fjg-cr-inline-widget';
        div.setAttribute('data-ignore-swipe','true');
        const info=view.state.field(editorInfoField,false),editor=info?.editor;
        if(!info?.file||!editor||info.file.path!==this.path)return div;
        const current=this.draft.row;
        const key=current?.id?this.path+'#'+current.id:this.path+':'+this.line;
        const summary=element(div,'details',undefined,'fjg-cr-inline-details');
        const head=element(summary,'summary',(this.draft.shorthand?'Classify as ':'Capture · ')+uiKindLabel(this.draft.kind));
        head.setAttribute('aria-label',head.textContent);
        const body=element(summary,'div');
        const populate=()=>{
          if(!summary.open)return;
          const txt=editor.getValue(),fresh=core.inlineDraft(txt,this.line);
          if(!fresh||fresh.raw!==this.draft.raw){body.textContent='Source changed. Move the cursor to reopen the capture.';return;}
          if(!fresh.shorthand&&fresh.row?.uniqueId&&core.inScope(this.path,plugin.settings))
            renderInlineExisting(plugin,body,{...fresh.row,path:this.path});
          else renderInlineDraft(plugin,body,info,editor,this.line,fresh);
        };
        summary.open=plugin.inlineOpen.has(key);
        if(summary.open)populate();
        summary.addEventListener('toggle',()=>{if(summary.open){plugin.inlineOpen.add(key);populate();}else plugin.inlineOpen.delete(key);});
        return div;
      }
      ignoreEvent(){return true;}
      get estimatedHeight(){return 36;}
    }
    const decorations=state=>{
      const info=state.field(editorInfoField,false);if(!info?.file||!info.editor)return Decoration.none;
      const text=state.doc.toString(),line=state.doc.lineAt(state.selection.main.head),draft=core.inlineDraft(text,line.number-1);
      if(!draft)return Decoration.none;
      return Decoration.set([Decoration.widget({widget:new InlineWidget(info.file.path,line.number-1,draft),block:true,side:1}).range(line.to)]);
    };
    plugin.registerEditorExtension(StateField.define({create:decorations,update:(value,tr)=>tr.docChanged||tr.selection?decorations(tr.state):value,provide:field=>EditorView.decorations.from(field)}));
  }catch(error){console.warn('FJG Capture & Relate: inline editor unavailable',error);}
}
function registerMentionSuggest(plugin){
  if(!EditorSuggest||!plugin.registerEditorSuggest)return;
  class MentionSuggest extends EditorSuggest{
    constructor(app){super(app);this.limit=12;}
    onTrigger(cursor,editor,file){
      if(!file)return null;
      const line=editor.getLine(cursor.line).slice(0,cursor.ch),match=line.match(/(?:^|\s)@([^@\[\]\n]{0,60})$/);
      if(!match||!match[1].trim()||/\x60|%%|<!--/.test(line)||core.visibleLines(editor.getValue())[cursor.line]!==editor.getLine(cursor.line))return null;
      return {start:{line:cursor.line,ch:cursor.ch-match[1].length-1},end:cursor,query:match[1]};
    }
    getSuggestions(ctx){return core.relationshipMatches(plugin.app.vault.getMarkdownFiles(),ctx.query);}
    renderSuggestion(file,el){element(el,'strong',shortPath(file.path));element(el,'small',file.path,'fjg-cr-status');}
    selectSuggestion(file){
      const ctx=this.context;if(!ctx||plugin.app.vault.getAbstractFileByPath(file.path)!==file)return;
      const existing=ctx.editor.getRange(ctx.start,ctx.end);
      if(existing!=='@'+ctx.query)return;
      const link=plugin.app.fileManager.generateMarkdownLink(file,ctx.file.path);
      ctx.editor.replaceRange(link,ctx.start,ctx.end);
    }
  }
  plugin.mentionSuggest=new MentionSuggest(plugin.app);plugin.registerEditorSuggest(plugin.mentionSuggest);
}

function agendaObjectPath(plugin,path){
  const agenda=plugin.app.plugins?.getPlugin?.('agenda-capture');
  const base=agenda?.settings?.vaultSubfolder;
  if(typeof base!=='string'||!path.startsWith('05 People/')||!path.endsWith('.md'))return '';
  const candidate=base+'/'+shortPath(path)+'.md';
  return plugin.app.vault.getAbstractFileByPath(candidate)?.path===candidate?candidate:'';
}
/** One object, multiple views of the same scoped capture and canonical records. */
function objectPanel(plugin,root,path,options={}){
  root.classList.add('fjg-cr','fjg-cr-object');
  let selected=options.includeNote===false?'connections':'overview',epoch=0,component=null,disposed=false;
  const openDoc=(p,a='')=>options.openSource?options.openSource(p,a):plugin.openDocument(p,a,options.leaf,root.clientWidth);
  const disposeRender=()=>{if(component){component.unload();component=null;}};
  const previewDocument=async(parent,p,version)=>{
    const file=plugin.app.vault.getAbstractFileByPath(p);
    if(!file||file.path!==p){element(parent,'p','The note is no longer available.');return;}
    try{
      const raw=await plugin.app.vault.cachedRead(file);
      if(disposed||version!==epoch||!parent.isConnected)return;
      if(MarkdownRenderer?.render&&Component){
        component=new Component();component.load();
        const note=element(parent,'div',undefined,'markdown-rendered fjg-cr-object-note');
        note.addEventListener('click',event=>{
          const link=event.target?.closest?.('a.internal-link');if(!link)return;
          const target=link.getAttribute('data-href')||link.getAttribute('href')||'';
          const [name,...parts]=target.split('#');
          const f=plugin.app.metadataCache.getFirstLinkpathDest(name,p);
          if(f){event.preventDefault();event.stopPropagation();openDoc(f.path,parts.join('#'));}
        });
        await MarkdownRenderer.render(plugin.app,raw,note,p,component);
      }else element(parent,'pre',raw);
    }catch(error){if(version===epoch)element(parent,'p','Could not load the note.');}
  };
  const render=async()=>{
    disposeRender();const version=++epoch;
    if(disposed)return;
    root.replaceChildren();
    if(plugin.disposed){element(root,'p','Enable Capture & Relate to view connections.');return;}
    const file=plugin.app.vault.getAbstractFileByPath(path);
    if(!file||file.path!==path){element(root,'p','This note moved or is unavailable. Reopen Connections.');return;}
    const index=plugin.rows.filter(r=>core.inScope(r.path,plugin.settings));
    const {incoming,outgoing}=core.contextRows(index,{path});
    const related=[...new Map([...index.filter(r=>r.path===path),...incoming].map(r=>[r.path+':'+r.line,r])).values()];
    const docs=plugin.tagLinks(related).filter(x=>x.path!==path);
    const bridge=objectivePlugin(plugin.app);
    let actions=[];
    if(bridge?.relatedActionsV1){try{actions=await bridge.relatedActionsV1(path)||[];}catch{/* unavailable bridge */}}
    if(version!==epoch||disposed)return;
    const agenda=agendaObjectPath(plugin,path);
    if(options.includeNote!==false){
      const label=element(root,'div',undefined,'fjg-cr-object-heading');
      element(label,'h2',shortPath(path));
      element(label,'small',path,'fjg-cr-status');
      button(label,'Open original note',()=>openDoc(path));
    }
    const counts=new Map(uiKinds.map(([key])=>[key,related.filter(r=>r.tags.includes(key)).length]));
    const tabs=[['overview','Overview'],...(options.includeNote===false&&!options.showNote?[]:[['note','Note']]),['connections','Connections · '+incoming.length],['actions','Actions · '+actions.length],['decision','Decisions · '+counts.get('decision')],['question','Questions · '+counts.get('question')],['reference','References · '+counts.get('reference')],['journal','Journal · '+counts.get('journal')],['documents','Documents · '+docs.length]];
    for(const key of ['topic','meeting'])if(counts.get(key))tabs.push([key,uiKindLabel(key)+'s · '+counts.get(key)]);
    if(agenda)tabs.push(['agenda','Agenda']);
    if(!tabs.some(([id])=>id===selected))selected='connections';
    const nav=element(root,'nav',undefined,'fjg-cr-object-tabs');nav.setAttribute('aria-label','Connected object views');
    for(const [id,label] of tabs){
      const b=button(nav,label,()=>{if(id==='note'&&options.showNote){options.showNote();return;}selected=id;void render();});
      b.setAttribute('aria-pressed',String(selected===id));
    }
    const search=element(root,'input');search.type='search';search.placeholder='Filter this view';search.setAttribute('aria-label','Filter connections');
    const body=element(root,'div',undefined,'fjg-cr-object-body');
    const reflect=()=>{
      body.replaceChildren();const term=search.value.trim().toLowerCase();
      const matches=text=>!term||String(text).toLowerCase().includes(term);
      const rowList=(heading,records)=>{
        const group=element(body,'section');const shown=records.filter(r=>matches(r.text+' '+r.path));
        element(group,'h4',heading+' · '+shown.length);
        if(!shown.length)element(group,'p','No matching scoped captures.','fjg-cr-status');
        for(const row of shown.slice(0,100)){
          const card=element(group,'div',undefined,'fjg-cr-object-row');
          const btn=button(card,captureTitle(row)||'Capture',()=>nativeOpen(plugin,row,{...options,root}));btn.title=row.path;
          element(card,'small',shortPath(row.path)+' · '+row.tags.map(uiKindLabel).join(', '),'fjg-cr-status');
          if(row.uniqueId){const expansion=element(card,'details',undefined,'fjg-cr-inline-details');element(expansion,'summary','Expand card');const target=element(expansion,'div');
            expansion.addEventListener('toggle',()=>{if(expansion.open)renderInlineExisting(plugin,target,row,options);});}
        }
      };
      const actionList=()=>{
        const group=element(body,'section');element(group,'h4','Objective Manager actions');
        if(!bridge?.relatedActionsV1)element(group,'p','Update Objective Manager to view its canonical actions.','fjg-cr-status');
        const items=actions.filter(a=>matches([a.title,a.objectivePath,...(a.people||[])].join(' ')));
        if(!items.length&&bridge?.relatedActionsV1)element(group,'p','No matching open actions.','fjg-cr-status');
        for(const a of items){
          const row=element(group,'div',undefined,'fjg-cr-object-row');
          button(row,a.title,()=>bridge.openCaptureActionV1?.(a.taskId,a.actionId));
          element(row,'small',[shortPath(a.objectivePath||''),a.status,a.when?'When '+a.when:'',a.due?'Due '+a.due:'',a.minutes?a.minutes+' min':'',...(a.people||[])].filter(Boolean).join(' · '),'fjg-cr-status');
        }
        if(bridge?.openWeeklyPlannerV1)button(group,'Open weekly plan',()=>bridge.openWeeklyPlannerV1());
      };
      const documents=()=>{
        const group=element(body,'section');element(group,'h4','Linked documents');
        for(const d of docs.filter(d=>matches(d.path)))button(group,shortPath(d.path),()=>openDoc(d.path,d.anchor)).title=d.path;
        if(!docs.length)element(group,'p','No linked documents in scoped captures.','fjg-cr-status');
      };
      if(selected==='note'||selected==='agenda'){
        search.hidden=true;
        if(selected==='agenda'){element(body,'h4','Agenda source');button(body,'Open Agenda Center',()=>plugin.app.plugins?.getPlugin?.('agenda-capture')?.activateDashboard?.());}
        void previewDocument(body,selected==='agenda'?agenda:path,version);
        if(selected==='agenda')actionList();
      }else if(selected==='actions'){
        actionList();rowList('Action captures',related.filter(r=>r.tags.includes('action')));
      }else if(selected==='connections'){
        rowList('Incoming captures',incoming);
        const group=element(body,'section');element(group,'h4','Links from this note');
        const dest=[...new Set(outgoing.map(({rel})=>rel.resolved))];
        for(const p of dest.filter(matches))button(group,shortPath(p),()=>openDoc(p)).title=p;
        if(!dest.length)element(group,'p','No outgoing scoped capture links.','fjg-cr-status');
      }else if(selected==='documents')documents();
      else if(selected==='overview'){
        actionList();rowList('Related captures',related);documents();
      }else rowList(uiKindLabel(selected)+' captures',related.filter(r=>r.tags.includes(selected)));
    };
    search.addEventListener('input',reflect);reflect();
  };
  // Explicit refresh retains selected tab. Never remount an expanded card with
  // unsaved form input because another note was edited.
  const mount=()=>{if(plugin.disposed||!root.querySelector('.fjg-cr-inline-details[open]'))void render();};
  plugin.objectMounts.add(mount);void render();
  return ()=>{disposed=true;epoch++;plugin.objectMounts.delete(mount);disposeRender();root.replaceChildren();};
}
function normalizedRenderedCapture(text){
  return String(text||'').replace(/#kind\/[A-Za-z0-9_-]+/g,'').replace(/\[[A-Za-z][A-Za-z0-9 _-]{0,29}::[^\[\]\r\n]+\]/g,'').replace(/\s+\^[A-Za-z0-9-]+\s*$/,'').replace(/^\s*\[[ xX]\]\s*/,'').replace(/\s+/g,' ').trim();
}
function decorateReadingCaptures(plugin,root,path,options={}){
  if(!core.inScope(path,plugin.settings)||!root?.querySelectorAll)return;
  const rows=plugin.rows.filter(r=>r.path===path&&r.uniqueId);
  for(const li of root.querySelectorAll('li')){
    if(li.closest('.fjg-cr')||!li.querySelector('.fjg-cr-inline-tag, a.tag'))continue;
    // Inspect only the local rendered line, excluding nested list children.
    const clone=li.cloneNode(true);
    clone.querySelectorAll('ul,ol,.fjg-cr-reading-card').forEach(x=>x.remove());
    const linked=Array.from(clone.querySelectorAll('a.internal-link')).map(a=>{
      const link=a.getAttribute('data-href')||a.getAttribute('href')||'';
      a.remove();return link;
    });
    const rendered=normalizedRenderedCapture(clone.textContent);
    // Obsidian can display the entire wikilink path or only its alias. Compare
    // the prose and exact link targets separately; refuse ambiguous matches.
    const matches=rows.filter(r=>normalizedRenderedCapture(captureTitle(r,true))===rendered&&
      r.relations.length===linked.length&&r.relations.every((rel,i)=>rel.link===linked[i]));
    if(matches.length!==1)continue;
    const row=matches[0];li.setAttribute('data-fjg-cr-block-id',row.id);
    const previous=Array.from(li.children).find(x=>x.classList.contains('fjg-cr-reading-card'));
    if(previous){if(!options.openSource)continue;previous.remove();}
    const card=element(li,'details',undefined,'fjg-cr-reading-card fjg-cr-inline-details');
    element(card,'summary',uiKindLabel(row.tags[0])+' · Expand capture');
    const body=element(card,'div');
    card.addEventListener('toggle',()=>{if(card.open)renderInlineExisting(plugin,body,row,options);});
  }
}
