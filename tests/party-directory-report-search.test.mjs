import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
const compile=(source,module=ts.ModuleKind.ES2022)=>ts.transpileModule(source,{compilerOptions:{module,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const model=await readFile('lib/party-search.ts','utf8');
const {searchParties}=await import(`data:text/javascript;base64,${Buffer.from(compile(model)).toString('base64')}`);
const parties=[{id:'ap',name:'AP Traders',phone:'9848-493663',place:'Butwal',tax_no:'610290480'},{id:'apex',name:'Apex Oil Company',phone:'+977 9801 234567',place:'Kathmandu',tax_no:'123456789'},{id:'nepali',name:'हाम्रो आफ्नो',place:'तिलोत्तमा'}];
test('directory/report search supports name fragments, phone formatting, PAN, address and Nepali digits',()=>{
 for(const[query,id]of[['traders','ap'],['AP BUTWAL','ap'],['9848493663','ap'],['६१०२९०४८०','ap'],['apex 9801234','apex'],['mandu','apex'],['आफ्नो','nepali']])assert.equal(searchParties(parties,query)[0]?.id,id,query);
 assert.deepEqual(searchParties(parties,'no match'),[]);assert.equal(searchParties(parties,''),parties);
 const many=Array.from({length:100},(_,i)=>({id:String(i),name:`Party ${i}`}));assert.equal(searchParties(many,'party').length,100);assert.equal(searchParties(many,'Party 99')[0].id,'99');
});
const source=await readFile('app/report-party-select.tsx','utf8'),compiled=compile(source.replace(/^import.*\n/gm,''),ts.ModuleKind.CommonJS),require=createRequire(import.meta.url);
function harness(rows=parties,value=''){
 let props={parties:rows,value,onChange:id=>{selected.push(id);props={...props,value:id}}},tree,slot=0,effectIndex=0,dirty=false;
 const selected=[],states=[rows.find(row=>row.id===value)?.name||'',false,-1],effectDeps=[],effects=[];
 const parent={scrollTop:100},box={clientTop:1,clientHeight:230,scrollTop:0,getBoundingClientRect:()=>({top:50}),querySelector:()=>({getBoundingClientRect:()=>({top:51+states[2]*50-box.scrollTop,bottom:101+states[2]*50-box.scrollTop})})};
 const mod={exports:{}};
 new Function('require','module','exports','useId','useRef','useState','useEffect','searchParties',compiled)(require,mod,mod.exports,()=> 'report-party',()=>({current:box}),()=>{const index=slot++;return[states[index],next=>{const result=typeof next==='function'?next(states[index]):next;if(!Object.is(result,states[index])){states[index]=result;dirty=true;}}]},(fn,deps)=>{const i=effectIndex++,old=effectDeps[i];if(!old||deps.some((value,index)=>value!==old[index]))effects.push(fn);effectDeps[i]=deps;},searchParties);
 function render(){let passes=0;do{dirty=false;slot=0;effectIndex=0;effects.length=0;tree=mod.exports.default(props);for(const fn of effects)fn();if(++passes>10)throw Error('Render loop');}while(dirty);return tree;}
 const input=()=>tree.props.children.find(child=>child?.props?.role==='combobox');
 function type(value){input().props.onChange({target:{value}});render();}
 function key(key){let prevented=false;input().props.onKeyDown({key,nativeEvent:{isComposing:false},preventDefault:()=>{prevented=true}});render();return prevented;}
 render();return{states,selected,box,parent,type,key,render,input,get tree(){return tree}};
}
test('typing finds a report party but never changes the filter until selected; Escape restores the selected name',()=>{
 const h=harness(parties,'ap');h.type('9801234');assert.deepEqual(h.selected,[]);assert.equal(h.states[0],'9801234');assert.match(renderToStaticMarkup(h.tree),/Selected: AP Traders/);
 h.key('Escape');assert.equal(h.states[0],'AP Traders');assert.deepEqual(h.selected,[]);
 h.type('9801234');h.key('Enter');assert.deepEqual(h.selected,['apex']);assert.equal(h.states[0],'Apex Oil Company');assert.equal(h.states[1],false);
});
test('unmatched typing cannot accidentally select All parties; the clear action explicitly resets the filter',()=>{
 const h=harness(parties,'ap');h.type('no matching party');h.key('Enter');assert.deepEqual(h.selected,[]);assert.match(renderToStaticMarkup(h.tree),/No matching party/);
 const clear=h.tree.props.children.find(child=>child?.props?.className==='report-party-clear');clear.props.onClick();h.render();assert.deepEqual(h.selected,['']);assert.equal(h.states[0],'');assert.match(renderToStaticMarkup(h.tree),/Selected: All parties/);
});
test('report selector supports keyboard scrolling and finding parties beyond the first 50',()=>{
 const rows=Array.from({length:75},(_,i)=>({id:String(i),name:`Party ${i}`})),h=harness(rows);
 h.key('ArrowDown');for(let i=0;i<30;i++)h.key('ArrowDown');assert(h.box.scrollTop>0);assert.equal(h.parent.scrollTop,100);h.key('Enter');assert.deepEqual(h.selected,['29']);
 h.type('Party 74');h.key('Enter');assert.equal(h.selected.at(-1),'74');assert.match(renderToStaticMarkup(h.tree),/aria-expanded="false"/);
});
test('directory search is shared by desktop/mobile; reports keep controlled IDs and complete company-scoped party loading',async()=>{
 const page=await readFile('app/page.tsx','utf8'),reports=await readFile('app/reports-workspace.tsx','utf8'),api=await readFile('app/api/accounting/route.ts','utf8');
 assert.match(page,/Search parties/);assert.match(page,/searchParties\(parties,partyDirectorySearch\)/);assert.equal((page.match(/filteredParties\.map/g)||[]).length,2);assert.match(page,/Clear search/);assert.match(page,/No matching parties/);
 assert.match(reports,/<ReportPartySelect parties=\{parties\} value=\{partyId\} onChange=\{setPartyId\}/);
 assert.match(api,/allReportRows\(supabase\s*\.from\("parties"\)[\s\S]*?eq\("company_id", company.id\)[\s\S]*?order\("name"\)\.order\("id"\)/);
 const css=await readFile('app/party-search.css','utf8');assert.match(css,/overflow-y: auto/);assert.match(css,/\.report-filters:focus-within/);assert.match(css,/z-index: 40/);assert.match(css,/min-height: 44px/);
});
