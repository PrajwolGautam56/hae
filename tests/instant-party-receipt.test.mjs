import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const encode = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const js = async path => compile(await readFile(path, 'utf8'));
const { accountingEntryTarget } = await import(encode(await js('lib/invoice-entry-flow.ts')));

test('only the active form selects an update target; a cancelled product edit cannot turn a new receipt into PUT', () => {
  for (const type of ['payment', 'sale']) {
    assert.deepEqual(accountingEntryTarget(type, '', 'stale-product'), { method: 'POST', voucherId: undefined, productId: undefined });
    assert.deepEqual(accountingEntryTarget(type, 'voucher', 'stale-product'), { method: 'PUT', voucherId: 'voucher', productId: undefined });
  }
  for (const type of ['purchase', 'expense', 'party', null])
    assert.deepEqual(accountingEntryTarget(type, 'stale-voucher', 'stale-product'), { method: 'POST', voucherId: undefined, productId: undefined });
  assert.deepEqual(accountingEntryTarget('product', 'stale-voucher', 'product'), { method: 'PUT', voucherId: undefined, productId: 'product' });
  assert.equal(accountingEntryTarget('product', 'stale-voucher', '').method, 'POST');
});

test('real form open handlers clear opposite edit IDs, including product Edit → Cancel → new receipt', async () => {
  const page = await readFile('app/page.tsx', 'utf8');
  const state = { EditingVoucherId: 'old-receipt', EditingProductId: '' };
  const context = {
    company: { id: 'ag' }, currentMember: { id: 'member-ag' },
    fiscalYear: { id: 'fy-ag', start_ad: '2026-07-17', end_ad: '2027-07-16' }, today: '2026-11-29',
    entryDateDefaults: { companyId: 'ag', fiscalYearId: 'fy-ag' },
    members: [], moneyAccounts: [], defaultVoucherDate: () => '2026-11-29',
    invoiceDraftKey: () => null, loadInvoiceDraft: () => null, threeMonthDueDate: () => '2027-02-28', emptySaleLine: () => ({}),
  };
  function run(name, end, args = '') {
    const start = page.indexOf(`  function ${name}(`);
    const source = page.slice(start, page.indexOf(end, start));
    const params = { ...context };
    for (const [, setter] of source.matchAll(/\b(set[A-Z]\w*)\(/g)) params[setter] = value => { state[setter.slice(3)] = value; };
    new Function(...Object.keys(params), compile(source) + `;${name}(${args});`)(...Object.values(params));
  }
  run('editProduct', '\n  function openProduction(', '{id:"product",name:"Oil"}');
  assert.equal(state.EditingProductId, 'product'); assert.equal(state.EditingVoucherId, '');
  state.Modal = null; // Same state transition as the dialog's Cancel/X button.
  run('openPayment', '\n  function openModuleModal(');
  assert.equal(state.Modal, 'payment'); assert.equal(state.EditingProductId, ''); assert.equal(state.EditingVoucherId, '');
  state.EditingProductId = 'product';
  run('openSale', '\n  useEffect(() => {');
  assert.equal(state.EditingProductId, ''); assert.equal(state.EditingVoucherId, '');
  for (const kind of ['purchase', 'expense', 'party', 'product']) {
    state.EditingProductId = 'product'; state.EditingVoucherId = 'old-receipt';
    run('openModuleModal', '\n  function editProduct(', JSON.stringify(kind));
    assert.equal(state.EditingProductId, ''); assert.equal(state.EditingVoucherId, '');
  }
});

test('the real receipt request includes company context and excludes stale product edits and sales lines', async () => {
  const page = await readFile('app/page.tsx', 'utf8');
  const start = page.indexOf('    const entryTarget = accountingEntryTarget(');
  const source = page.slice(start, page.indexOf('    const data = await response.json();', start));
  let sent;
  const context = {
    accountingEntryTarget, modal: 'payment', editingVoucherId: '', editingProductId: 'stale-product',
    company: { id: 'ag' }, fiscalYear: { id: 'fy-ag' }, currentMember: { id: 'member-ag' },
    party: undefined, newPartyName: 'New advance customer', isCancelledSale: false,
    amount: '200', particulars: '', cancellationReason: '', paymentMode: 'Cash', handledBy: 'member-ag', moneyAccountId: 'wallet-ag',
    chequeNo: '', chequeBank: '', chequeExchangeDate: '', transactionDate: '2026-11-29', dueDate: '',
    validLines: [{ productId: 'foreign-sales-product', name: 'Old sales item', quantity: 1, rate: 100 }],
    taxPercent: 13, billCategory: 'vat', supplierBillNo: '', discountPercent: 0, entityName: 'Old product name',
    sku: '', unit: 'pcs', salePrice: '', purchasePrice: '', mrp: '', openingStock: '', openingBalance: '', openingSide: 'debit',
    productType: 'finished_good', place: '', phone: '', taxNo: '',
    fetch: async (url, options) => { sent = { url, ...options, body: JSON.parse(options.body) }; return {}; },
  };
  await new (Object.getPrototypeOf(async function () {}).constructor)(...Object.keys(context), compile(source))(...Object.values(context));
  assert.equal(sent.method, 'POST');
  assert.equal(sent.body.companyId, 'ag');
  assert.equal(sent.body.partyName, 'New advance customer');
  assert.equal(sent.body.partyId, undefined);
  assert.equal(sent.body.productId, undefined);
  assert.equal(sent.body.voucherId, undefined);
  assert.deepEqual(sent.body.lines, []);
});

// Run the real accounting POST/PUT and company-ownership checks against an in-memory
// Supabase adapter. No credentials, external network, production writes or SMS.
const adapter = encode(`
export const state = { selected: 'ag', authorized: true, tables: {}, writes: [], calls: [] };
export const NextResponse = { json: (body, options) => new Response(JSON.stringify(body), options) };
export const requireFeature = async () => {};
export const getSelectedBusinessCompany = async () => ({ id: state.selected });
export const getCurrentMember = async (db, companyId) => state.authorized ? ({ id: 'member-' + companyId, role: 'admin' }) : null;
export const adToBsParts = () => ({}), bsMonths = [], latestEntryDates = () => ({}), buildOverviewMonths = () => [];
export const allReportRows = async () => { throw Error('Minimal acknowledgement must not load snapshot'); };
class Query {
  constructor(table) { this.table = table; this.filters = []; this.action = 'read'; }
  select() { return this; }
  eq(key, value) { this.filters.push(row => row[key] === value); return this; }
  in(key, values) { this.filters.push(row => values.includes(row[key])); return this; }
  order() { return this; }
  insert(values) { this.action = 'insert'; this.values = values; return this; }
  update(values) { this.action = 'update'; this.values = values; return this; }
  upsert(values) { this.action = 'upsert'; this.values = values; return this; }
  single() { return this.result(true); }
  maybeSingle() { return this.result(true); }
  then(resolve, reject) { return this.result(false).then(resolve, reject); }
  async result(single) {
    const table = state.tables[this.table] ||= [];
    let rows = table.filter(row => this.filters.every(filter => filter(row)));
    if (this.action === 'insert' || this.action === 'upsert') {
      const duplicate = table.find(row => row.company_id === this.values.company_id && row.name === this.values.name);
      if (duplicate && this.action === 'insert') return { data: null, error: { code: '23505' } };
      if (!duplicate) {
        const row = { id: this.table + '-' + (table.length + 1), ...this.values };
        table.push(row); rows = [row]; state.writes.push({ table: this.table, action: this.action, row });
      } else rows = [duplicate];
    } else if (this.action === 'update') {
      rows.forEach(row => Object.assign(row, this.values));
      state.writes.push({ table: this.table, action: this.action, values: this.values });
    }
    return { data: single ? rows[0] || null : rows, error: null };
  }
}
export const getSupabaseAdmin = () => ({
  from: table => new Query(table),
  rpc: async (name, args) => {
    state.calls.push({ name, args });
    if (name === 'record_accounting_voucher') {
      const id = 'receipt-' + (state.tables.vouchers.length + 1);
      state.tables.vouchers.push({ id, company_id: args.p_company_id, ...args });
      return { data: { id, voucher_no: id, sequence_no: state.tables.vouchers.length }, error: null };
    }
    return { data: null, error: null };
  },
});
`);
const ownership = encode(await js('lib/company-ownership.ts'));
const mutation = encode(await js('lib/mutation-response.ts'));
const route = (await js('app/api/accounting/route.ts')).replace(/from "([^"]+)"/g, (_, name) =>
  `from ${JSON.stringify(name.endsWith('/company-ownership') ? ownership : name.endsWith('/mutation-response') ? mutation : adapter)}`);
