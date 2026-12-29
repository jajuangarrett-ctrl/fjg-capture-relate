'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const c = require('../core.cjs');
const path = `${c.DEFAULT_FOLDER}/Fictional.md`;
test('fictional fixture excludes frontmatter, fences, HTML and Obsidian comments', () => {
  const rows = c.parseNote(fs.readFileSync('fixtures/fictional.md', 'utf8'), path);
  assert.equal(rows.length, 3); assert.deepEqual(rows.map(r => r.line), [4, 5, 6]);
  assert.equal(rows[0].id, 'fair-plan'); assert.equal(rows[0].uniqueId, true); assert.equal(rows[1].uniqueId, false);
});
test('scope is exact, normalized, and excludes descendants and similar prefixes', () => {
  const scope = {folders: [c.DEFAULT_FOLDER], notes: ['Other/Chosen.md']};
  assert(c.inScope(path, scope)); assert(c.inScope('Other/Chosen.md', scope));
  for (const p of [`${c.DEFAULT_FOLDER}/Sub/a.md`, `${c.DEFAULT_FOLDER}2/a.md`, 'Other/No.md', '../a.md', '/Other/../Chosen.md']) assert.equal(c.inScope(p, scope), false);
  assert.equal(c.normalizePath('A//B'), ''); assert.equal(c.inScope('root.md', {folders: ['root.m'], notes: []}), false);
});
test('only typed bullet tags, not prose, links, inline code, indented code or unrelated tags', () => {
  const text = 'Prose #kind/event\n- x #ordinary\n- `#kind/code` [[Note|#kind/link]]\n    - code #kind/no\n- yes #kind/event, #kind/event #kind/idea\n- URL https://a/#kind/no\n- [#kind/no](https://example.test)';
  assert.deepEqual(c.parseNote(text, path).map(r => r.tags), [['event', 'idea']]);
});
test('fences require matching closing character and length', () => {
  assert.equal(c.parseNote('~~~~\n- hide #kind/no\n~~~\n- hide #kind/no\n~~~~\n- show #kind/yes', path).length, 1);
  assert.equal(c.parseNote('---\n- hidden #kind/no', path).length, 0);
});
test('native links and anchored relations exclude embeds', () => {
  assert.deepEqual(c.relationsFrom('[[Garden#^fair|label]] ![[Reuse#^x]] [[#Heading]]'), [
    {link: 'Garden#^fair', target: 'Garden', anchor: '^fair'}, {link: '#Heading', target: '', anchor: 'Heading'}]);
});
test('filters compose and anchored filters distinguish anchors', () => {
  const rows = c.parseNote('- gala #kind/event [[Garden#^a]] ^gala\n- seed #kind/idea [[Garden#^b]]', path);
  rows.forEach(r => r.relations.forEach(x => x.resolved = 'Garden.md'));
  assert.equal(c.filterRows(rows, {relation: 'Garden.md'}).length, 2);
  assert.equal(c.filterRows(rows, {relation: 'Garden.md#^a', tag: 'event', text: 'GALA', folder: c.DEFAULT_FOLDER}).length, 1);
  assert.equal(c.filterRows(rows, {relation: 'Garden.md#^missing'}).length, 0);
  rows[0].relations[0].resolved = ''; assert.equal(c.filterRows(rows, {relation: 'Garden.md#^a'}).length, 0);
});
test('duplicate anchors anywhere in visible note disable exact navigation', () => {
  assert.equal(c.parseNote('- a #kind/event ^same\nParagraph ^same', path)[0].uniqueId, false);
  assert.equal(c.parseNote('- a #kind/event ^same\n```\nParagraph ^same\n```', path)[0].uniqueId, true);
});
const capture = opts => c.captureEdit({text: '- Fictional fair', line: 0, tag: 'event', newId: 'fjg-test', ...opts});
test('capture creates one native ID, tag and relation and is idempotent', () => {
  const first = capture({relation: 'Garden#^a'});
  assert.equal(first.text, '- Fictional fair #kind/event [[Garden#^a]] ^fjg-test');
  const second = capture({text: first.text, relation: 'Garden#^a'});
  assert.equal(second.changed, false); assert.equal(second.text, first.text);
});
test('new capture inserts exactly one line and preserves surrounding text', () => {
  assert.equal(capture({text: 'Before\nAfter', mode: 'new', content: 'Fictional picnic'}).text, 'Before\n- Fictional picnic #kind/event ^fjg-test\nAfter');
});
test('capture rejects collisions, duplicate anchors, malformed input and hidden contexts', () => {
  for (const opts of [
    {text: '- a ^same\n- b ^same'}, {text: '- a\n- b ^fjg-test'}, {tag: 'bad/tag'}, {relation: 'x]]\n- injected'},
    {text: '```\n- hidden\n```', line: 1}, {text: '---\nx: y\n---', mode: 'new', line: 1, content: 'x'},
    {mode: 'new', content: 'a\nb'}, {mode: 'new', content: 'x ^fjg-test', text: '- old ^fjg-test'},
    {text: '- x `code`'}, {line: 9}, {mode: 'unknown'}
  ]) assert.throws(() => capture(opts), JSON.stringify(opts));
});
test('capture retains CRLF and the trailing newline', () => {
  assert.equal(capture({text: '- Fictional fair\r\nNext\r\n'}).text, '- Fictional fair #kind/event ^fjg-test\r\nNext\r\n');
});

