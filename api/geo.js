function decodeGeoHeader(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return decodeURIComponent(trimmed);
  } catch (e) {
    return trimmed;
  }
}

// 优先读取 Cloudflare 原始访客地理头，拿不到时再回退 Vercel 边缘节点地理头
module.exports = (req, res) => {
  const hdr = (req && req.headers) || {};
  const cfCountryRaw = String(hdr['cf-ipcountry'] || '').trim().toUpperCase();
  const cfCountry = cfCountryRaw && cfCountryRaw !== 'XX' && cfCountryRaw !== 'T1' ? cfCountryRaw : null;
  const vercelCountry = String(hdr['x-vercel-ip-country'] || '').trim().toUpperCase() || null;
  const country = cfCountry || vercelCountry;

  const cfRegion = decodeGeoHeader(hdr['cf-region-code'] || hdr['cf-region']);
  const cfCity = decodeGeoHeader(hdr['cf-ipcity']);
  const sameCountryAsVercel = Boolean(!cfCountry || !vercelCountry || cfCountry === vercelCountry);

  const region = cfRegion || (sameCountryAsVercel ? decodeGeoHeader(hdr['x-vercel-ip-country-region']) : null);
  const city = cfCity || (sameCountryAsVercel ? decodeGeoHeader(hdr['x-vercel-ip-city']) : null);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ country, region, city });
};