const { POST, PUT } = await import(encode(route));
const { state } = await import(adapter);

function reset() {
  state.selected = 'ag'; state.authorized = true; state.writes = []; state.calls = [];
  state.tables = {
    fiscal_years: ['ag', 'hamro'].map(id => ({ id: 'fy-' + id, company_id: id, status: 'open', start_ad: '2026-07-17', end_ad: '2027-07-16' })),
    team_members: ['ag', 'hamro'].map(id => ({ id: 'member-' + id, company_id: id })),
    money_accounts: ['ag', 'hamro'].map(id => ({ id: 'wallet-' + id, company_id: id, active: true })),
    products: [{ id: 'product-hamro', company_id: 'hamro', name: 'Existing oil' }],
    parties: [], vouchers: [],
  };
}
const input = (company = 'ag', overrides = {}) => ({
  type: 'payment', companyId: company, fiscalYearId: 'fy-' + company, partyName: 'New customer',
  amount: 200, paymentMode: 'Cash', handledBy: 'member-' + company, moneyAccountId: 'wallet-' + company,
  date: '2026-11-29', ...overrides,
});
const request = (body, method = 'POST') => new Request('https://hamro.example/api/accounting', {
  method, headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(body),
});

test('two companies in one workspace can each instantly add a same-name party and receive advance payments', async () => {
  reset();
  for (const company of ['ag', 'hamro']) {
    state.selected = company;
    const response = await POST(request(input(company)));
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
    assert.equal((await response.json()).saved, true);
    const party = state.tables.parties.find(row => row.company_id === company);
    const saved = state.tables.vouchers.at(-1);
    assert.equal(party.name, 'New customer'); assert.equal(party.phone, ''); assert.equal(party.tax_no, null);
    assert.equal(saved.p_company_id, company); assert.equal(saved.p_party_id, party.id);
    assert.equal(saved.p_type, 'receipt'); assert.equal(saved.p_generated_by, 'member-' + company);
    assert.equal(saved.p_handled_by, 'member-' + company); assert.equal(saved.p_money_account_id, 'wallet-' + company);
  }
  assert.equal(state.tables.parties.length, 2);
  assert.notEqual(state.tables.parties[0].id, state.tables.parties[1].id);
  assert.equal(state.tables.vouchers.length, 2);
});