test('native list metadata admits nested and numbered items but not lookalike indented code',()=>{
  const text='- Parent\n    - Nested #kind/decision ^nested\n\n    - Code-like #kind/decision ^hidden\n1. Numbered #kind/decision ^numbered';
  assert.deepEqual(c.parseNote(text,'Test.md',new Set([0,1,4])).map(r=>r.id),['nested','numbered']);
});
test('ignores Obsidian native comments as well as HTML comments',()=>{
  const text='%%\n- secret #kind/decision\n%%\n- public #kind/decision';
  assert.equal(c.parseNote(text,'Test.md').length,1);
});
test('typed fields can be added and filtered without replacing a preexisting field',()=>{
  const edit=c.captureEdit({text:'- Sample [status:: open]',line:0,tag:'decision',newId:'sample',fields:{status:'closed',review:'2026-12-18'}});
  assert.equal(edit.replacement,'- Sample [status:: open] #kind/decision [review:: 2026-12-18] ^sample');
  const rows=c.parseNote(edit.text,'Test.md');
  assert.equal(c.filterRows(rows,{field:'status',fieldValue:'OPEN'}).length,1);
  assert.equal(c.filterRows(rows,{field:'status',fieldValue:'closed'}).length,0);
});

test('result edits follow the exact block after line moves and preserve all other bytes',()=>{
 const text='header\r\n- Same #kind/decision [status:: old] ^other\r\n  - Same #kind/decision [status::  old  ] ^chosen\r\ntail\r\n';
 const p=c.fieldPatch(text,'chosen','status','old','new');
 assert.equal(p.text,text.replace('::  old  ','::  new  '));assert.equal(p.line,2);assert.equal(p.changed,true);
 assert.equal(c.fieldPatch(p.text,'chosen','status','new','new').changed,false);
});
test('result edits refuse stale values, duplicate fields, missing or duplicate IDs, and unsafe replacements',()=>{
 const s='- Keep #kind/decision [status:: old] ^chosen';
 assert.throws(()=>c.fieldPatch(s,'chosen','status','different','new'),/changed/);
 assert.throws(()=>c.fieldPatch(s+'\nother ^chosen','chosen','status','old','new'),/duplicate ID/);
 assert.throws(()=>c.fieldPatch(s,'gone','status','old','new'),/missing/);
 assert.throws(()=>c.fieldPatch(s.replace('^chosen','[status:: old] ^chosen'),'chosen','status','old','new'),/repeated/);
 assert.throws(()=>c.fieldPatch(s,'chosen','status','old','[a]'),/plain-text/);
 assert.throws(()=>c.fieldPatch('- Review #kind/decision [review:: 2026-12-11] ^chosen','chosen','review','2026-12-11','2026-02-30'),/valid review date/);
});

test('plain fields do not overlap inline links, nested URLs, reference links, or images',()=>{
 const text='- Example #kind/idea [status:: old][ref] [link](https://example.test/[status:: old]) ![status:: old][img] ^a';
 assert.deepEqual(Object.keys(c.parseNote(text,'Test.md')[0].fields),[]);
 assert.throws(()=>c.fieldPatch(text,'a','status','old','new'),/missing or repeated/);
 const withField=text.replace('^a','[status:: old] ^a');
 assert.equal(c.fieldPatch(withField,'a','status','old','new').text,withField.replace('[status:: old] ^a','[status:: new] ^a'));
});
test('stale result cannot navigate into or rewrite code that resembles a list item',()=>{
 const text='Paragraph\n\n    - Example #kind/idea [status:: old] ^a';
 assert.equal(c.findOriginal(text,'Test.md','a'),undefined);
 assert.throws(()=>c.fieldPatch(text,'a','status','old','new'),/no longer a tagged bullet/);
});
test('capture rejects a field value that would hide its anchor or create Markdown syntax',()=>{
 for(const status of ['%%','[link]','A #kind/extra tag','`code`']){
  assert.throws(()=>c.captureEdit({text:'- Example',line:0,tag:'idea',newId:'a',fields:{status}}),/plain-text/);
 }
});

