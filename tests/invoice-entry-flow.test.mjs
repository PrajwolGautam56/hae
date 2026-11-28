import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import{entryDateModule}from'./support/entry-date-modules.mjs';
const{threeMonthDueDate,rememberVoucherDate}=entryDateModule;

const source = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const transpile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const compile = code => import(`data:text/javascript;base64,${Buffer.from(transpile(code)).toString('base64')}`);
const { continueSalesEntry, continueReceiptEntry, nextInvoicePreview, saleNumberKey, salesNumberPreview } = await compile(await source('lib/invoice-entry-flow.ts'));
const { accountingMutationResponse } = await compile(await source('lib/mutation-response.ts'));

test('only a new sale continues into another invoice', () => {
  assert.equal(continueSalesEntry('sale', ''), true);
  assert.equal(continueSalesEntry('sale', 'existing-id'), false);
  for (const type of ['purchase', 'payment', 'expense', 'party', 'product', null]) {
    assert.equal(continueSalesEntry(type, ''), false);
  }
});

test('only a new payment receipt continues; editing a receipt does not start another', () => {
  assert.equal(continueReceiptEntry('payment',''),true);
  assert.equal(continueReceiptEntry('payment','receipt-id'),false);
  for(const type of ['sale','purchase','expense','party','product',null])assert.equal(continueReceiptEntry(type,''),false);
});

