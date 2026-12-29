(async()=>{
 if(app.vault.getName()!=='obsidian-books-test')throw Error('Fixture only');const v=app.vault,w=app.workspace;
 const stamp=Date.now(),folder='QA Mention '+stamp,source=folder+'/Source.md',target=folder+'/QA Person '+stamp+'.md';
 const wait=ms=>new Promise(r=>setTimeout(r,ms));let leaf;
 try{
  await v.createFolder(folder);const f=await v.create(source,'Discuss ');await v.create(target,'# Fixture person');
  leaf=w.getLeaf('tab');await leaf.openFile(f,{state:{mode:'source',source:false}});await w.revealLeaf(leaf);
  const e=leaf.view.editor;e.setCursor({line:0,ch:8});e.focus();
  const cm=e.cm,mark='@QA Person '+stamp,pos=cm.state.selection.main.head;
  cm.dispatch({changes:{from:pos,insert:mark},selection:{anchor:pos+mark.length},userEvent:'input.type'});
  // CLI-driven programmatic edits do not necessarily open the native Popover.
  // Exercise the registered EditorSuggester's real trigger and selection against this editor.
  const sug=app.plugins.getPlugin('fjg-capture-relate').mentionSuggest;
  const trigger=sug?.onTrigger(e.getCursor(),e,f);
  if(!trigger)throw Error('Mention trigger not registered');
  const context={...trigger,editor:e,file:f};const match=sug.getSuggestions(context).find(x=>x.path===target);
  if(!match)throw Error('Exact mention target missing');
  sug.context=context;sug.selectSuggestion(match);sug.context=null;
  if(!e.getValue().includes('[[')||e.getValue().includes('@QA Person'))throw Error('Mention did not convert to native link: '+e.getValue());
  return 'PASS native EditorSuggest trigger, exact target, and selection inserts native link (programmatic fixture).';
 }finally{leaf?.detach();const f=v.getFolderByPath(folder);if(f)await v.trash(f,true);}
})().catch(e=>'FAIL '+e.stack)
