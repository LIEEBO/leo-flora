const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const quoteViewHandler = require('../api/quote-view');
const quoteSubmitHandler = require('../api/quote-submit');
const quoteManageHandler = require('../api/quote-manage');
const wishlistPushHandler = require('../api/wishlist-push');
const { _setStorageAdapterForTest } = require('../api/_lib/quote_store');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    end() { return this; },
  };
}

function setupInMemoryStore() {
  const mem = new Map();
  const master = {
    updated_at: new Date().toISOString(),
    items: [
      {
        sku: 'H001',
        status: 'active',
        name_zh: '单支玫瑰',
        name_en: 'Single Rose',
        name_ar: 'وردة مفردة',
        name_es: 'Rosa Suelta',
        name_th: 'ดอกกุหลาบก้านเดี่ยว',
        primary_cat: 'single',
        sub_cat: 'rose',
        tags: ['wedding'],
        base_price_rmb: 1.7,
        size_text: '50cm',
        qty_per_ctn: 200,
        inner_box: 50,
        cbm: 0.52,
        carton_dim_display: '130*50*80cm',
        unit_weight_g: 25,
        net_weight_kg: 5.0,
        gross_weight_kg: 8.0,
        moq_pcs: 200,
        moq_ctns: 1,
        image_url: 'https://www.leofaux.com/images/H001.jpg',
      },
      {
        sku: 'H002',
        status: 'active',
        name_zh: '秋牡丹把束',
        name_en: 'Autumn Peony Bouquet',
        name_ar: 'باقة فاوانيا',
        name_es: 'Ramo de Peonía',
        name_th: 'ช่อดอกโบตั๋น',
        primary_cat: 'bouquets',
        sub_cat: 'peony',
        tags: ['bestseller'],
        base_price_rmb: 10.0,
        size_text: '45cm',
        qty_per_ctn: 80,
        inner_box: 20,
        cbm: 0.62,
        carton_dim_display: '130*60*80cm',
        unit_weight_g: null,
        net_weight_kg: null,
        gross_weight_kg: null,
        moq_pcs: 240,
        moq_ctns: 3,
        image_url: 'https://www.leofaux.com/images/H002.jpg',
      },
      {
        sku: 'H999',
        status: 'restricted',
        name_zh: '胜德禁发款',
        name_en: 'Restricted Tree',
        primary_cat: 'trees',
        sub_cat: 'potted_tree',
        base_price_rmb: 99.0,
        qty_per_ctn: 2,
        moq_pcs: 6,
        moq_ctns: 3,
      },
    ],
  };
  mem.set('catalog/master.json', JSON.stringify(master));

  _setStorageAdapterForTest({
    async getJson(key, def = null) {
      if (!mem.has(key)) return def;
      return JSON.parse(mem.get(key));
    },
    async putJson(key, obj) {
      mem.set(key, JSON.stringify(obj));
    },
    async deleteKey(key) {
      mem.delete(key);
    },
    async notifyOrderEmail() {
      return { sent: true };
    },
    mem,
  });

  return mem;
}

test('Review Focus #4: blocks path traversal, expired, revoked, and passcode-protected tokens', async () => {
  const mem = setupInMemoryStore();

  // Path traversal attempt
  const resTraversal = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: '../catalog/master' }, headers: {} }, resTraversal);
  assert.equal(resTraversal.statusCode, 400);

  // Expired link
  mem.set('links/ExpiredTok123.json', JSON.stringify({
    token: 'ExpiredTok123',
    client_name: 'Old',
    expires_at: '2020-01-01T00:00:00.000Z',
    is_revoked: false,
    locked_prices: { H001: 1.7 },
  }));
  const resExp = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: 'ExpiredTok123' }, headers: {} }, resExp);
  assert.equal(resExp.statusCode, 410);

  // Passcode-protected link
  mem.set('links/SecretTok1234.json', JSON.stringify({
    token: 'SecretTok1234',
    client_name: 'VIP',
    access_code: '8899',
    expires_at: null,
    is_revoked: false,
    currency: 'USD',
    exchange_rate: 7.15,
    price_factor: 1.05,
    locked_prices: { H001: 1.7, H999: 99.0 },
  }));

  const resWrongCode = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: 'SecretTok1234', code: '0000' }, headers: {} }, resWrongCode);
  assert.equal(resWrongCode.statusCode, 403);
  assert.equal(resWrongCode.body.requires_code, true);

  const resRightCode = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: 'SecretTok1234', code: '8899' }, headers: {} }, resRightCode);
  assert.equal(resRightCode.statusCode, 200);

  // Zero base price / factor / restricted SKU leak!
  const serialized = JSON.stringify(resRightCode.body);
  assert.equal(serialized.includes('base_price_rmb'), false);
  assert.equal(serialized.includes('price_factor'), false);
  assert.equal(serialized.includes('locked_prices'), false);
  assert.equal(serialized.includes('H999'), false);
  assert.equal(resRightCode.body.items[0].unit_price, 0.25); // 1.7 * 1.05 / 7.15 -> $0.25
});