test('next invoice preview advances the committed sequence, not a stale client number', () => {
  assert.equal(nextInvoicePreview(3), 4);
  assert.equal(nextInvoicePreview('12'), 13);
  for (const value of [undefined, null, '', 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.equal(nextInvoicePreview(value), null);
  }
});

test('save acknowledgement returns the committed invoice without loading the register', async () => {
  const savedRecord = { id: 'invoice-3', number: 'INV-2083/84-0003', sequence: 3 };
  const result = await accountingMutationResponse('return=minimal', 'fy', () => { throw new Error('Must not load snapshot'); }, savedRecord);
  assert.deepEqual(result.savedRecord, savedRecord);
  assert.equal(result.saved, true);
});

// Exercise the actual page's response-handling code with state setters and network
// effects replaced by a harness; no production database or browser credentials.
const page = await source('app/page.tsx');
const responseHandler = page.slice(page.indexOf('    const data = await response.json();', page.indexOf('const response = await fetch("/api/accounting",')),
  page.indexOf('\n  function changeTransactionDate('));
const handlerBody = responseHandler.slice(0, responseHandler.lastIndexOf('\n  }'));
async function runSaveResponse({ type = 'sale', editing = '', ok = true, cancelled = false, series = 'standard', mode='Cash',status=ok?201:400,refreshFailed=false } = {}) {
  const state = { modal: type, formParty: 'Old party', partySearch:'Old party', amount:'500', particulars:'Old note', chequeNo:'CHQ123', chequeBank:'Old Bank',chequeExchangeDate:'2026-12-15',paymentMode:mode,handledBy:'collector',moneyAccountId:'selected-account',transactionDate:'2026-11-28',saleLines: [{ name: 'Old item' }], discountPercent: 10, nextNumbers: { sale: 3, receipt: 7 }, reportVersion: 0 };
  const effects = [];
  const context = {
    modal: type, editingVoucherId: editing, kind: 'Invoice', isCancelledSale: cancelled,company:{id:'company-a'},fiscalYear:{id:'fy'},
    paymentMode:mode,transactionDate:'2026-11-28',
    response: { ok,status, json: async () => ok ? { saved: true, refreshRequired: true, fiscalYearId: 'fy', savedRecord: { sequence: type==='payment'?7:3, number: type==='payment'?'7':series === 'non_vat' ? 'NB 3' : '3', series } } : { error: 'Stock unavailable' } },
    continueSalesEntry, continueReceiptEntry, nextInvoicePreview, saleNumberKey,
    threeMonthDueDate,rememberVoucherDate,
    emptySaleLine: () => ({ name: '', quantity: 1, rate: 0 }),
    clearReportCache() {}, invalidateClientCache() {},
    draftKey: null, clearInvoiceDraft() {},
    refreshSavedAccounting: async () => {effects.push('refresh');if(refreshFailed)state.snapshotSync='failed';},
    refreshChequeCounts: async () => {}, applySnapshot() {},
    requestAnimationFrame: callback => callback(),
    invoiceScroll: { current: { scrollTo: () => effects.push('scroll') } },
    salesPartyInput: { current: { focus: () => effects.push('focus') } },
  };
  for (const [, setter] of handlerBody.matchAll(/\b(set[A-Z]\w*)\(/g)) {
    const key = setter[3].toLowerCase() + setter.slice(4);
    context[setter] = value => { state[key] = typeof value === 'function' ? value(state[key]) : value; };
  }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(...Object.keys(context), transpile(handlerBody))(...Object.values(context));
  return { state, effects };
}

test('saved sale keeps the editor open, clears the old draft, focuses party and previews bill 4', async () => {
  const { state, effects } = await runSaveResponse();
  assert.equal(state.modal, 'sale');
  assert.equal(state.formParty, '');
  assert.equal(state.discountPercent, 0);
  assert.deepEqual(state.saleLines, [{ name: '', quantity: 1, rate: 0 }]);
  assert.deepEqual(state.nextNumbers, { sale: 4, receipt: 7 });
  assert.equal(state.lastSavedSale, '3');
  assert.equal(state.dueDate,threeMonthDueDate('2026-11-28'));
  assert.equal(state.dueDateManual,false);
  assert.equal(state.particulars, '');
  assert.equal(state.phone, '');
  assert.equal(state.transactionDate,'2026-11-28');
  assert.equal('taxPercent' in state, false);
  assert.equal('billCategory' in state, false);
  assert.deepEqual(effects, ['refresh', 'scroll', 'focus']);
  assert.deepEqual(state.entryDateDefaults,{companyId:'company-a',fiscalYearId:'fy',sale:'2026-11-28',receipt:null});
});

test('reserving a cancelled number resets to a normal next bill and preserves the sequence', async () => {
  const {state} = await runSaveResponse({cancelled:true});
  assert.equal(state.modal,'sale');
  assert.equal(state.cancelledSale,false);
  assert.equal(state.nextNumbers.sale,4);
  assert.equal(state.lastSavedSale,null);
  assert.match(state.notice,/Bill #3 cancelled/);
});

test('non-VAT batch entry advances only the NB preview, including cancelled NB bills', async () => {
  for(const cancelled of [false,true]) {
    const {state}=await runSaveResponse({series:'non_vat',cancelled});
    assert.equal(state.nextNumbers.sale,3);
    assert.equal(state.nextNumbers.sale_non_vat,4);
    assert.equal(salesNumberPreview(state.nextNumbers,'non_vat'),'NB 4');
    assert.equal(salesNumberPreview(state.nextNumbers,'vat'),'3');
    if(!cancelled)assert.equal(state.lastSavedSale,'NB 3');
  }
});

test('editing sales/receipts and saving other voucher types still closes the editor', async () => {
  for (const options of [{ editing: 'invoice-3' }, { type: 'payment',editing:'receipt-7' }, { type: 'purchase' }]) {
    const { state, effects } = await runSaveResponse(options);
    assert.equal(state.modal, null);
    assert.equal(effects.includes('focus'), false);
    assert.equal(state.reportVersion,1,'A report still open behind a receipt editor must refresh after the committed payment');
  }
});

test('saved receipt stays open, clears payer/amount/cheque details and advances only the receipt number',async()=>{
 for(const mode of ['Cash','Bank transfer','QR','Cheque']){
  const{state,effects}=await runSaveResponse({type:'payment',mode});
  assert.equal(state.modal,'payment');assert.equal(state.formParty,'');assert.equal(state.partySearch,'');assert.equal(state.amount,'');assert.equal(state.particulars,'');
  assert.equal(state.chequeNo,'');assert.equal(state.chequeBank,'');assert.equal(state.chequeExchangeDate,mode==='Cheque'?'2026-11-28':'');
  assert.equal(state.paymentMode,mode);assert.equal(state.moneyAccountId,'selected-account');assert.equal(state.handledBy,'collector');assert.equal(state.transactionDate,'2026-11-28');
  assert.deepEqual(state.nextNumbers,{sale:3,receipt:8});assert.equal(state.lastSavedReceipt,'7');assert.equal(state.reportVersion,1);assert.deepEqual(effects,['refresh','scroll','focus']);assert.match(state.notice,/Ready for the next receipt/);
 }
});

test('denied receipt saves retain all input; a failed post-save refresh does not ask users to resubmit the saved receipt',async()=>{
 for(const status of [400,401,403,500]){
  const{state,effects}=await runSaveResponse({type:'payment',mode:'Cheque',ok:false,status});
  assert.equal(state.modal,'payment');assert.equal(state.formParty,'Old party');assert.equal(state.amount,'500');assert.equal(state.chequeNo,'CHQ123');assert.equal(state.chequeBank,'Old Bank');assert.equal(state.chequeExchangeDate,'2026-12-15');assert.equal(state.nextNumbers.receipt,7);assert.equal(state.reportVersion,0);assert.deepEqual(effects,[]);
 }
 const{state}=await runSaveResponse({type:'payment',refreshFailed:true});assert.equal(state.modal,'payment');assert.equal(state.lastSavedReceipt,'7');assert.equal(state.snapshotSync,'failed');assert.equal(state.amount,'');
 assert.match(page,/Your receipt is already saved\. Retry the balance refresh, not the receipt entry/);
 assert.match(page,/disabled=\{saving \|\| snapshotSync !== "idle"\}/);
 assert.match(page,/Save & next receipt/);assert.match(page,/lastSavedReceipt === null \|\| snapshotSync !== "idle"/);
});

test('rejected save preserves the draft and number without refreshing or closing', async () => {
  const { state, effects } = await runSaveResponse({ ok: false });
  assert.equal(state.modal, 'sale');
  assert.equal(state.formParty, 'Old party');
  assert.deepEqual(state.saleLines, [{ name: 'Old item' }]);
  assert.equal(state.nextNumbers.sale, 3);
  assert.equal(state.notice, 'Stock unavailable');
  assert.equal(state.reportVersion,0);
  assert.deepEqual(effects, []);
});

test('repeated invoice saves restart a dismissible confirmation while refresh failures stay visible', () => {
  assert.match(page, /setNoticeVersion\(version => version \+ 1\)/);
  assert.match(page, /setNotice\(current => current === notice \? "" : current\)/);
  assert.match(page, /\[notice, noticeVersion\]/);
  assert.match(page, /lastSavedSale === null \|\| snapshotSync !== "idle"/);
  assert.match(page, /setLastSavedSale\(null\)/);
  assert.match(page, /aria-label="Dismiss notification"/);
});
