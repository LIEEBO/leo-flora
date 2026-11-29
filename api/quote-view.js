const { setCors, parseBody } = require('./_lib/supabase');
const {
  isValidToken,
  getStore,
  loadMasterCatalog,
  checkLinkState,
  buildSanitizedQuotePayload,
} = require('./_lib/quote_store');

module.exports = async (req, res) => {
  setCors(res, 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = req.method === 'POST' ? parseBody(req) : {};
    const query = req.query || {};
    const rawToken = String(query.s || query.token || body.token || '').trim();

    if (!isValidToken(rawToken)) {
      return res.status(400).json({ ok: false, code: 'INVALID_TOKEN', error: 'Invalid quotation token format.' });
    }

    const store = getStore();
    const linkDoc = await store.getJson(`links/${rawToken}.json`, null);
    const state = checkLinkState(linkDoc);
    if (!state.ok) {
      return res.status(state.status).json({ ok: false, code: state.code, error: state.error });
    }

    const requiredCode = String(linkDoc.access_code || '').trim();
    if (requiredCode) {
      const providedCode = String(query.code || body.code || '').trim();
      if (providedCode !== requiredCode) {
        return res.status(403).json({
          ok: false,
          requires_code: true,
          client_name: linkDoc.client_name || '',
          lang: linkDoc.lang || 'en',
          error: 'Access passcode required.',
        });
      }
    }

    const master = await loadMasterCatalog();
    const payload = buildSanitizedQuotePayload(linkDoc, master.items || []);

    // Update view statistics asynchronously / best-effort
    try {
      const nowIso = new Date().toISOString();
      linkDoc.view_count = Number(linkDoc.view_count || 0) + 1;
      linkDoc.last_viewed_at = nowIso;
      await store.putJson(`links/${rawToken}.json`, linkDoc);

      const idx = (await store.getJson('links/_index.json', [])) || [];
      const idxPos = idx.findIndex((x) => x && x.token === rawToken);
      if (idxPos !== -1) {
        idx[idxPos].view_count = linkDoc.view_count;
        idx[idxPos].last_viewed_at = nowIso;
        await store.putJson('links/_index.json', idx);
      }
    } catch (statErr) {
      console.warn('Quote view counter update skipped:', statErr.message);
    }

    return res.status(200).json({
      ok: true,
      ...payload,
    });
  } catch (err) {
    console.error('quote-view error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to load quotation.' });
  }
};