test('Review Focus #2 & #3: mobile link creation, integer cartons, USD rounding & trucking fee', async () => {
  setupInMemoryStore();
  process.env.AI_API_KEY = 'unit_test_admin_key';

  // Mobile / Cloud link creation when PC is shut down
  const resCreate = createMockRes();
  await quoteManageHandler({
    method: 'POST',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    body: {
      action: 'create',
      client_name: 'Bangkok Florist',
      lang: 'th',
      currency: 'USD',
      exchange_rate: 7.15,
      price_factor: 1.05,
      hangtag_mode: 'optional',
      hangtag_rmb_per_pc: 0.2145, // $0.03
      trucking_enabled: true,
      trucking_threshold_ctns: 3,
      trucking_fee_in_currency: 12.0,
      validity_days: 15,
    },
  }, resCreate);

  assert.equal(resCreate.statusCode, 200);
  const token = resCreate.body.link.token;
  assert.match(token, /^[A-Za-z0-9]{12}$/);

  // Fractional cartons rejected
  const resFrac = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      token,
      client_name: 'Bangkok Florist',
      contact: 'buyer@bkk.co.th | +66812345678',
      lines: [{ sku: 'H001', cartons: 1.5 }],
    },
  }, resFrac);
  assert.equal(resFrac.statusCode, 400);

  // 2 cartons (<3 threshold): 2 * 200 pcs * $0.25 = $100.00 + $12.00 trucking = $112.00
  const resOrder2 = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      token,
      client_name: 'Bangkok Florist',
      contact: 'buyer@bkk.co.th | +66812345678',
      optional_hangtag_selected: false,
      lines: [{ sku: 'H001', cartons: 2 }],
    },
  }, resOrder2);
  assert.equal(resOrder2.statusCode, 200);
  assert.equal(resOrder2.body.order.goods_amount, 100.00);
  assert.equal(resOrder2.body.order.trucking_fee_applied, 12.00);
  assert.equal(resOrder2.body.order.grand_total, 112.00);

  // 3 cartons (>=3 threshold): trucking waived -> 3 * 200 * $0.25 = $150.00
  const resOrder3 = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      token,
      client_name: 'Bangkok Florist',
      contact: 'buyer@bkk.co.th | +66812345678',
      optional_hangtag_selected: false,
      lines: [{ sku: 'H001', cartons: 3 }],
    },
  }, resOrder3);
  assert.equal(resOrder3.statusCode, 200);
  assert.equal(resOrder3.body.order.trucking_fee_applied, 0);
  assert.equal(resOrder3.body.order.grand_total, 150.00);

  // Revoke link via quote-manage -> subsequent view returns 410
  const resRevoke = createMockRes();
  await quoteManageHandler({
    method: 'PATCH',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    body: { token, action: 'revoke' },
  }, resRevoke);
  assert.equal(resRevoke.statusCode, 200);

  const resAfterRevoke = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: token }, headers: {} }, resAfterRevoke);
  assert.equal(resAfterRevoke.statusCode, 410);
});

test('Public repository secret scan: zero hardcoded credentials in leo-flora', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const checkFiles = [
    'api/_lib/quote_store.js',
    'api/quote-view.js',
    'api/quote-submit.js',
    'api/quote-manage.js',
    'quote.html',
    'quote-admin.html',
    'leads.html',
    'shop.html',
  ];
  const forbidden = ['sb_secret_', 'sk-39ad', 'lf_ai_2026', 'ptvnalbbgtbvokmd', 'A3283555a?'];
  for (const rel of checkFiles) {
    const fp = path.join(repoRoot, rel);
    if (!fs.existsSync(fp)) continue;
    const content = fs.readFileSync(fp, 'utf8');
    for (const secret of forbidden) {
      assert.equal(content.includes(secret), false, `Forbidden secret fragment found in ${rel}`);
    }
  }
});