test('journal sorts pinned then dated rows and uses explicit valid dates before file names', () => {
  const c = require('../core.cjs');
  const j = (path, fields={}, tags=['journal'])=>({path,fields,tags,line:0});
  const pin=j('Other/Pin.md',{pinned:'true'}), explicit=j('Any/2026-05-10.md',{date:'2026-05-12'});
  const daily=j('Calendar/05-11-26.md'), ordinary=j('Other/05-11-26.md');
  assert.deepEqual(c.journalRows([ordinary,j('Other/Note.md',{},['idea']),daily,pin,explicit]),[pin,explicit,daily,ordinary]);
  assert.equal(c.journalDate(j('Calendar/02-29-25.md')),'');
  assert.equal(c.journalDate(j('Other/2026-05-10.md',{date:'2026-02-29'})),'');
  assert.equal(c.journalDate(j('Calendar/02-29-24.md',{},['Journal'])),'2024-02-29');
  assert.deepEqual(c.journalHistory([j('2024-05-11.md'),j('2021-05-11.md',{},['idea']),daily,j('2027-05-11.md'),j('2024-06-11.md')],'2026-05-11').map(x=>x.path),['2024-05-11.md']);
});
test('connections count one source bullet per note and distinguish exact anchor mentions', () => {
  const c = require('../core.cjs');
  const link=(resolved,anchor='')=>({resolved,anchor});
  const exact={path:'Daily.md',relations:[link('Topic.md','^x'),link('Topic.md')]};
  const other={path:'Other.md',relations:[link('Topic.md','^y'),link('')]};
  const source={path:'Topic.md',id:'x',uniqueId:true,relations:[link('Source.md')]};
  assert.deepEqual(c.connectionTargets([other,exact,source]),[{path:'Topic.md',mentions:2},{path:'Source.md',mentions:1}]);
  assert.deepEqual(c.contextRows([other,exact,source],{path:'Topic.md',id:'x'}),{outgoing:[{row:source,rel:source.relations[0]}],incoming:[exact]});
  assert.deepEqual(c.contextRows([other,exact],{path:'Topic.md'}).incoming,[other,exact]);
});
test('date and pin writeback only accept values understood by the Journal', () => {
  const c = require('../core.cjs'), s='- Entry #kind/journal [date:: 2026-12-11] [pinned:: false] ^a';
  assert.throws(()=>c.fieldPatch(s,'a','pinned','false','some'),/true or false/);
  assert.throws(()=>c.fieldPatch(s,'a','date','2026-12-11','2026-02-29'),/valid entry date/);
  assert.equal(c.fieldPatch(s,'a','pinned','false','true').text,s.replace('false','true'));
});

test('Review today uses valid review dates, never entry dates or action deadlines', () => {
  const core = require('../core.cjs');
  const rows = [
    {path:'First.md', text:'overdue', tags:['decision'], fields:{review:'2026-12-11'}, relations:[]},
    {path:'Second.md',text:'today',tags:['question'],fields:{review:'2026-12-12'},relations:[{resolved:'02 Programs/Demo.md'}]},
    {path:'Third.md',text:'not due',tags:['decision'],fields:{review:'2026-12-13'},relations:[]},
    {path:'Fourth.md',text:'date but not review',tags:['reference'],fields:{date:'2026-12-12',due:'2026-12-11'},relations:[]},
    {path:'Fifth.md',text:'invalid',tags:['reference'],fields:{review:'2026-02-30'},relations:[]}
  ];
  assert.deepEqual(core.todayRows(rows,'2026-12-12','02 Programs/Demo.md'),{review:rows.slice(0,2),related:[rows[1]]});
  assert.deepEqual(core.filterRows(rows,{program:'02 Programs/Demo.md',tag:'question'}),[rows[1]]);
  assert.equal(core.localDay(new Date(2026,11,12,23,58)), '2026-12-12');
});

test('one capture can link a program and objective without copying text or duplicate relations', () => {
  const core = require('../core.cjs');
  const result = core.captureEdit({text:'Before\n- Pilot the form\nAfter',line:1,tag:'decision',relation:'Objective.md',extraRelations:['02 Programs/Program.md','Objective.md'],fields:{review:'2026-12-13'},newId:'original'});
  assert.equal(result.text,'Before\n- Pilot the form #kind/decision [[Objective.md]] [[02 Programs/Program.md]] [review:: 2026-12-13] ^original\nAfter');
});

test('inline shorthand classifies the original paragraph and uses one stable anchor',()=>{
 const core=require('../core.cjs');
 const input='Meeting notes\nReview the tracking sheet #action\nAnother line';
 const patch=core.inlineCaptureEdit({text:input,line:1,kind:'action',relations:['Objectives/Work Study.md'],fields:{review:'2027-01-08'},newId:'inline-original'});
 assert.equal(patch.text,'Meeting notes\n- Review the tracking sheet #kind/action [[Objectives/Work Study.md]] [review:: 2027-01-08] ^inline-original\nAnother line');
 assert.equal(core.inlineCaptureEdit({text:patch.text,line:1,kind:'action',newId:'other'}).id,'inline-original');
});
test('inline shorthand ignores headings, fences and unsupported tags, and picker filters exact paths',()=>{
 const core=require('../core.cjs');
 for(const [value,line] of [['# Heading #action',0],['```\nDo something #action\n```',1],['Not a capture #other',0]])assert.equal(core.inlineDraft(value,line),null);
 assert.deepEqual(core.relationshipMatches([{path:'05 People/Alex.md'},{path:'03 Areas/Alex Project.md'},{path:'Unrelated.md'}],'@alex project').map(x=>x.path),['03 Areas/Alex Project.md']);
});
