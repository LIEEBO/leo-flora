const crypto = require('crypto');

const COOKIE_NAME = 'leofaux_catalog_token';
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function getSigningSecret() {
  const secret = (process.env.TOKEN_SIGNING_SECRET || '').trim();
  if (!secret) {
    throw new Error('TOKEN_SIGNING_SECRET is not configured in Vercel Environment Variables.');
  }
  return secret;
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signPayload(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function createCatalogToken(lead) {
  const secret = getSigningSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    lid: lead && lead.id ? String(lead.id) : null,
    email: lead && lead.email ? String(lead.email).trim().toLowerCase() : '',
    name: lead && lead.name ? String(lead.name).trim().slice(0, 80) : '',
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return map;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

function verifyCatalogToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'missing_token' };
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) {
    return { valid: false, reason: 'malformed_token' };
  }
  const payloadB64 = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!payloadB64 || !providedSig) {
    return { valid: false, reason: 'malformed_token' };
  }

  let secret;
  try {
    secret = getSigningSecret();
  } catch {
    return { valid: false, reason: 'server_misconfigured' };
  }

  const expectedSig = signPayload(payloadB64, secret);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return { valid: false, reason: 'invalid_payload' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { valid: false, reason: 'expired' };
  }
  if (!payload.email) {
    return { valid: false, reason: 'missing_identity' };
  }

  return { valid: true, payload };
}

function verifyCatalogRequest(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  return verifyCatalogToken(token);
}

function setCatalogCookie(res, req, lead) {
  const token = createCatalogToken(lead);
  const host = (req && req.headers && req.headers.host) || '';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (!isLocal) attrs.push('Secure');

  const existing = res.getHeader('Set-Cookie');
  const cookieStr = attrs.join('; ');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [existing, cookieStr]);
  }
  return token;
}

function clearCatalogCookie(res, req) {
  const host = (req && req.headers && req.headers.host) || '';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const attrs = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (!isLocal) attrs.push('Secure');
  const cookieStr = attrs.join('; ');
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [existing, cookieStr]);
  }
}

module.exports = {
  COOKIE_NAME,
  TOKEN_TTL_SECONDS,
  createCatalogToken,
  verifyCatalogToken,
  verifyCatalogRequest,
  setCatalogCookie,
  clearCatalogCookie,
};
