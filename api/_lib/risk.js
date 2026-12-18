/**
 * 访客客户端环境（时区 / 语言 / UTC 偏移）清洗与交叉风险打标。
 * 仅用于后台提醒与人工复核，绝不用于自动硬封账号或 IP。
 */

const CHINA_MAINLAND_TZS = new Set([
  'asia/shanghai',
  'asia/chongqing',
  'asia/chungking',
  'asia/harbin',
  'asia/kashgar',
  'asia/urumqi',
  'prc',
]);

// 常见外贸国家/地区 UTC 偏移合理范围（单位：分钟，已宽松覆盖夏令时）
const COUNTRY_UTC_RANGE_MIN = {
  US: [-660, -240], // UTC-11 ~ UTC-4
  CA: [-540, -150], // UTC-9 ~ UTC-2:30
  MX: [-480, -300],
  BR: [-300, -120],
  AR: [-180, -180],
  CL: [-240, -180],
  CO: [-300, -300],
  PE: [-300, -300],
  GB: [0, 60],
  IE: [0, 60],
  PT: [-60, 60],
  ES: [0, 120],
  FR: [60, 120],
  DE: [60, 120],
  IT: [60, 120],
  NL: [60, 120],
  BE: [60, 120],
  CH: [60, 120],
  AT: [60, 120],
  PL: [60, 120],
  SE: [60, 120],
  NO: [60, 120],
  DK: [60, 120],
  GR: [120, 180],
  RO: [120, 180],
  TR: [180, 180],
  RU: [120, 720],
  UA: [120, 180],
  AE: [240, 240],
  SA: [180, 180],
  QA: [180, 180],
  KW: [180, 180],
  BH: [180, 180],
  OM: [240, 240],
  IL: [120, 180],
  EG: [120, 180],
  ZA: [120, 120],
  NG: [60, 60],
  KE: [180, 180],
  MA: [0, 60],
  IN: [330, 330],
  PK: [300, 300],
  BD: [360, 360],
  TH: [420, 420],
  VN: [420, 420],
  ID: [420, 540],
  MY: [480, 480],
  SG: [480, 480],
  PH: [480, 480],
  CN: [480, 480],
  HK: [480, 480],
  MO: [480, 480],
  TW: [480, 480],
  JP: [540, 540],
  KR: [540, 540],
  AU: [480, 660],
  NZ: [720, 780],
};

// 常见国际区号 -> 允许对应的 ISO-2 国家集合（按前缀长度降序匹配）
const DIAL_CODE_COUNTRIES = [
  ['971', ['AE']],
  ['966', ['SA']],
  ['974', ['QA']],
  ['965', ['KW']],
  ['973', ['BH']],
  ['968', ['OM']],
  ['972', ['IL']],
  ['852', ['HK']],
  ['853', ['MO']],
  ['886', ['TW']],
  ['880', ['BD']],
  ['380', ['UA']],
  ['351', ['PT']],
  ['353', ['IE']],
  ['234', ['NG']],
  ['254', ['KE']],
  ['212', ['MA']],
  ['86', ['CN']],
  ['81', ['JP']],
  ['82', ['KR']],
  ['84', ['VN']],
  ['66', ['TH']],
  ['65', ['SG']],
  ['64', ['NZ']],
  ['63', ['PH']],
  ['62', ['ID']],
  ['61', ['AU']],
  ['60', ['MY']],
  ['92', ['PK']],
  ['91', ['IN']],
  ['90', ['TR']],
  ['57', ['CO']],
  ['56', ['CL']],
  ['55', ['BR']],
  ['54', ['AR']],
  ['52', ['MX']],
  ['51', ['PE']],
  ['49', ['DE']],
  ['48', ['PL']],
  ['47', ['NO']],
  ['46', ['SE']],
  ['45', ['DK']],
  ['44', ['GB', 'JE', 'GG', 'IM']],
  ['43', ['AT']],
  ['41', ['CH']],
  ['40', ['RO']],
  ['39', ['IT']],
  ['34', ['ES']],
  ['33', ['FR']],
  ['32', ['BE']],
  ['31', ['NL']],
  ['30', ['GR']],
  ['27', ['ZA']],
  ['20', ['EG']],
  ['7', ['RU', 'KZ']],
  ['1', ['US', 'CA', 'PR', 'VI', 'GU', 'DO', 'JM', 'TT', 'BS', 'BB']],
];

function sanitizeClientMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const language = String(raw.language || '').trim().slice(0, 32);
  const languages = Array.isArray(raw.languages)
    ? raw.languages
        .map((s) => String(s || '').trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const timezone = String(raw.timezone || '').trim().slice(0, 64);
  const offsetNum = Number(raw.utcOffsetMin);
  const utcOffsetMin =
    Number.isFinite(offsetNum) && offsetNum >= -720 && offsetNum <= 840
      ? Math.round(offsetNum)
      : null;

  if (!language && languages.length === 0 && !timezone && utcOffsetMin === null) {
    return null;
  }

  return {
    language: language || null,
    languages,
    timezone: timezone || null,
    utcOffsetMin,
  };
}

function inferCountriesFromPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits || digits.length < 8) return null;
  for (const [prefix, countries] of DIAL_CODE_COUNTRIES) {
    if (digits.startsWith(prefix)) {
      return { prefix: `+${prefix}`, countries };
    }
  }
  return null;
}

function evaluateGeoRisk({ country, phone, clientMeta } = {}) {
  const flags = [];
  const ipCountry = String(country || '').trim().toUpperCase();
  const tzLower = clientMeta && clientMeta.timezone ? clientMeta.timezone.toLowerCase() : '';
  const primaryLang = clientMeta && clientMeta.language ? clientMeta.language.toLowerCase() : '';
  const allLangs =
    clientMeta && Array.isArray(clientMeta.languages)
      ? clientMeta.languages.map((s) => s.toLowerCase())
      : [];

  const isMainlandTz = tzLower && CHINA_MAINLAND_TZS.has(tzLower);
  const isZhCnPrimary = primaryLang === 'zh-cn' || primaryLang.startsWith('zh-hans');
  const hasZhCn = isZhCnPrimary || allLangs.some((l) => l === 'zh-cn' || l.startsWith('zh-hans'));

  // 1. 强信号：非中国大陆/港澳台 IP，但系统时区为中国大陆专属 IANA 时区
  if (ipCountry && !['CN', 'HK', 'MO', 'TW'].includes(ipCountry) && isMainlandTz) {
    if (hasZhCn || primaryLang.startsWith('zh')) {
      flags.push('suspected_proxy_cn');
    } else {
      flags.push('tz_china_mainland');
    }
  } else if (ipCountry && !['CN', 'HK', 'MO', 'TW', 'SG', 'MY'].includes(ipCountry) && isZhCnPrimary) {
    // 2. 中信号：非华语主流地区 IP，但首选语言为简体中文
    flags.push('lang_zh_cn_non_cn_ip');
  }

  // 3. IP 国家与系统 UTC 偏移量明显偏离（差距 >= 4 小时，避免夏令时与跨时区大国误报）
  if (ipCountry && clientMeta && typeof clientMeta.utcOffsetMin === 'number') {
    const range = COUNTRY_UTC_RANGE_MIN[ipCountry];
    if (range) {
      const [minOff, maxOff] = range;
      const diff =
        clientMeta.utcOffsetMin < minOff
          ? minOff - clientMeta.utcOffsetMin
          : clientMeta.utcOffsetMin > maxOff
          ? clientMeta.utcOffsetMin - maxOff
          : 0;
      if (diff >= 240 && !flags.includes('suspected_proxy_cn')) {
        flags.push('geo_tz_mismatch');
      }
    }
  }

  // 4. IP 国家与手机号国际区号明显不符：
  // 若手机号对应国家的时区与设备实际 UTC 偏移一致（允许 2 小时夏令时误差），说明大概率只是 CDN 回源漂移或短期漫游，不误报；
  // 只有连设备时区都与手机号对不上（或设备未上报时区）时，才打标。
  const phoneInfo = inferCountriesFromPhone(phone);
  if (ipCountry && phoneInfo && !phoneInfo.countries.includes(ipCountry)) {
    let phoneMatchesDeviceTz = false;
    if (clientMeta && typeof clientMeta.utcOffsetMin === 'number') {
      for (const c of phoneInfo.countries) {
        const r = COUNTRY_UTC_RANGE_MIN[c];
        if (r && clientMeta.utcOffsetMin >= r[0] - 120 && clientMeta.utcOffsetMin <= r[1] + 120) {
          phoneMatchesDeviceTz = true;
          break;
        }
      }
    }
    if (!phoneMatchesDeviceTz) {
      flags.push('geo_phone_mismatch');
    }
  }

  const riskLevel = flags.includes('suspected_proxy_cn')
    ? 'high'
    : flags.length >= 2
    ? 'high'
    : flags.length === 1
    ? 'medium'
    : 'normal';

  return {
    risk_flags: flags,
    risk_level: riskLevel,
  };
}

module.exports = {
  sanitizeClientMeta,
  evaluateGeoRisk,
};
