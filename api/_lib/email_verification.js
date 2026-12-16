const crypto = require('crypto');
const { supabaseRest } = require('./supabase');
const { setCatalogCookie } = require('./catalog_auth');

const CODE_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_EMAIL_PER_HOUR = 5;
const MAX_IP_PER_HOUR = 10;
const MAX_ATTEMPTS = 5;

const DEFAULT_FROM = 'Leo Faux Catalog <verify@mail.leofaux.com>';
const DEFAULT_REPLY_TO = 'yiwuleofaux@gmail.com';

function getHashSecret() {
  const secret = (process.env.TOKEN_SIGNING_SECRET || process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!secret) {
    throw new Error('TOKEN_SIGNING_SECRET is not configured in Vercel Environment Variables.');
  }
  return secret;
}

function hmacHash(purpose, value) {
  return crypto
    .createHmac('sha256', getHashSecret())
    .update(`${purpose}:${String(value || '')}`)
    .digest('hex');
}

function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getSiteOrigin(req) {
  const envOrigin = (process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (envOrigin) return envOrigin;
  const host = (req && req.headers && req.headers.host) || 'www.leofaux.com';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const proto = isLocal ? 'http' : 'https';
  return `${proto}://${host}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function notifyAiWebhook(eventType, lead) {
  const webhookUrl = (process.env.AI_WEBHOOK_URL || '').trim();
  if (!webhookUrl) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.AI_WEBHOOK_SECRET) {
      headers['x-webhook-secret'] = process.env.AI_WEBHOOK_SECRET;
    }
    await fetch(webhookUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        event: eventType,
        timestamp: new Date().toISOString(),
        lead,
      }),
    });
    clearTimeout(timer);
  } catch (err) {
    console.error('AI webhook push failed:', err.message);
  }
}

async function sendVerificationEmail({ toEmail, name, code, verifyUrl }) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'RESEND_API_KEY is not configured on the server.',
    };
  }

  const from = (process.env.VERIFY_EMAIL_FROM || DEFAULT_FROM).trim();
  const replyTo = (process.env.VERIFY_EMAIL_REPLY_TO || DEFAULT_REPLY_TO).trim();
  const safeName = escapeHtml(name || 'Valued Buyer');
  const safeCode = escapeHtml(code);
  const safeUrl = escapeHtml(verifyUrl);

  const subject = `${code} is your Leo Faux Wholesale Catalog verification code`;

  const text = [
    `Hello ${name || 'Valued Buyer'},`,
    '',
    'Thank you for registering with Leo Faux (Yiwu Wholesale Artificial Flowers Manufacturer).',
    '',
    `Your 6-digit verification code is: ${code}`,
    '',
    'Or click the link below to verify and unlock the 3,300+ SKU wholesale catalog immediately:',
    verifyUrl,
    '',
    `This code and link will expire in ${CODE_TTL_MINUTES} minutes.`,
    '',
    `Need factory-direct quotes or custom OEM samples? Simply reply to this email (${replyTo}).`,
    '',
    'Best regards,',
    'Leo Faux Team · www.leofaux.com',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr>
            <td style="background-color:#14532d;padding:24px 28px;text-align:center;">
              <div style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.5px;">LEO FAUX</div>
              <div style="font-size:12px;color:#bbf7d0;margin-top:4px;">Wholesale Artificial Flowers Manufacturer · 3,300+ SKUs</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 20px;">
              <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Hello <strong>${safeName}</strong>,</p>
              <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4b5563;">
                Please verify your email address to unlock full access to our wholesale catalog. Enter the 6-digit code below on the website, or click the button to verify in one click:
              </p>
              <div style="background-color:#f0fdf4;border:1px dashed #16a34a;border-radius:10px;padding:18px;text-align:center;margin:0 0 22px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#15803d;margin-bottom:6px;font-weight:600;">Verification Code</div>
                <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#14532d;font-family:'Courier New',Courier,monospace;">${safeCode}</div>
              </div>
              <div style="text-align:center;margin:0 0 24px;">
                <a href="${safeUrl}" style="display:inline-block;background-color:#16a34a;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:13px 28px;border-radius:8px;">
                  Verify Email &amp; Unlock Catalog
                </a>
              </div>
              <p style="margin:0 0 12px;font-size:12px;line-height:1.6;color:#6b7280;">
                This code and link will expire in <strong>${CODE_TTL_MINUTES} minutes</strong>. If the button does not work, copy and paste this link into your browser:<br>
                <a href="${safeUrl}" style="color:#15803d;word-break:break-all;">${safeUrl}</a>
              </p>
              <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
                Have a sourcing list or custom OEM inquiry? Simply <strong>reply directly to this email</strong> and our Yiwu factory team will assist you.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f9fafb;padding:14px 28px;text-align:center;font-size:11px;color:#9ca3af;">
              Leo Faux · Yiwu Global Digital Trade Center T6 1F Shop 1088 · <a href="https://www.leofaux.com" style="color:#6b7280;text-decoration:none;">www.leofaux.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        reply_to: replyTo,
        subject,
        html,
        text,
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data && (data.message || data.error)) || `Resend HTTP ${res.status}`;
      console.error('Resend send failed:', res.status, msg);
      return { ok: false, error: msg };
    }

    return { ok: true, id: data && data.id ? String(data.id) : null };
  } catch (err) {
    console.error('Resend fetch error:', err.message);
    return { ok: false, error: err.message || 'Email delivery failed' };
  } finally {
    clearTimeout(timer);
  }
}

async function checkRateLimits({ email, clientIp }) {
  const now = Date.now();
  const oneHourAgoIso = new Date(now - 60 * 60 * 1000).toISOString();

  // 1. 同邮箱 60 秒冷却 & 1 小时上限
  const emailRes = await supabaseRest(
    `email_verifications?select=id,created_at&email=eq.${encodeURIComponent(email)}&created_at=gte.${encodeURIComponent(oneHourAgoIso)}&order=created_at.desc&limit=20`,
    { useServiceRole: true }
  );

  if (emailRes.ok && Array.isArray(emailRes.data) && emailRes.data.length > 0) {
    const latestMs = Date.parse(emailRes.data[0].created_at);
    if (Number.isFinite(latestMs)) {
      const elapsedSec = Math.floor((now - latestMs) / 1000);
      if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
        const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSec;
        return {
          ok: false,
          status: 429,
          retry_after: retryAfter,
          error: `Verification email was just sent. Please wait ${retryAfter}s before resending.`,
        };
      }
    }
    if (emailRes.data.length >= MAX_EMAIL_PER_HOUR) {
      return {
        ok: false,
        status: 429,
        retry_after: 300,
        error: 'Too many verification emails sent to this address. Please check your inbox/spam folder or try again later.',
      };
    }
  }

  // 2. 同 IP 1 小时上限
  if (clientIp) {
    const ipRes = await supabaseRest(
      `email_verifications?select=id&ip_address=eq.${encodeURIComponent(clientIp)}&created_at=gte.${encodeURIComponent(oneHourAgoIso)}&limit=${MAX_IP_PER_HOUR + 1}`,
      { useServiceRole: true }
    );
    if (ipRes.ok && Array.isArray(ipRes.data) && ipRes.data.length >= MAX_IP_PER_HOUR) {
      return {
        ok: false,
        status: 429,
        retry_after: 600,
        error: 'Too many verification requests from your network. Please wait a while and try again.',
      };
    }
  }

  return { ok: true };
}

async function createAndSendVerification({ req, lead, email, clientIp }) {
  const cleanEmail = String(email || (lead && lead.email) || '').trim().toLowerCase();
  if (!lead || !lead.id || !cleanEmail) {
    return { ok: false, status: 400, error: 'Missing lead or email for verification.' };
  }

  const limitCheck = await checkRateLimits({ email: cleanEmail, clientIp });
  if (!limitCheck.ok) {
    return limitCheck;
  }

  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000).toISOString();

  // 作废该账号之前未使用的验证码和链接
  await supabaseRest(
    `email_verifications?lead_id=eq.${encodeURIComponent(lead.id)}&consumed_at=is.null&invalidated_at=is.null`,
    {
      method: 'PATCH',
      body: { invalidated_at: nowIso },
      useServiceRole: true,
    }
  );

  const code = String(crypto.randomInt(100000, 1000000));
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const codeHash = hmacHash('otp', `${cleanEmail}:${code}`);
  const tokenHash = hmacHash('magic', rawToken);

  const ins = await supabaseRest('email_verifications', {
    method: 'POST',
    body: {
      lead_id: lead.id,
      email: cleanEmail,
      code_hash: codeHash,
      token_hash: tokenHash,
      ip_address: clientIp || null,
      attempts: 0,
      max_attempts: MAX_ATTEMPTS,
      expires_at: expiresAtIso,
    },
    prefer: 'return=representation',
    useServiceRole: true,
  });

  if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
    console.error('Insert email_verifications failed:', ins.status, ins.data);
    return { ok: false, status: 500, error: 'Failed to create verification challenge. Please try again.' };
  }

  const row = ins.data[0];
  const verifyUrl = `${getSiteOrigin(req)}/api/verify-email?token=${encodeURIComponent(rawToken)}`;

  const sendRes = await sendVerificationEmail({
    toEmail: cleanEmail,
    name: lead.name,
    code,
    verifyUrl,
  });

  if (!sendRes.ok) {
    await supabaseRest(`email_verifications?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      body: { invalidated_at: new Date().toISOString() },
      useServiceRole: true,
    });
    return {
      ok: false,
      status: 502,
      error: 'Unable to deliver verification email right now. Please check your email address or try again shortly.',
    };
  }

  if (sendRes.id) {
    await supabaseRest(`email_verifications?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      body: { resend_email_id: sendRes.id },
      useServiceRole: true,
    });
  }

  return {
    ok: true,
    cooldown_seconds: RESEND_COOLDOWN_SECONDS,
    expires_in_minutes: CODE_TTL_MINUTES,
    resend_email_id: sendRes.id || null,
  };
}

async function completeLeadVerification({ req, res, lead, verificationRow }) {
  const nowIso = new Date().toISOString();

  // 1. 消费验证码记录
  await supabaseRest(`email_verifications?id=eq.${encodeURIComponent(verificationRow.id)}`, {
    method: 'PATCH',
    body: { consumed_at: nowIso },
    useServiceRole: true,
  });

  // 2. 更新客户验证状态（首次验证时将 pending_verification 转为 new）
  const wasUnverified = lead.email_verified !== true;
  const leadPatch = {
    email_verified: true,
    email_verified_at: lead.email_verified_at || nowIso,
    last_seen_at: nowIso,
  };
  if (lead.status === 'pending_verification') {
    leadPatch.status = 'new';
  }

  const upd = await supabaseRest(`customer_leads?id=eq.${encodeURIComponent(lead.id)}`, {
    method: 'PATCH',
    body: leadPatch,
    prefer: 'return=representation',
    useServiceRole: true,
  });

  const updatedLead = upd.ok && Array.isArray(upd.data) && upd.data[0] ? upd.data[0] : { ...lead, ...leadPatch };

  // 3. 首次完成邮箱验证后，才触发 AI 跟进 Webhook
  if (wasUnverified) {
    await notifyAiWebhook('lead.created', updatedLead);
  }

  // 4. 签发 30 天 HttpOnly 目录访问凭证 Cookie
  setCatalogCookie(res, req, {
    id: updatedLead.id,
    name: updatedLead.name,
    email: updatedLead.email,
  });

  return updatedLead;
}

module.exports = {
  CODE_TTL_MINUTES,
  RESEND_COOLDOWN_SECONDS,
  MAX_ATTEMPTS,
  hmacHash,
  safeEqualHex,
  notifyAiWebhook,
  sendVerificationEmail,
  createAndSendVerification,
  completeLeadVerification,
};
