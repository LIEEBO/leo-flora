(function () {
  var STORAGE_KEY = 'leo_fav_lc';

  function loadFavs() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveFavs(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function ensureToast() {
    var el = document.getElementById('leo-wish-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'leo-wish-toast';
      el.className = 'wish-toast';
      document.body.appendChild(el);
    }
    return el;
  }

  function showToast(count, cat) {
    var toast = ensureToast();
    var target = cat ? '/shop.html?cat=' + encodeURIComponent(cat) : '/shop.html';
    toast.innerHTML = '<span>Inquiry List: <strong>' + count + '</strong> SKU' + (count === 1 ? '' : 's') + ' saved</span><a href="' + target + '">Open Catalog &amp; Export →</a>';
    toast.classList.add('show');
  }

  function syncButtons() {
    var favs = loadFavs();
    var ids = new Set(favs.map(function (x) { return String(x.id || x.sku); }));
    document.querySelectorAll('.wish-btn[data-sku]').forEach(function (btn) {
      var id = btn.getAttribute('data-id') || btn.getAttribute('data-sku');
      var added = ids.has(String(id)) || ids.has(String(btn.getAttribute('data-sku')));
      btn.classList.toggle('added', added);
      btn.textContent = added ? '✓ In Inquiry List' : '+ Add to Inquiry';
    });
    if (favs.length > 0) {
      var firstBtn = document.querySelector('.wish-btn[data-cat]');
      showToast(favs.length, firstBtn ? firstBtn.getAttribute('data-cat') : '');
    }
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.wish-btn[data-sku]');
    if (!btn) return;
    var id = btn.getAttribute('data-id') || btn.getAttribute('data-sku');
    var sku = btn.getAttribute('data-sku');
    var name = btn.getAttribute('data-name') || sku;
    var spec = btn.getAttribute('data-spec') || '';
    var img = btn.getAttribute('data-img') || '';
    var cat = btn.getAttribute('data-cat') || '';

    var favs = loadFavs();
    var idx = favs.findIndex(function (x) {
      return String(x.id) === String(id) || String(x.sku) === String(sku);
    });

    if (idx === -1) {
      favs.push({
        id: id,
        sku: sku,
        name: name,
        name_en: name,
        desc: spec,
        img: img,
        qty: 1
      });
    } else {
      favs.splice(idx, 1);
    }

    saveFavs(favs);
    syncButtons();
    if (favs.length > 0) {
      showToast(favs.length, cat);
    } else {
      var t = document.getElementById('leo-wish-toast');
      if (t) t.classList.remove('show');
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncButtons);
  } else {
    syncButtons();
  }
})();
