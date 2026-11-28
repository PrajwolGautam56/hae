import test from'node:test';
import assert from'node:assert/strict';
import{readFile}from'node:fs/promises';
import ts from'typescript';
import{entryDateModule,calendarModule}from'./support/entry-date-modules.mjs';
const{latestEntryDates,defaultVoucherDate,rememberVoucherDate,threeMonthDueDate}=entryDateModule;
const{adToBsParts,bsToAd}=calendarModule;
const year={id:'fy',start_ad:'2026-07-17',end_ad:'2027-07-16'},defaults={companyId:'a',fiscalYearId:'fy',sale:'2026-08-05',receipt:'2026-09-01'};
test('last entry date uses creation order, not the maximum business date or overview-50 limit; sales/receipts are independent',()=>{
 const rows=[{id:'a',voucher_type:'sale',voucher_date:'2026-11-28',created_at:'2026-11-27T10:00:00Z'},{id:'b',voucher_type:'sale',voucher_date:'2026-08-05',created_at:'2026-11-28T10:00:00Z'},{id:'c',voucher_type:'receipt',voucher_date:'2026-09-01',created_at:'2026-11-28T11:00:00Z'},{id:'d',voucher_type:'payment',voucher_date:'2026-11-29',created_at:'2026-11-29T10:00:00Z'},{id:'e',voucher_type:'sale',document_status:'draft',voucher_date:'2026-12-01',created_at:'2026-12-01T10:00:00Z'}];
 assert.deepEqual(latestEntryDates(rows),{sale:'2026-08-05',receipt:'2026-09-01'});
 assert.deepEqual(latestEntryDates([...rows,{id:'z',voucher_type:'sale',voucher_date:'2026-02-30',created_at:'2026-12-10T10:00:00Z'}]),latestEntryDates(rows));
 assert.deepEqual(latestEntryDates([]),{sale:null,receipt:null});
});
test('date defaults are company/FY scoped, bounded to the year, and remembered only after a successful save',()=>{
 assert.equal(defaultVoucherDate(defaults,'a',year,'sale','2026-11-28'),'2026-08-05');assert.equal(defaultVoucherDate(defaults,'a',year,'receipt','2026-11-28'),'2026-09-01');
 assert.equal(defaultVoucherDate(defaults,'b',year,'sale','2026-11-28'),'2026-11-28');assert.equal(defaultVoucherDate(defaults,'a',{...year,id:'other'},'sale','2026-11-28'),'2026-11-28');
 assert.equal(defaultVoucherDate({...defaults,sale:'2025-08-01'},'a',year,'sale','2026-11-28'),'2026-11-28');assert.equal(defaultVoucherDate(null,'a',year,'sale','2027-12-01'),year.end_ad);
 const remembered=rememberVoucherDate(defaults,'a','fy','sale','2026-08-06');assert.equal(remembered.sale,'2026-08-06');assert.equal(remembered.receipt,'2026-09-01');assert.equal(defaults.sale,'2026-08-05');
 assert.equal(rememberVoucherDate(defaults,'a','fy','sale','invalid'),defaults);assert.deepEqual(rememberVoucherDate(defaults,'b','fy-b','receipt','2026-11-01'),{companyId:'b',fiscalYearId:'fy-b',sale:null,receipt:'2026-11-01'});
});
test('default due date is three BS months, handles year changes and shorter target months, and is not fixed at 90 days',()=>{
 const start=bsToAd(2083,4,1),due=threeMonthDueDate(start);assert.deepEqual(adToBsParts(due),{year:2083,month:7,day:1});assert.notEqual((Date.parse(due)-Date.parse(start))/86400000,90);
 assert.deepEqual(adToBsParts(threeMonthDueDate(bsToAd(2083,12,15))),{year:2084,month:3,day:15});
 let clamped=0;
 for(let y=2082;y<=2084;y++)for(let month=1;month<=12;month++)for(const day of[29,30,31,32]){
  const date=bsToAd(y,month,day),roundTrip=adToBsParts(date);if(roundTrip.year!==y||roundTrip.month!==month||roundTrip.day!==day)continue;
  const absolute=y*12+month-1+3,targetYear=Math.floor(absolute/12),targetMonth=absolute%12+1,last=adToBsParts(bsToAd(targetYear,targetMonth+1,0)).day;
  assert.deepEqual(adToBsParts(threeMonthDueDate(date)),{year:targetYear,month:targetMonth,day:Math.min(day,last)});if(day>last)clamped++;
 }
 assert(clamped>0);for(const invalid of['','invalid','2026-02-30'])assert.equal(threeMonthDueDate(invalid),'');
});
test('three-month date calculation is stable across server/browser time zones',()=>{
 const prior=process.env.TZ;try{const results=[];for(const zone of['UTC','Asia/Kathmandu','America/Los_Angeles']){process.env.TZ=zone;results.push(threeMonthDueDate('2026-11-28'));}assert.equal(new Set(results).size,1);}finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});
