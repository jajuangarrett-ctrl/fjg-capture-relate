'use strict';
const DEFAULT_FOLDER = 'Artifacts/Daily Note Capture Pilot/Outliner Lab';
function normalizePath(value) {
  const p = String(value || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return p && !p.split('/').some(x => !x || x === '.' || x === '..') ? p : '';
}
function inScope(path, scope) {
  const p = normalizePath(path);
  if (!p || !p.endsWith('.md')) return false;
  return (scope.notes || []).map(normalizePath).filter(Boolean).includes(p) ||
    (scope.folders || []).map(normalizePath).filter(Boolean).includes((p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''));
}
function visibleLines(text) {
  let front = false, fence = null, comment = false, obsComment = false;
  return String(text).split('\n').map((raw, i) => {
    raw = raw.replace(/\r$/, '');
    if (i === 0 && raw.replace(/^\uFEFF/, '').trim() === '---') { front = true; return ''; }
    if (front) { if (/^(---|\.\.\.)\s*$/.test(raw)) front = false; return ''; }
    let clean = '', pos = 0;
    while (pos < raw.length) {
      if (comment) { const end = raw.indexOf(comment, pos); if (end < 0) break; pos = end + comment.length; comment = null; }
      else { const m = /<!--|%%/g; m.lastIndex = pos; const hit = m.exec(raw); if (!hit) { clean += raw.slice(pos); break; } clean += raw.slice(pos, hit.index); pos = m.lastIndex; comment = hit[0] === '%%' ? '%%' : '-->'; }
    }
    let visible = '';
    for (const part of clean.split('%%').entries()) {
      if (part[0] > 0) obsComment = !obsComment;
      if (!obsComment) visible += part[1];
    }
    clean = visible;
    const marker = clean.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) { if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null; return ''; }
    if (marker) { fence = {char: marker[1][0], length: marker[1].length}; return ''; }
    return clean.replace(/(`+)(.*?)\1/g, '');
  });
}
function tagsFrom(text) {
  const withoutLinks = text.replace(/!?\[\[[^\]]*\]\]/g, '').replace(/\[[^\]]*\]\([^)]*\)/g, '');
  return [...new Set([...withoutLinks.matchAll(/(?:^|\s)#kind\/([a-zA-Z0-9_-]+)(?=$|[\s.,;:!?])/g)].map(m => m[1]))];
}
function relationsFrom(text) {
  return [...text.matchAll(/(?<!!)\[\[([^\]\n]+)\]\]/g)].map(m => {
    const link = m[1].split('|')[0].trim();
    const hash = link.indexOf('#');
    return {link, target: hash < 0 ? link : link.slice(0, hash), anchor: hash < 0 ? '' : link.slice(hash + 1)};
  }).filter(r => r.link);
}
const bulletPattern = /^(?:[ \t]*)(?:[-+*]|\d+[.)])\s+(.+)$/;
function closingDelimiter(text,start,left,right) {
  let depth=0;
  for(let i=start;i<text.length;i++){
    if(text[i]==='\\'){i++;continue;}
    if(text[i]===left)depth++;
    else if(text[i]===right && --depth===0)return i;
  }
  return -1;
}
function maskLinks(text) {
  const chars=text.split('');
  for(let i=0;i<text.length;i++){
    if(text[i]==='\\'){i++;continue;}
    if(text[i]!=='[')continue;
    let end=-1;
    if(text[i+1]==='['){
      const close=text.indexOf(']]',i+2);
      if(close>=0)end=close+1;
    } else {
      const close=closingDelimiter(text,i,'[',']');
      if(close<0)continue;
      const next=text[close+1];
      if(next==='(' || next==='['){
        end=closingDelimiter(text,close+1,next,next==='('?')':']');
        if(end<0)end=text.length-1; // Ambiguous Markdown: do not interpret fields in it.
      } else if(text[i-1]==='!' || next===':') end=close;
    }
    if(end>=0){for(let k=i;k<=end;k++)chars[k]=' ';i=end;}
  }
  return chars.join('');
}
function fieldMatches(text) {
  return [...maskLinks(text).matchAll(/(?<!\S)\[([A-Za-z][A-Za-z0-9 _-]{0,29})::([ \t]*)([^\[\]\r\n]{1,180})\](?=\s|$)/g)];
}
function fieldsFrom(text) {
  const fields=Object.create(null);
  for(const m of fieldMatches(text)){
    const value=m[3].trim();if(value)fields[m[1].trim().toLowerCase()]=value;
  }
  return fields;
}
function safeFieldValue(v) { return typeof v==='string' && v.length<=180 && !!v.trim() && !/[\[\]<>#^`\r\n]|%%/.test(v); }
function validLine(line, index, allowedLines) {
  return allowedLines ? allowedLines.has(index) : /^ {0,3}(?:[-+*]|\d+[.)])\s+/.test(line);
}
function parseNote(text, path, allowedLines = null) {
  const lines = visibleLines(text), counts = new Map();
  for (const line of lines) { const id = line.match(/(?:^|\s)\^([A-Za-z0-9-]+)\s*$/)?.[1]; if (id) counts.set(id, (counts.get(id) || 0) + 1); }
  const rows = [];
  lines.forEach((line, index) => {
    const bullet = validLine(line,index,allowedLines) && line.match(bulletPattern);
    if (!bullet) return;
    const tags = tagsFrom(bullet[1]);
    if (!tags.length) return;
    const id = bullet[1].match(/\s\^([A-Za-z0-9-]+)\s*$/)?.[1] || '';
    rows.push({path, line: index, text: bullet[1], tags, id, editableLine: /^ {0,3}(?:[-+*]|\d+[.)])\s+/.test(line), uniqueId: !!id && counts.get(id) === 1, fields: fieldsFrom(bullet[1]), relations: relationsFrom(bullet[1])});
  });
  return rows;
}
function filterRows(rows, {tag = '', text = '', folder = '', relation = '', field = '', fieldValue = '', reviewBy = '', program = ''} = {}) {
  return rows.filter(r => (!tag || r.tags.includes(tag)) && (!text || r.text.toLowerCase().includes(text.toLowerCase())) &&
    (!reviewBy || (validDate(r.fields?.review) && r.fields.review <= (reviewBy === 'today' ? localDay() : reviewBy))) &&
    (!program || r.relations.some(x => x.resolved === program)) &&
    (!field || (!!r.fields?.[field] && (!fieldValue || r.fields[field].toLowerCase().includes(fieldValue.trim().toLowerCase())))) &&
    (!folder || (r.path.includes('/') ? r.path.slice(0, r.path.lastIndexOf('/')) : '') === folder) && (!relation || r.relations.some(x => x.resolved && (x.resolved === relation || `${x.resolved}#${x.anchor}` === relation))));
}

function localDay(d = new Date()) {
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function todayRows(rows, day, relation = '') {
  const review = filterRows(rows,{reviewBy:day}).sort((a,b)=>a.fields.review.localeCompare(b.fields.review));
  const related = relation ? filterRows(rows,{relation}) : [];
  return {review,related};
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function journalDate(row) {
  if (Object.prototype.hasOwnProperty.call(row.fields || {}, 'date')) {
    return validDate(row.fields.date) ? row.fields.date : '';
  }
  const name = row.path.split('/').pop().replace(/\.md$/, '');
  if (validDate(name)) return name;
  // Franklin's existing native Daily Notes naming. Do not infer dates for arbitrary numbered notes.
  const short = row.path.startsWith('Calendar/') && name.match(/^(\d{2})-(\d{2})-(\d{2})$/);
  if (short) {
    const iso = `20${short[3]}-${short[1]}-${short[2]}`;
    if (validDate(iso)) return iso;
  }
  return '';
}
function isJournal(row) { return row.tags.some(t => t.toLowerCase() === 'journal'); }
function isPinned(row) { return /^true$/i.test(row.fields?.pinned || ''); }
function journalRows(rows) {
  return rows.filter(isJournal).sort((a,b) =>
    Number(isPinned(b))-Number(isPinned(a)) || journalDate(b).localeCompare(journalDate(a)) ||
    a.path.localeCompare(b.path) || a.line-b.line);
}
function journalHistory(rows, day) {
  return validDate(day) ? journalRows(rows.filter(row => {
    const other = journalDate(row);
    return other && other < day && other.slice(5) === day.slice(5);
  })) : [];
}
function connectionTargets(rows) {
  const targets = new Map();
  for(const row of rows) {
    const unique = new Set(row.relations.map(x => x.resolved).filter(Boolean));
    for(const path of unique) targets.set(path, (targets.get(path) || 0) + 1);
  }
  return [...targets].map(([path, mentions]) => ({path, mentions})).sort((a,b)=>b.mentions-a.mentions || a.path.localeCompare(b.path));
}
function contextRows(rows, target) {
  if (!target?.path) return {outgoing:[], incoming:[]};
  const source = rows.filter(row => row.path === target.path && (!target.id || row.uniqueId && row.id === target.id));
  const incoming = rows.filter(row => row.relations.some(rel =>
    rel.resolved === target.path && (!target.id || rel.anchor === '^' + target.id)
  ));
  return {outgoing: source.flatMap(row => row.relations.filter(rel => rel.resolved).map(rel=>({row,rel}))), incoming};
}

function captureEdit({text, line, mode = 'current', content = '', tag, relation = '', extraRelations = [], fields = {}, newId, allowedLines = null}) {
  if (!/^[A-Za-z0-9_-]+$/.test(tag)) throw new Error('Use a kind containing letters, numbers, underscores or hyphens.');
  if (!Number.isInteger(line) || line < 0 || line >= text.split('\n').length) throw new Error('Invalid capture position.');
  if (!['current', 'new'].includes(mode)) throw new Error('Invalid capture mode.');
  if ([relation,...extraRelations].some(link => /[\n\r\[\]|]/.test(link))) throw new Error('Use a note or note#anchor relation without brackets or an alias.');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/), raw = lines[line];
  if (mode === 'current' && (!validLine(raw,line,allowedLines) || !bulletPattern.test(visibleLines(text)[line]))) throw new Error('Choose a visible Markdown bullet or capture a new line.');
  if (mode === 'new' && (!content.trim() || /[\r\n]/.test(content))) throw new Error('Enter one nonempty line.');
  // Never insert into hidden Markdown contexts, including blank lines in a fence/frontmatter.
  if (mode === 'new') {
    const probe = [...lines]; probe.splice(line + 1, 0, '- FJG-PROBE #kind/probe');
    if (!parseNote(probe.join('\n'), '').some(r => r.line === line + 1 && r.tags.includes('probe'))) throw new Error('Move the cursor outside frontmatter, comments or code fences.');
  }
  let value = mode === 'current' ? raw : `- ${content.trim()}`;
  if (/<!--|-->|`|%%/.test(value)) throw new Error('Capture plain bullets without inline code or comments.');
  const existing = value.match(/\s\^([A-Za-z0-9-]+)\s*$/)?.[1];
  const allIds = [...text.matchAll(/(?:^|\s)\^([A-Za-z0-9-]+)(?=\s|$)/g)].map(m => m[1]);
  if (existing && (mode === 'new' ? allIds.includes(existing) : allIds.filter(id => id === existing).length !== 1)) throw new Error('Duplicate block ID; fix it before capturing.');
  const id = existing || newId;
  if (!/^[A-Za-z0-9-]+$/.test(id || '') || (!existing && allIds.includes(id))) throw new Error('Block ID collision; retry capture.');
  value = value.replace(/\s\^[A-Za-z0-9-]+\s*$/, '').trimEnd();
  if (!tagsFrom(value).includes(tag)) value += ` #kind/${tag}`;
  for (const rawLink of [relation,...extraRelations]) {
    const link=rawLink.trim();
    if (link && !relationsFrom(value).some(r => r.link === link)) value += ` [[${link}]]`;
  }
  for (const [key, entry] of Object.entries(fields)) {
    const v=String(entry ?? '').trim(); if(!v) continue;
    if(!/^[A-Za-z][A-Za-z0-9 _-]{0,29}$/.test(key) || !safeFieldValue(v)) throw new Error('Use a short plain-text field value without brackets.');
    if(!fieldsFrom(value)[key.toLowerCase()]) value += ` [${key}:: ${v}]`;
  }
  value += ` ^${id}`;
  if(!visibleLines(value)[0]?.endsWith(` ^${id}`)) throw Error('The generated block must remain visible Markdown.');
  const targetLine = mode === 'current' ? line : line + 1;
  if (mode === 'current') lines[line] = value; else lines.splice(targetLine, 0, value);
  return {text: lines.join(eol), replacement: value, line: targetLine, id, changed: lines.join(eol) !== text};
}
function findOriginal(text, path, anchor) {
  // Editor text can already include unsaved insertions; Obsidian list offsets
  // may still describe the last saved version. Require a unique visible tagged bullet.
  if(!/^[A-Za-z0-9-]+$/.test(anchor||'')) return;
  const lines=visibleLines(text);
  const matches=lines.flatMap((line,index)=>line.match(/(?:^|\s)\^([A-Za-z0-9-]+)\s*$/)?.[1]===anchor?[index]:[]);
  if(matches.length!==1 || !validLine(lines[matches[0]],matches[0],null)) return;
  return parseNote(text,path).find(r=>r.id===anchor&&r.uniqueId);
}
function fieldPatch(text, anchor, field, expected, next) {
  if(!/^[A-Za-z0-9-]+$/.test(anchor||'')) throw Error('This result needs a unique block ID. Open the original first.');
  if(!/^[a-z][a-z0-9 _-]{0,29}$/.test(field||'')) throw Error('Choose an existing field.');
  next=String(next??'').trim();
  if(!safeFieldValue(next)) throw Error('Enter a short plain-text value. To remove a field, edit the original.');
  if((field==='review' || field==='date') && !validDate(next)) throw Error(field==='review'?'Enter a valid review date in YYYY-MM-DD format.':'Enter a valid entry date in YYYY-MM-DD format.');
  if(field==='pinned' && !/^(true|false)$/i.test(next)) throw Error('Enter true or false for pinned.');
  const visible=visibleLines(text);
  const occurrences=visible.flatMap((line,index)=>line.match(/(?:^|\s)\^([A-Za-z0-9-]+)\s*$/)?.[1]===anchor ? [index]:[]);
  if (occurrences.length!==1) throw Error('The original block is missing or has a duplicate ID. Refresh before editing.');
  const line=occurrences[0], rows=parseNote(text,'');
  if(!rows.some(r=>r.line===line && r.id===anchor && r.uniqueId)) throw Error('The original is no longer a tagged bullet. Refresh before editing.');
  const raw=text.split('\n')[line].replace(/\r$/,'');
  if(raw!==visible[line]) throw Error('This line contains inline code or comments. Edit it in the original note instead.');
  const matches=fieldMatches(raw).filter(m=>m[1].trim().toLowerCase()===field);
  if (matches.length!==1) throw Error('That field is missing or repeated on the original bullet. Refresh or open the original.');
  const m=matches[0], old=m[3].trim();
  if(old!==expected) throw Error('That value changed since this result was shown. Refresh and try again.');
  if(next===old) return {changed:false,text};
  const from=m.index+m[1].length+m[2].length+3+m[3].indexOf(old), to=from+old.length;
  const start=text.split('\n',line).reduce((n,l)=>n+l.length+1,0);
  return {changed:true,line,from,to,value:next,text:text.slice(0,start+from)+next+text.slice(start+to)};
}

module.exports = {localDay, todayRows, validDate, journalDate, journalRows, journalHistory, isJournal, isPinned, connectionTargets, contextRows, fieldPatch, findOriginal, DEFAULT_FOLDER, normalizePath, inScope, visibleLines, tagsFrom, relationsFrom, fieldsFrom, parseNote, filterRows, captureEdit};

// Explicit shorthand only; classification is a reviewed edit, not a second task.
const INLINE_KINDS=['action','decision','question','reference','journal','topic','meeting'];
function inlineDraft(text,line){
  const raw=String(text).split(/\r?\n/)[line];
  if(!raw||!raw.trim()||!/#(?:kind\/|action|decision|question|reference|journal|topic|meeting|t)(?:\b|$)/i.test(raw)||raw!==visibleLines(text)[line]||/<!--|-->|\x60|%%/.test(raw))return null;
  const shorthand=raw.match(/(?:^|\s)#(action|decision|question|reference|journal|topic|meeting|t)\s*$/i);
  if(shorthand){
    const prefix=raw.slice(0,shorthand.index).trimEnd();
    if(!prefix.trim()||/^\s*(?:#|>|\||!\[|[-*_]{3,}\s*$)/.test(prefix))return null;
    return {kind:shorthand[1].toLowerCase()==='t'?'action':shorthand[1].toLowerCase(),raw,shorthand:true};
  }
  const row=parseNote(text,'').find(r=>r.line===line);
  if(row&&row.tags.some(t=>INLINE_KINDS.includes(t)))return {kind:row.tags.find(t=>INLINE_KINDS.includes(t)),raw,shorthand:false,row};
  return null;
}
function inlineCaptureEdit({text,line,kind,relations=[],fields={},newId}){
  const draft=inlineDraft(text,line);
  if(!draft || !INLINE_KINDS.includes(kind))throw Error('Type a supported capture kind at the end of a visible line.');
  const lines=String(text).split(/\r?\n/);
  if(draft.shorthand){
    let prose=draft.raw.replace(/(?:^|\s)#(?:action|decision|question|reference|journal|topic|meeting|t)\s*$/i,'').trimEnd();
    if(!/^(?:[ \t]*)(?:[-+*]|\d+[.)])\s+/.test(prose)){
      if(/^\s{4,}|^\t/.test(prose))throw Error('Use a normal paragraph or bullet before classifying.');
      prose='- '+prose.trim();
    }
    lines[line]=prose;
  }
  return captureEdit({text:lines.join(text.includes('\r\n')?'\r\n':'\n'),line,tag:kind,extraRelations:relations,fields,newId});
}
function relationshipMatches(files,query){
  const terms=String(query||'').trim().replace(/^@/,'').toLowerCase().split(/\s+/).filter(Boolean);
  if(!terms.length)return [];
  return files.filter(f=>typeof f.path==='string'&&terms.every(t=>f.path.toLowerCase().includes(t)))
    .sort((a,b)=>Number(!a.path.split('/').at(-1).toLowerCase().startsWith(terms[0]))-Number(!b.path.split('/').at(-1).toLowerCase().startsWith(terms[0]))||a.path.localeCompare(b.path))
    .slice(0,12);
}
Object.assign(module.exports,{INLINE_KINDS,inlineDraft,inlineCaptureEdit,relationshipMatches});
