const fs = require('fs');
const path = require('path');

const DOMAIN = 'https://www.leofaux.com';
const BLOG_DIR = './en/blog';
const SITEMAP_PATH = './sitemap.xml';

const CORE_PAGES = [
  { loc: '/', changefreq: 'weekly', priority: '1.0' },
  { loc: '/shop.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/showroom-3d.html', changefreq: 'monthly', priority: '0.85' },
  { loc: '/en/artificial-flowers.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/en/real-touch-flowers.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/en/silk-flowers.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/en/wedding-artificial-flowers.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/en/oem-custom.html', changefreq: 'weekly', priority: '0.9' },
  { loc: '/en/single-stem-flowers.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-bouquets.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-greenery.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-flower-walls.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-trees.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-flower-vines.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/artificial-orchids.html', changefreq: 'weekly', priority: '0.85' },
  { loc: '/en/holiday-home-decor-guide.html', changefreq: 'monthly', priority: '0.8' },
  { loc: '/en/about-us.html', changefreq: 'monthly', priority: '0.85' },
  { loc: '/en/faq.html', changefreq: 'monthly', priority: '0.85' },
  { loc: '/en/blog/', changefreq: 'weekly', priority: '0.7' },
];

function generateSitemap() {
  const today = new Date().toISOString().slice(0, 10);
  const urls = CORE_PAGES.map(p => ({
    loc: `${DOMAIN}${p.loc}`,
    lastmod: today,
    changefreq: p.changefreq,
    priority: p.priority,
  }));

  if (fs.existsSync(BLOG_DIR)) {
    const seen = new Set();
    const blogFiles = fs.readdirSync(BLOG_DIR)
      .filter(f => f.endsWith('.html') && f !== 'index.html')
      .sort();
    for (const f of blogFiles) {
      if (seen.has(f)) continue;
      seen.add(f);
      const stat = fs.statSync(path.join(BLOG_DIR, f));
      urls.push({
        loc: `${DOMAIN}/en/blog/${f}`,
        lastmod: stat.mtime.toISOString().slice(0, 10),
        changefreq: 'monthly',
        priority: '0.6',
      });
    }
  }

  const urlTags = urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n');

  const sitemapContent = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlTags}
</urlset>
`;

  fs.writeFileSync(SITEMAP_PATH, sitemapContent);
  console.log(`✅ sitemap.xml 已更新，共收录 ${urls.length} 个规范 URL！`);
}

generateSitemap();