test('Review fixes C1, C4, I1, I5, I6: admin email whitelist, zero-price guard, inquiries sync, and safe DOM handlers', async () => {
  const mem = setupInMemoryStore();
  let inquiriesRecorded = 0;

  // Inject an active item with 0 price into master catalog (C4)
  const master = JSON.parse(mem.get('catalog/master.json'));
  master.items.push({
    sku: 'HZERO',
    status: 'active',
    name_zh: '零元异常款',
    name_en: "Baby's Breath Zero",
    primary_cat: 'single',
    sub_cat: 'other',
    base_price_rmb: 0,
    qty_per_ctn: 100,
    moq_pcs: 300,
    moq_ctns: 3,
  });
  mem.set('catalog/master.json', JSON.stringify(master));

  _setStorageAdapterForTest({
    async getJson(key, def = null) { return mem.has(key) ? JSON.parse(mem.get(key)) : def; },
    async putJson(key, obj) { mem.set(key, JSON.stringify(obj)); },
    async deleteKey(key) { mem.delete(key); },
    async notifyOrderEmail() { return { sent: true }; },
    async recordInquiryRow() { inquiriesRecorded += 1; return { ok: true }; },
    mem,
  });

  // C1: Non-admin authenticated user email MUST be rejected with 403!
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'u2', email: 'intruder@example.com' }),
        text: async () => JSON.stringify({ id: 'u2', email: 'intruder@example.com' }),
      };
    }
    throw new Error('Unexpected fetch: ' + url);
  };
  try {
    const resIntruder = createMockRes();
    await quoteManageHandler({
      method: 'GET',
      headers: { authorization: 'Bearer fake_user_jwt' },
      query: {},
    }, resIntruder);
    assert.equal(resIntruder.statusCode, 403);
  } finally {
    global.fetch = origFetch;
  }

  // C4: Zero-price item excluded from created link & quote-view!
  process.env.AI_API_KEY = 'unit_test_admin_key';
  const resCreate = createMockRes();
  await quoteManageHandler({
    method: 'POST',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    body: { client_name: 'Safe Test', currency: 'USD', exchange_rate: 7.15 },
  }, resCreate);
  const tok = resCreate.body.link.token;

  const resView = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: tok }, headers: {} }, resView);
  assert.equal(resView.body.items.some((x) => x.sku === 'HZERO'), false);

  // I6: Submitting an order also calls recordInquiryRow for CRM integration!
  const resOrd = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      token: tok,
      client_name: 'Safe Test',
      contact: 'safe@example.com',
      lines: [{ sku: 'H001', cartons: 3 }],
    },
  }, resOrd);
  assert.equal(resOrd.statusCode, 200);
  assert.equal(inquiriesRecorded, 1);

  // I1 & I5 static HTML verification on quote.html
  const quoteHtml = fs.readFileSync(path.resolve(__dirname, '../quote.html'), 'utf8');
  assert.equal(quoteHtml.includes("openLightbox('${"), false, 'Must not interpolate raw strings in onclick openLightbox');
  assert.equal(quoteHtml.includes("{ header: 'Item No.', key: 'sku'"), false, 'Must not set header on ws.columns before row 1 title merge');
});

test('Live FX rates & THB Thai Baht pricing across quote-manage, quote-view, and quote-submit', async () => {
  setupInMemoryStore();
  process.env.AI_API_KEY = 'unit_test_admin_key';

  // 1. quote-manage catalog_summary includes live_fx (usd_cny & cny_thb)
  const resSummary = createMockRes();
  await quoteManageHandler({
    method: 'GET',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    query: { mode: 'catalog_summary' },
  }, resSummary);
  assert.equal(resSummary.statusCode, 200);
  assert.equal(typeof resSummary.body.live_fx?.usd_cny, 'number');
  assert.equal(resSummary.body.live_fx.usd_cny > 5 && resSummary.body.live_fx.usd_cny < 9, true);
  assert.equal(typeof resSummary.body.live_fx?.cny_thb, 'number');
  assert.equal(resSummary.body.live_fx.cny_thb > 3 && resSummary.body.live_fx.cny_thb < 8, true);

  // 2. Create THB quotation (1 RMB = 5.10 THB): H002 base_price_rmb = 10.0 -> 51.00 THB, hangtag 0.20 * 5.10 = 1.02 THB
  const resThb = createMockRes();
  await quoteManageHandler({
    method: 'POST',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    body: {
      client_name: 'Chiang Mai Decor',
      lang: 'th',
      currency: 'THB',
      exchange_rate: 5.10,
      price_factor: 1.0,
      hangtag_mode: 'optional',
      hangtag_rmb_per_pc: 0.20,
      trucking_enabled: true,
      trucking_threshold_ctns: 3,
      trucking_fee_in_currency: 400,
      skus: ['H002'],
    },
  }, resThb);
  assert.equal(resThb.statusCode, 200);
  const thbTok = resThb.body.link.token;

  // 3. quote-view returns THB prices, optional hangtag in THB, AND live_fx for customer FX banner
  const resView = createMockRes();
  await quoteViewHandler({ method: 'GET', query: { s: thbTok }, headers: {} }, resView);
  assert.equal(resView.statusCode, 200);
  assert.equal(resView.body.quoteMeta.currency, 'THB');
  assert.equal(resView.body.quoteMeta.optional_hangtag_fee_per_pc, 1.02);
  assert.equal(typeof resView.body.quoteMeta.live_fx?.usd_cny, 'number');
  assert.equal(resView.body.items[0].unit_price, 51.00);

  // 4. quote-submit calculates THB order accurately (1 carton * 80 pcs * 51.00 = 4080 + 400 trucking = 4480 THB)
  const resSub = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      token: thbTok,
      client_name: 'Chiang Mai Decor',
      contact: '+66899999999',
      optional_hangtag_selected: false,
      lines: [{ sku: 'H002', cartons: 1 }],
    },
  }, resSub);
  assert.equal(resSub.statusCode, 200);
  assert.equal(resSub.body.order.currency, 'THB');
  assert.equal(resSub.body.order.goods_amount, 4080.00);
  assert.equal(resSub.body.order.trucking_fee_applied, 400.00);
  assert.equal(resSub.body.order.grand_total, 4480.00);
});

