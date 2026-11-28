import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
const url=source=>`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile=async file=>ts.transpileModule(await readFile(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const model=url(await compile('lib/payment-register.ts'));
const {paymentRegisterOptions:options,loadPaymentRegister:load}=await import(model);
const receipt=(number,extra={})=>({id:`receipt-${number}`,company_id:'company-a',fiscal_year_id:'fy-a',voucher_type:'receipt',voucher_no:String(number),sequence_no:number,voucher_date:'2026-08-01',created_at:String(number).padStart(4,'0'),total:100,document_status:'posted',payment_mode:'Cash',party:{name:'Buyer'},handler:{name:'Collector'},...extra});
function database(records,{error=null,countMissing=false}={}){const calls=[];return{calls,from(table){assert.equal(table,'vouchers');let rows=[...records];const sorts=[],q={select(fields,settings){calls.push(['select',fields,settings]);return q;},eq(key,value){calls.push(['eq',key,value]);rows=rows.filter(row=>row[key]===value);return q;},ilike(key,value){calls.push(['ilike',key,value]);const literal=value.slice(1,-1).replace(/\\(.)/g,'$1').toLowerCase();rows=rows.filter(row=>row[key].toLowerCase().includes(literal));return q;},order(key,{ascending}){sorts.push([key,ascending]);return q;},range(from,to){rows.sort((a,b)=>{for(const[key,asc]of sorts)if(a[key]!==b[key])return(a[key]<b[key]?-1:1)*(asc?1:-1);return 0;});return Promise.resolve({data:rows.slice(from,to+1),count:countMissing?null:rows.length,error});}};return q;}};}
test('older receipts remain visible even when over 50 newer sales fill the overview; all pages are reachable',async()=>{
 const receipts=Array.from({length:57},(_,index)=>receipt(index+1)),sales=Array.from({length:100},(_,index)=>receipt(index+100,{voucher_type:'sale',voucher_date:'2026-11-28'}));
 const db=database([...receipts,...sales,receipt(999,{company_id:'foreign'}),receipt(998,{fiscal_year_id:'foreign'})]);
 const pages=await Promise.all([1,2,3].map(page=>load(db,'company-a','fy-a',options(new URLSearchParams({page:String(page)})))));
 assert.deepEqual(pages.map(page=>page.rows.length),[25,25,7]);assert.deepEqual(pages.map(page=>page.total),[57,57,57]);assert.equal(new Set(pages.flatMap(page=>page.rows.map(row=>row.id))).size,57);assert.equal(pages[2].rows.at(-1).id,'receipt-1');assert(db.calls.some(call=>call[0]==='eq'&&call[1]==='voucher_type'&&call[2]==='receipt'));
});
test('receipt number search spans the whole year, supports Nepali digits and does not interpolate untrusted filters',async()=>{
 for(const search of ['1','0001','१']){const result=await load(database([receipt(1),receipt(11)]),'company-a','fy-a',options(new URLSearchParams({search})));assert.equal(result.total,1);assert.equal(result.rows[0].id,'receipt-1');}
 const db=database([]);await load(db,'company-a','fy-a',options(new URLSearchParams({search:'test%_\\,company_id.eq.foreign'})));assert.deepEqual(db.calls.find(call=>call[0]==='ilike'),['ilike','voucher_no','%test\\%\\_\\\\,company\\_id.eq.foreign%']);
 for(const input of [{page:'0'},{page:'1.2'},{page:'1000001'},{search:'a'.repeat(101)}])assert.throws(()=>options(new URLSearchParams(input)));
 await assert.rejects(load(database([],{error:new Error('Offline')}),'company-a','fy-a',options(new URLSearchParams())),/Offline/);await assert.rejects(load(database([],{countMissing:true}),'company-a','fy-a',options(new URLSearchParams())),/count could not/);
});
const adapter=url(`export const state={company:'company-a',year:true,feature:null,calls:0};export const NextResponse={json:(body,options)=>new Response(JSON.stringify(body),options)};export const requireFeature=async key=>{state.feature=key};export const getBusinessContext=async()=>({company:{id:state.company}});export const getSupabaseAdmin=()=>({from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:state.year?{id:'fy-a'}:null,error:null})};return q}});export const loadPaymentRegister=async(db,company,year,options)=>{state.calls++;return{rows:[],company,year,options}};export const paymentRegisterOptions=params=>{if(params.get('page')==='bad')throw Error('Invalid page');return{search:params.get('search')||'',page:1}};`);
const route=(await compile('app/api/payment-register/route.ts')).replace(/from "[^"]+"/g,`from ${JSON.stringify(adapter)}`);
const {GET}=await import(url(route)),{state}=await import(adapter);
test('receipt API derives company from verified membership, validates FY and returns private non-cached data',async()=>{
 let response=await GET(new Request('https://app.example/api/payment-register?fy=fy-a&companyId=foreign'));assert.equal(response.status,200);assert.equal((await response.json()).company,'company-a');assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(state.feature,'accounting');
 assert.equal((await GET(new Request('https://app.example/api/payment-register'))).status,400);assert.equal((await GET(new Request('https://app.example/api/payment-register?fy=fy-a&page=bad'))).status,400);state.year=false;assert.equal((await GET(new Request('https://app.example/api/payment-register?fy=foreign'))).status,404);
});
test('real receipt UI renders full-detail links, collector, cheque cancellation, pagination and loading/error states',async()=>{
 const source=await readFile('app/payment-receipt-register.tsx','utf8'),stripped=source.replace(/^import.*\n/gm,''),js=ts.transpileModule(stripped,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,require=createRequire(import.meta.url);
 function render(result=null){let i=0;const values=['',3,0,result],mod={exports:{}};new Function('require','module','exports','useState','useEffect',js)(require,mod,mod.exports,()=>[values[i++],()=>{}],()=>{});return renderToStaticMarkup(React.createElement(mod.exports.default,{fiscalYearId:'fy-a',refreshVersion:2,onOpenReceipt:()=>{},formatDate:x=>x}));}
 const html=render({key:JSON.stringify(['fy-a','',3,2,0]),data:{rows:[receipt(1,{payment_mode:'Cheque',cheque_status:'cancelled'})],total:51,page:3,pageSize:25,pages:3}});for(const value of ['51 receipts found · Showing 51–51','View receipt 1','Collector','Buyer','Cheque cancelled','Rs. 100.00','Page 3 of 3'])assert(html.includes(value),value);
 assert.match(render(),/Loading receipts/);assert.match(render({key:JSON.stringify(['fy-a','',3,2,0]),error:'Network down'}),/Existing receipts have not been removed/);
 assert.match(source,/controller.signal.aborted/);assert.match(source,/controller.abort\(\)/);assert.match(source,/result\?\.key === key/);
 const page=await readFile('app/page.tsx','utf8');assert.match(page,/active==="Payments"\?<PaymentReceiptRegister key=\{`\$\{company\?\.id\}:\$\{fiscalYear\?\.id\}`\}/);assert.match(page,/refreshVersion=\{reportVersion\} onOpenReceipt=\{openVoucherDetail\}/);
});