test('an inline duplicate uses the existing same-company party without overwriting contact details', async () => {
  reset();
  state.tables.parties.push({ id: 'existing-party', company_id: 'ag', name: 'New customer', phone: '9841000000', tax_no: '123456789', place: 'Butwal' });
  const response = await POST(request(input()));
  assert.equal(response.status, 201);
  assert.equal(state.tables.parties.length, 1);
  assert.equal(state.tables.vouchers[0].p_party_id, 'existing-party');
  assert.equal(state.tables.parties[0].phone, '9841000000'); assert.equal(state.tables.parties[0].tax_no, '123456789');
  assert.equal(state.writes.length, 0);
});

test('company switches and foreign fiscal years fail before inline party or receipt writes', async () => {
  for (const body of [input('hamro'), input('ag', { companyId: 'hamro' }), input('ag', { fiscalYearId: 'missing-year' })]) {
    reset();
    const response = await POST(request(body));
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /company/i);
    assert.equal(state.writes.length, 0); assert.equal(state.calls.length, 0);
  }
  reset();
  const response = await PUT(request(input('hamro', { type: 'product', productId: 'product-hamro', productName: 'Changed name' }), 'PUT'));
  assert.equal(response.status, 409); assert.equal(state.writes.length, 0);
});

test('foreign party, collector, account and invoice products are rejected before creating an inline party', async () => {
  for (const override of [{ partyId: 'foreign-party' }, { handledBy: 'member-hamro' }, { moneyAccountId: 'wallet-hamro' },
    { type: 'sale', lines: [{ product_id: 'product-hamro', name: 'Oil', quantity: 1, rate: 200 }] }]) {
    reset();
    const response = await POST(request(input('ag', override)));
    assert.equal(response.ok, false);
    assert.match((await response.json()).error, /another company|selected company/);
    assert.equal(state.writes.length, 0); assert.equal(state.calls.length, 0);
  }
});

test('irrelevant stale sales products do not block a new receipt; a cheque receipt needs no receiving account', async () => {
  reset();
  let response = await POST(request(input('ag', { lines: [{ product_id: 'product-hamro' }] })));
  assert.equal(response.status, 201);
  response = await POST(request(input('ag', {
    partyName: 'Cheque customer', paymentMode: 'Cheque', moneyAccountId: '',
    chequeNo: '123456', chequeBank: 'Test Bank', chequeExchangeDate: '2026-12-01',
  })));
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
  assert.equal(state.tables.vouchers.at(-1).p_money_account_id, null);
  assert.equal(state.tables.vouchers.at(-1).p_movement_status, 'pending');
  assert.equal(state.tables.vouchers.at(-1).cheque_no, '123456');
});

test('a legacy stale product ID cannot mutate a product through a receipt update request', async () => {
  reset(); state.selected = 'hamro';
  const response = await PUT(request(input('hamro', { productId: 'product-hamro', productName: 'Wrong update' }), 'PUT'));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Editable voucher/);
  assert.equal(state.writes.length, 0);
  assert.equal(state.tables.products[0].name, 'Existing oil');
});

test('an unauthenticated receipt request cannot create an inline party', async () => {
  reset(); state.authorized = false;
  const response = await POST(request(input()));
  assert.equal(response.status, 401);
  assert.equal(state.writes.length, 0); assert.equal(state.calls.length, 0);
});
