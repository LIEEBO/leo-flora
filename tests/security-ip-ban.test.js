const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeIp,
  isValidIp,
  extractClientIp,
  mergeIpHistory,
  cfBlockIp,
} = require('../api/_lib/security');
const { validateName, validateEmailStrict } = require('../api/_lib/validator');
const { clearCatalogCookie } = require('../api/_lib/catalog_auth');

test('IP extraction prioritizes Cloudflare cf-connecting-ip and normalizes formats', () => {
  assert.equal(
    extractClientIp({
      headers: {
        'cf-connecting-ip': '203.0.113.45',
        'x-forwarded-for': '198.51.100.1, 10.0.0.1',
      },
    }),
    '203.0.113.45'
  );
  assert.equal(
    extractClientIp({
      headers: { 'x-forwarded-for': '198.51.100.8, 10.0.0.1' },
    }),
    '198.51.100.8'
  );
  assert.equal(normalizeIp('::ffff:192.0.2.10'), '192.0.2.10');
  assert.equal(normalizeIp('2001:db8::1'), '2001:db8::1');
  assert.equal(isValidIp('not-an-ip'), false);
  assert.equal(isValidIp('142.250.190.46'), true);
});

test('mergeIpHistory deduplicates and keeps valid IPs only', () => {
  const merged = mergeIpHistory(['1.1.1.1', 'bad-ip'], '1.1.1.1', '8.8.8.8', '::ffff:8.8.8.8');
  assert.deepEqual(merged, ['1.1.1.1', '8.8.8.8']);
});

test('validator blocks obvious test names and hello@gmail.com while allowing real buyers', async () => {
  assert.equal(validateName('Test').ok, false);
  assert.equal(validateName('test123').ok, false);
  assert.equal(validateName('测试').ok, false);
  assert.equal(validateName('Sarah Wedding Studio').ok, true);
  assert.equal(validateName('Contest Events LLC').ok, true);

  const fakeGmail = await validateEmailStrict('hello@gmail.com');
  assert.equal(fakeGmail.ok, false);
});

test('cfBlockIp reports not_configured cleanly when env vars are missing', async () => {
  const origToken = process.env.CLOUDFLARE_API_TOKEN;
  const origZone = process.env.CLOUDFLARE_ZONE_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  delete process.env.CLOUDFLARE_ZONE_ID;
  try {
    const res = await cfBlockIp('203.0.113.99', 'test');
    assert.equal(res.configured, false);
    assert.equal(res.synced, false);
    assert.equal(res.status, 'not_configured');
  } finally {
    if (origToken) process.env.CLOUDFLARE_API_TOKEN = origToken;
    if (origZone) process.env.CLOUDFLARE_ZONE_ID = origZone;
  }
});

test('clearCatalogCookie sets Max-Age=0 cookie header', () => {
  const headers = {};
  const mockRes = {
    getHeader: (k) => headers[k],
    setHeader: (k, v) => { headers[k] = v; },
  };
  clearCatalogCookie(mockRes, { headers: { host: 'www.leofaux.com' } });
  assert.match(headers['Set-Cookie'], /leofaux_catalog_token=;/);
  assert.match(headers['Set-Cookie'], /Max-Age=0/);
  assert.match(headers['Set-Cookie'], /Secure/);
});