const page=await readFile('app/page.tsx','utf8'),compile=code=>ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
function openForm(kind,draft=null,overrides={}){
 const start=page.indexOf(kind==='sale'?'  function openSale()':'  function openPayment('),end=page.indexOf(kind==='sale'?'\n  useEffect(() => {':'\n  function openModuleModal(',start),source=page.slice(start,end),state={};
 const context={invoiceDraftKey:()=> 'draft',loadInvoiceDraft:()=>draft,company:{id:'a'},currentMember:{id:'staff'},fiscalYear:year,today:'2026-11-28',entryDateDefaults:defaults,defaultVoucherDate,threeMonthDueDate,emptySaleLine:()=>({name:'',quantity:1,rate:''}),members:[],moneyAccounts:[],...overrides};
 for(const[,setter]of source.matchAll(/\b(set[A-Z]\w*)\(/g))context[setter]=value=>state[setter.slice(3)]=value;
 new Function(...Object.keys(context),compile(source)+`;${kind==='sale'?'openSale()':'openPayment()'};`)(...Object.values(context));return state;
}
test('real sales/receipt open handlers use their own prior date; drafts and historical edited dates are not overwritten',()=>{
 let state=openForm('sale');assert.equal(state.TransactionDate,'2026-08-05');assert.equal(state.DueDate,threeMonthDueDate('2026-08-05'));assert.equal(state.DueDateManual,false);
 state=openForm('payment');assert.equal(state.TransactionDate,'2026-09-01');assert.equal(state.DueDate,'');
 for(const dueDate of['2026-12-15','']){state=openForm('sale',{transactionDate:'2026-09-20',dueDate,saleLines:[]});assert.equal(state.TransactionDate,'2026-09-20');assert.equal(state.DueDate,dueDate);assert.equal(state.DueDateManual,true);}
 state=openForm('sale',{transactionDate:'2026-09-20',dueDate:'wrong-stale-auto-value',dueDateManual:false,saleLines:[]});assert.equal(state.DueDate,threeMonthDueDate('2026-09-20'));assert.equal(state.DueDateManual,false);
 assert.match(page,/setDueDate\(detail.due_date\|\|""\);setDueDateManual\(true\)/);
});
test('fresh entry waits for matching company/FY metadata rather than using stale cached dates',()=>{
 for(const kind of['sale','payment'])for(const metadata of[null,{...defaults,companyId:'other'},{...defaults,fiscalYearId:'old'}]){const state=openForm(kind,null,{entryDateDefaults:metadata});assert.equal(state.Modal,undefined);assert.match(state.Notice,/Loading last entry dates/);}
 const restored=openForm('sale',{transactionDate:'2026-09-20',dueDate:'2026-12-20',saleLines:[]},{entryDateDefaults:null});assert.equal(restored.Modal,'sale');assert.equal(restored.TransactionDate,'2026-09-20');
});
test('changing invoice date recalculates only automatic due dates; manual dates and receipts remain untouched',()=>{
 const start=page.indexOf('  function changeTransactionDate('),source=page.slice(start,page.indexOf('\n  function openSale()',start));
 for(const[modal,dueDateManual]of[['sale',false],['sale',true],['payment',false]]){const state={dueDate:'2026-12-15'},context={modal,dueDateManual,threeMonthDueDate,setTransactionDate:value=>state.date=value,setDueDate:value=>state.dueDate=value};new Function(...Object.keys(context),compile(source)+';changeTransactionDate("2026-09-01");')(...Object.values(context));assert.equal(state.date,'2026-09-01');assert.equal(state.dueDate,modal==='sale'&&!dueDateManual?threeMonthDueDate('2026-09-01'):'2026-12-15');}
 assert.match(page,/Use 3-month default/);assert.match(page,/setDueDate\(value\);setDueDateManual\(true\)/);assert.match(page,/setDueDate\(threeMonthDueDate\(transactionDate\)\);setDueDateManual\(false\)/);
});
test('snapshot derives defaults from full company/FY vouchers, not recent transactions; no migration or historical updates',async()=>{
 const api=await readFile('app/api/accounting/route.ts','utf8');assert.match(api,/select\("id,voucher_type,voucher_date,created_at,total/);assert.match(api,/entryDateDefaults:\{companyId:company.id,fiscalYearId:fiscalYear.id,\.\.\.latestEntryDates\(fiscalVouchers\|\|\[\]\)\}/);assert.match(page,/setEntryDateDefaults\(data.entryDateDefaults\|\|null\)/);
 assert.equal((page.match(/if\(cached\?\.entryDateDefaults\)applySnapshot\(cached\)/g)||[]).length,2,'Legacy cached snapshots must wait for fresh metadata rather than silently defaulting to today');
});
