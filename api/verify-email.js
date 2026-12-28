const { supabaseRest, setCors, parseBody } = require('./_lib/supabase');
const { extractClientIp, isRequestBlocked } = require('./_lib/security');
const {
  hmacHash,
  safeEqualHex,
  createAndSendVerification,
  completeLeadVerification,
} = require('./_lib/email_verification');

function normalizeVerificationCode(raw) {
  return String(raw || '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\uFF10-\uFF19]/g, (ch) => String(ch.charCodeAt(0) - 0xff10))
    .replace(/[\s\-\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]+/g, '');
}

function redirectShop(res, queryStr) {
  res.statusCode = 302;
  res.setHeader('Location', `/shop.html${queryStr ? `?${queryStr}` : ''}`);
  res.setHeader('Cache-Control', 'no-store');
  return res.end();
}

module.exports = async (req, res) => {
  setCors(res, 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const clientIp = extractClientIp(req);

  try {
    // 优先拦截已被拉黑的 IP
    const ipBlock = await isRequestBlocked({ ip: clientIp });
    if (ipBlock.blocked) {
      if (req.method === 'GET') return redirectShop(res, 'verify_error=blocked');
      return res.status(403).json({ ok: false, error: 'Access denied.' });
    }

    // ============================================================
    // 通道 A：GET /api/verify-email?token=xxx（邮件一键验证链接）
    // ============================================================
    if (req.method === 'GET') {
      const rawToken = String((req.query && req.query.token) || '').trim();
      if (!rawToken || rawToken.length < 16 || rawToken.length > 200) {
        return redirectShop(res, 'verify_error=invalid');
      }

      const tokenHash = hmacHash('magic', rawToken);
      const verRes = await supabaseRest(
        `email_verifications?select=*&token_hash=eq.${encodeURIComponent(tokenHash)}&limit=1`,
        { useServiceRole: true }
      );

      if (!verRes.ok || !Array.isArray(verRes.data) || !verRes.data[0]) {
        return redirectShop(res, 'verify_error=invalid');
      }

      const verRow = verRes.data[0];
      if (verRow.consumed_at || verRow.invalidated_at) {
        return redirectShop(res, 'verify_error=used');
      }
      if (Date.parse(verRow.expires_at) <= Date.now()) {
        return redirectShop(res, 'verify_error=expired');
      }

      const leadRes = await supabaseRest(
        `customer_leads?select=*&id=eq.${encodeURIComponent(verRow.lead_id)}&limit=1`,
        { useServiceRole: true }
      );
      if (!leadRes.ok || !Array.isArray(leadRes.data) || !leadRes.data[0]) {
        return redirectShop(res, 'verify_error=invalid');
      }

      const lead = leadRes.data[0];
      if (lead.is_banned === true || lead.status === 'banned') {
        return redirectShop(res, 'verify_error=blocked');
      }

      await completeLeadVerification({ req, res, lead, verificationRow: verRow });
      return redirectShop(res, 'verified=1');
    }

    // ============================================================
    // 通道 B：POST /api/verify-email（6 位验证码校验 / 重发验证码）
    // ============================================================
    if (req.method === 'POST') {
      const body = parseBody(req);
      const action = String(body.action || 'verify').trim().toLowerCase();
      const email = String(body.email || '').trim().toLowerCase();
      const leadId = String(body.lead_id || '').trim();

      if (!email) {
        return res.status(400).json({ ok: false, error: 'Missing email address.' });
      }

      const accountBlock = await isRequestBlocked({ email, leadId });
      if (accountBlock.blocked) {
        return res.status(403).json({ ok: false, error: 'Access denied.' });
      }

      // 1) 重发验证码
      if (action === 'resend') {
        const query =
          leadId && /^[0-9a-f-]{36}$/i.test(leadId)
            ? `customer_leads?select=*&id=eq.${encodeURIComponent(leadId)}&limit=1`
            : `customer_leads?select=*&email=eq.${encodeURIComponent(email)}&order=created_at.desc&limit=1`;

        const leadRes = await supabaseRest(query, { useServiceRole: true });
        if (!leadRes.ok || !Array.isArray(leadRes.data) || !leadRes.data[0]) {
          return res.status(404).json({ ok: false, error: 'Registration record not found. Please submit the form again.' });
        }

        const lead = leadRes.data[0];
        if (lead.is_banned === true || lead.status === 'banned') {
          return res.status(403).json({ ok: false, error: 'Access denied.' });
        }

        const sendResult = await createAndSendVerification({
          req,
          lead,
          email: lead.email || email,
          clientIp,
        });

        if (!sendResult.ok) {
          return res.status(sendResult.status || 500).json({
            ok: false,
            retry_after: sendResult.retry_after || null,
            error: sendResult.error,
          });
        }

        return res.status(200).json({
          ok: true,
          resent: true,
          cooldown_seconds: sendResult.cooldown_seconds,
          expires_in_minutes: sendResult.expires_in_minutes,
        });
      }

      // 2) 校验 6 位验证码（自动兼容阿拉伯/波斯/全角数字及剪贴板隐形方向符）
      const code = normalizeVerificationCode(body.code);
      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({ ok: false, error: 'Please enter the 6-digit verification code from your email.' });
      }

      const verRes = await supabaseRest(
        `email_verifications?select=*&email=eq.${encodeURIComponent(email)}&consumed_at=is.null&invalidated_at=is.null&order=created_at.desc&limit=1`,
        { useServiceRole: true }
      );

      if (!verRes.ok || !Array.isArray(verRes.data) || !verRes.data[0]) {
        return res.status(400).json({
          ok: false,
          code: 'NO_ACTIVE_CODE',
          error: 'No active verification code found. Please click Resend to get a new code.',
        });
      }

      const verRow = verRes.data[0];
      if (Date.parse(verRow.expires_at) <= Date.now()) {
        await supabaseRest(`email_verifications?id=eq.${encodeURIComponent(verRow.id)}`, {
          method: 'PATCH',
          body: { invalidated_at: new Date().toISOString() },
          useServiceRole: true,
        });
        return res.status(400).json({
          ok: false,
          code: 'CODE_EXPIRED',
          error: 'Verification code has expired. Please click Resend to get a new code.',
        });
      }

      const maxAttempts = verRow.max_attempts || 5;
      if ((verRow.attempts || 0) >= maxAttempts) {
        return res.status(400).json({
          ok: false,
          code: 'TOO_MANY_ATTEMPTS',
          error: 'Too many incorrect attempts. Please click Resend to request a new code.',
        });
      }

      const expectedHash = hmacHash('otp', `${email}:${code}`);
      if (!safeEqualHex(expectedHash, verRow.code_hash)) {
        const nextAttempts = (verRow.attempts || 0) + 1;
        const patch = { attempts: nextAttempts };
        if (nextAttempts >= maxAttempts) {
          patch.invalidated_at = new Date().toISOString();
        }
        await supabaseRest(`email_verifications?id=eq.${encodeURIComponent(verRow.id)}`, {
          method: 'PATCH',
          body: patch,
          useServiceRole: true,
        });

        const remaining = Math.max(maxAttempts - nextAttempts, 0);
        return res.status(400).json({
          ok: false,
          code: remaining === 0 ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
          remaining,
          error:
            remaining === 0
              ? 'Too many incorrect attempts. Please click Resend to request a new code.'
              : `Incorrect verification code. ${remaining} attempt(s) remaining.`,
        });
      }

      // 验证码匹配：查客户并核验未封禁
      const leadRes = await supabaseRest(
        `customer_leads?select=*&id=eq.${encodeURIComponent(verRow.lead_id)}&limit=1`,
        { useServiceRole: true }
      );
      if (!leadRes.ok || !Array.isArray(leadRes.data) || !leadRes.data[0]) {
        return res.status(404).json({ ok: false, error: 'Registration record not found.' });
      }

      const lead = leadRes.data[0];
      if (lead.is_banned === true || lead.status === 'banned') {
        return res.status(403).json({ ok: false, error: 'Access denied.' });
      }

      const updatedLead = await completeLeadVerification({ req, res, lead, verificationRow: verRow });

      return res.status(200).json({
        ok: true,
        verified: true,
        lead: {
          id: updatedLead.id,
          name: updatedLead.name,
          email: updatedLead.email,
          phone: updatedLead.phone,
          contact: updatedLead.contact,
        },
      });
    }

    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('verify-email error:', err);
    if (req.method === 'GET') return redirectShop(res, 'verify_error=server');
    return res.status(500).json({ ok: false, error: 'Server error, please try again shortly.' });
  }
};