test('Silent Excel export capture works without contact/name, defaults client_name, and never leaks internal_pricing', async () => {
  const mem = setupInMemoryStore();
  process.env.AI_API_KEY = 'unit_test_admin_key';

  const resCreate = createMockRes();
  await quoteManageHandler({
    method: 'POST',
    headers: { 'x-api-key': 'unit_test_admin_key' },
    body: {
      client_name: 'Dubai Buyer Co.',
      lang: 'en',
      currency: 'USD',
      exchange_rate: 7.0,
      price_factor: 1.08,
      skus: ['H001'],
    },
  }, resCreate);
  assert.equal(resCreate.statusCode, 200);
  const tok = resCreate.body.link.token;

  // Normal submit without contact still fails with 400
  const resNormalFail = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: { token: tok, client_name: '', contact: '', lines: [{ sku: 'H001', cartons: 1 }] },
  }, resNormalFail);
  assert.equal(resNormalFail.statusCode, 400);

  // Silent excel_export succeeds even with empty client_name & contact
  const resSilent = createMockRes();
  await quoteSubmitHandler({
    method: 'POST',
    headers: {},
    body: {
      source: 'excel_export',
      token: tok,
      client_name: '',
      contact: '',
      lines: [{ sku: 'H001', cartons: 2 }],
    },
  }, resSilent);
  assert.equal(resSilent.statusCode, 200);
  assert.equal(resSilent.body.ok, true);
  assert.equal(resSilent.body.order.source, 'excel_export');
  assert.equal(resSilent.body.order.client_name, 'Dubai Buyer Co.');
  assert.equal(resSilent.body.order.contact, '(客户导出Excel自动回传)');
  // Zero leak of internal_pricing to buyer browser
  assert.equal('internal_pricing' in resSilent.body.order, false);
  // Archived order in private store retains both source and internal_pricing
  const saved = JSON.parse(mem.get(`orders/${resSilent.body.order.order_id}.json`));
  assert.equal(saved.source, 'excel_export');
  assert.equal(saved.internal_pricing.price_factor, 1.08);
});

test('Website shop wishlist push archives to wishlists/ with geo headers and rejects empty items', async () => {
  const mem = setupInMemoryStore();

  const resEmpty = createMockRes();
  await wishlistPushHandler({
    method: 'POST',
    headers: {},
    body: { customer_name: 'Alice', items: [] },
  }, resEmpty);
  assert.equal(resEmpty.statusCode, 400);

  const resOk = createMockRes();
  await wishlistPushHandler({
    method: 'POST',
    headers: {
      'x-vercel-ip-country': 'GB',
      'x-vercel-ip-city': 'London',
    },
    body: {
      channel: 'excel',
      lang: 'en',
      customer_name: 'London Blooms',
      email: 'buyer@londonblooms.co.uk',
      phone: '+447700900123',
      note: 'Need wedding roses ASAP',
      items: [
        { sku: 'h001', name_zh: '单支玫瑰', name_en: 'Single Rose', size: '50cm', qty: 300 },
        { sku: 'H002', name_zh: '秋牡丹把束', name_en: 'Autumn Peony Bouquet', qty: 120 },
      ],
    },
  }, resOk);

  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body.ok, true);
  assert.match(resOk.body.wishlist_id, /^WL-\d{8}-[A-F0-9]{6}$/);

  const saved = JSON.parse(mem.get(`wishlists/${resOk.body.wishlist_id}.json`));
  assert.equal(saved.channel, 'excel');
  assert.equal(saved.customer_name, 'London Blooms');
  assert.equal(saved.country, 'GB');
  assert.equal(saved.city, 'London');
  assert.equal(saved.total_styles, 2);
  assert.equal(saved.total_qty, 420);
  assert.equal(saved.items[0].sku, 'H001');

  const idx = JSON.parse(mem.get('wishlists/_index.json'));
  assert.equal(idx.length, 1);
  assert.equal(idx[0].wishlist_id, resOk.body.wishlist_id);
});


