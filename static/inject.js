(function () {
  'use strict';

  function getCategoryID() {
    var m = window.location.pathname.match(/^\/category\/(\d+)\/entries/);
    return m ? parseInt(m[1], 10) : null;
  }

  function getArticles() {
    return Array.from(document.querySelectorAll('article[data-id]'));
  }

  function extractEntryId(article) {
    return article.getAttribute('data-id');
  }

  function collectEntryData(articles) {
    return articles.reduce(function (acc, el) {
      var id = extractEntryId(el);
      if (!id) return acc;
      var titleEl = el.querySelector('.item-title a');
      var feedEl  = el.querySelector('.item-source a, .item-feed a');
      acc.push({
        id:    id,
        title: titleEl ? titleEl.textContent.trim() : '',
        feed:  feedEl  ? feedEl.textContent.trim()  : '',
      });
      return acc;
    }, []);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if      (k === 'cls')  node.className = attrs[k];
      else if (k === 'id')   node.id = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else                   node.setAttribute(k, attrs[k]);
    });
    if (children) children.forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  // Normalize whitespace: collapse internal runs and trim edges.
  function normalizeText(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  // ── Extract Miniflux nav links before hiding header ──────────────────────────
  function extractNavLinks() {
    var links = [];
    var header = document.querySelector('header');
    if (!header) return links;
    header.querySelectorAll('nav ul li').forEach(function (li) {
      li.querySelectorAll('a').forEach(function (a) {
        var text = normalizeText(a.textContent);
        if (!text || text === '(+)') return;
        links.push({ href: a.href, text: text });
      });
    });
    return links;
  }

  // ── Build fixed top bar ───────────────────────────────────────────────────────
  function buildTopBar(currentID) {
    var navLinks = extractNavLinks();

    // Hide original header and page-header section
    var header  = document.querySelector('header');
    var section = document.querySelector('section.page-header');
    if (header)  header.classList.add('_px-hide');
    if (section) section.classList.add('_px-hide');

    // Insert topbar immediately so there's no flash of missing chrome
    var tabs     = el('div', { id: '_px-tabs' });
    var menuBtn  = el('button', { id: '_px-menu-btn', title: 'Menu', text: '≡' });
    var dropdown = el('div', { id: '_px-dropdown' });

    var addedSep = false;
    navLinks.forEach(function (link) {
      if (!addedSep && (link.text === 'Settings' || link.text === 'Logout')) {
        dropdown.appendChild(el('div', { cls: '_px-dd-sep' }));
        addedSep = true;
      }
      dropdown.appendChild(el('a', { cls: '_px-dd-item', href: link.href, text: link.text }));
    });
    menuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      dropdown.classList.toggle('open');
    });
    document.addEventListener('click', function () {
      dropdown.classList.remove('open');
    });

    var topbar = el('div', { id: '_px-topbar' }, [tabs, menuBtn, dropdown]);
    document.body.insertAdjacentElement('afterbegin', topbar);

    // Populate tabs asynchronously — topbar is already visible
    var catRe = /href="(\/category\/(\d+)\/entries)"[^>]*>([^<]+)</g;
    fetch('/categories').then(function (resp) {
      if (!resp.ok) return;
      return resp.text();
    }).then(function (html) {
      if (!html) return;
      var seen = {};
      var m;
      while ((m = catRe.exec(html)) !== null) {
        var id   = parseInt(m[2], 10);
        var name = normalizeText(m[3]);
        if (!name || seen[id]) continue;
        seen[id] = true;
        tabs.appendChild(el('a', {
          cls:  '_px-tab' + (id === currentID ? ' active' : ''),
          href: '/category/' + id + '/entries',
          text: name,
        }));
      }
    }).catch(function () {});
  }

  // ── Inject filter button into pagination row ──────────────────────────────────
  function createFilterBtn(onFilter, onReset) {
    var pagination = document.querySelector('.pagination-top .pagination');
    if (!pagination) pagination = document.querySelector('.pagination');
    if (!pagination) return null;

    var filterBtn = el('button', { id: '_px-filter-btn', text: '✦ Filter' });
    filterBtn.addEventListener('click', function () {
      if (filterBtn.dataset.active === 'true') onReset();
      else onFilter();
    });

    var forward = pagination.querySelector('.pagination-forward');
    if (forward) {
      pagination.insertBefore(filterBtn, forward);
    } else {
      pagination.appendChild(filterBtn);
    }

    return filterBtn;
  }

  // ── Filter with caching ───────────────────────────────────────────────────────
  async function runFilter(articles, filterBtn, cache) {
    if (cache.matchSet) {
      applyFilter(articles, cache.matchSet, filterBtn);
      return;
    }

    filterBtn.dataset.loading = 'true';
    filterBtn.textContent = '⏳';

    var entries = collectEntryData(articles);
    if (!entries.length) {
      filterBtn.dataset.loading = 'false';
      filterBtn.textContent = '✦ Filter';
      return;
    }

    try {
      var resp = await fetch('/_proxy/filter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: entries }),
      });
      if (!resp.ok) throw new Error('Server error ' + resp.status);

      var data = await resp.json();
      cache.matchSet = new Set(data.matching_ids || []);

      filterBtn.dataset.loading = 'false';
      applyFilter(articles, cache.matchSet, filterBtn);

    } catch (err) {
      filterBtn.dataset.loading = 'false';
      filterBtn.textContent = '✦ Filter (error)';
    }
  }

  function applyFilter(articles, matchSet, filterBtn) {
    var shown = 0;
    articles.forEach(function (a) {
      var id = extractEntryId(a);
      if (id && matchSet.has(id)) { a.style.display = ''; shown++; }
      else a.style.display = 'none';
    });

    filterBtn.dataset.active = 'true';
    filterBtn.textContent = '✦ ' + shown + ' matched';

    var first = articles.find(function (a) { return a.style.display !== 'none'; });
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetFilter(articles, filterBtn) {
    articles.forEach(function (a) { a.style.display = ''; });
    filterBtn.dataset.active = 'false';
    filterBtn.textContent = '✦ Filter';
  }

  // ── Clean up pagination ───────────────────────────────────────────────────────
  function cleanPagination() {
    document.querySelectorAll('.pagination-forward, .pagination-backward').forEach(function (wrap) {
      Array.from(wrap.childNodes).forEach(function (node) {
        if (node.nodeType === Node.TEXT_NODE) node.remove();
      });
    });
  }

  // ── Init ──────────────────────────────────────────────────────────────────────
  function init() {
    var categoryID = getCategoryID();
    if (categoryID === null) return;

    var articles = getArticles();
    if (!articles.length) return;

    var cache = {};
    cleanPagination();
    buildTopBar(categoryID);

    var filterBtn = createFilterBtn(
      function () { runFilter(articles, filterBtn, cache); },
      function () { resetFilter(articles, filterBtn); }
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
