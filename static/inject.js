(function () {
  'use strict';

  var pathname = window.location.pathname;

  // ── Page detection ────────────────────────────────────────────────────────────
  function getCategoryID() {
    var m = pathname.match(/^\/category\/(\d+)\/entries/);
    return m ? parseInt(m[1], 10) : null;
  }
  function isCategoriesPage()  { return pathname === '/categories'; }
  function isFeedsPage()       { return pathname === '/feeds'; }
  function getFeedID() {
    var m = pathname.match(/^\/feed\/(\d+)\/entries/);
    return m ? parseInt(m[1], 10) : null;
  }
  function isArticlePage()     { return /\/entry\/\d+/.test(pathname); }

  // ── DOM helpers ───────────────────────────────────────────────────────────────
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

  function normalizeText(s) { return s.replace(/\s+/g, ' ').trim(); }

  // ── Article helpers ───────────────────────────────────────────────────────────
  function getArticles() { return Array.from(document.querySelectorAll('article[data-id]')); }
  function extractEntryId(article) { return article.getAttribute('data-id'); }
  function collectEntryData(articles) {
    return articles.reduce(function (acc, a) {
      var id = extractEntryId(a);
      if (!id) return acc;
      var titleEl = a.querySelector('.item-title a');
      var feedEl  = a.querySelector('.item-source a, .item-feed a');
      acc.push({ id: id, title: titleEl ? titleEl.textContent.trim() : '', feed: feedEl ? feedEl.textContent.trim() : '' });
      return acc;
    }, []);
  }

  // ── Extract nav links from Miniflux header ────────────────────────────────────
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

  // ── Build ≡ menu button + dropdown ────────────────────────────────────────────
  function buildMenuDropdown(navLinks) {
    var menuBtn  = el('button', { id: '_px-menu-btn', title: 'Menu', text: '≡' });
    var dropdown = el('div',   { id: '_px-dropdown' });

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
    document.addEventListener('click', function () { dropdown.classList.remove('open'); });
    return { menuBtn: menuBtn, dropdown: dropdown };
  }

  // ── Hide original Miniflux header + page-header section ──────────────────────
  function hideChrome(hideSection) {
    var header  = document.querySelector('header');
    var section = document.querySelector('section.page-header') || document.querySelector('body > section');
    if (header) header.classList.add('_px-hide');
    if (hideSection && section) section.classList.add('_px-hide');
    return section;
  }

  // ── Shared: simple topbar (title left, ≡ right) ───────────────────────────────
  function buildSimpleTopBar(titleText, navLinks) {
    var titleEl = el('div', { id: '_px-title' });
    titleEl.style.cssText = 'flex:1;position:relative;overflow:hidden;min-width:0;';
    var span = document.createElement('span');
    span.textContent = titleText;
    span.style.cssText = 'position:absolute;top:50%;left:16px;right:4px;transform:translateY(-50%);' +
      'font-size:16px;font-weight:600;color:#111;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    titleEl.appendChild(span);
    var menu    = buildMenuDropdown(navLinks);
    var topbar  = el('div', { id: '_px-topbar' }, [titleEl, menu.menuBtn, menu.dropdown]);
    document.body.insertAdjacentElement('afterbegin', topbar);
  }

  // ── /categories ───────────────────────────────────────────────────────────────
  function initCategories() {
    var navLinks = extractNavLinks();
    var section  = hideChrome(true);
    var h1       = section ? section.querySelector('h1') : null;
    var title    = h1 ? normalizeText(h1.textContent) : 'Categories';
    buildSimpleTopBar(title, navLinks);

    // Hide Edit and Feeds management links per category (keep Entries + Mark all as read)
    document.querySelectorAll('article li').forEach(function (li) {
      var a = li.querySelector('a');
      if (!a) return;
      var t = normalizeText(a.textContent);
      if (t === 'Edit' || t === 'Feeds') li.style.display = 'none';
    });
  }

  // ── /category/:id/entries  (tabs topbar + filter) ─────────────────────────────
  function initCategoryEntries(currentID) {
    var navLinks = extractNavLinks();
    hideChrome(true);

    var tabs    = el('div', { id: '_px-tabs' });
    var menu    = buildMenuDropdown(navLinks);
    var topbar  = el('div', { id: '_px-topbar' }, [tabs, menu.menuBtn, menu.dropdown]);
    document.body.insertAdjacentElement('afterbegin', topbar);

    var catRe = /href="(\/category\/(\d+)\/entries)"[^>]*>([^<]+)</g;
    fetch('/categories').then(function (r) { return r.ok ? r.text() : null; }).then(function (html) {
      if (!html) return;
      var seen = {}, m;
      while ((m = catRe.exec(html)) !== null) {
        var id = parseInt(m[2], 10), name = normalizeText(m[3]);
        if (!name || seen[id]) continue;
        seen[id] = true;
        tabs.appendChild(el('a', {
          cls:  '_px-tab' + (id === currentID ? ' active' : ''),
          href: '/category/' + id + '/entries',
          text: name,
        }));
      }
    }).catch(function () {});

    cleanPagination();

    var articles  = getArticles();
    if (!articles.length) return;
    var cache = {};
    var filterBtn = createFilterBtn(
      function () { runFilter(articles, filterBtn, cache); },
      function () { resetFilter(articles, filterBtn); }
    );
  }

  // ── /feeds ────────────────────────────────────────────────────────────────────
  function initFeeds() {
    var navLinks = extractNavLinks();
    var section  = hideChrome(true);
    var h1       = section ? section.querySelector('h1') : null;
    var title    = h1 ? normalizeText(h1.textContent) : 'Feeds';
    buildSimpleTopBar(title, navLinks);
    document.body.classList.add('_px-feeds');

    // Hide Refresh, Edit, Remove, Last check, Next check per-feed (keep Mark all as read)
    document.querySelectorAll('article li').forEach(function (li) {
      var t = normalizeText(li.textContent);
      if (t.startsWith('Last check') || t.startsWith('Next check')) { li.style.display = 'none'; return; }
      var span = li.querySelector('span');
      if (!span) return;
      var st = normalizeText(span.textContent);
      if (st === 'Refresh' || st === 'Edit' || st === 'Remove') li.style.display = 'none';
    });
  }

  // ── /feed/:id/entries ─────────────────────────────────────────────────────────
  function initFeedEntries() {
    var navLinks = extractNavLinks();
    var section  = hideChrome(true);
    var h1       = section ? section.querySelector('h1') : null;
    // h1 contains a link with the feed name + a span "(N)" — grab just the link text
    var titleLink = h1 ? h1.querySelector('a') : null;
    var title = titleLink ? normalizeText(titleLink.textContent) : (h1 ? normalizeText(h1.textContent) : 'Feed');
    buildSimpleTopBar(title, navLinks);
    document.body.classList.add('_px-feed-entries');
    cleanPagination();

    var articles = getArticles();
    if (!articles.length) return;
    var cache = {};
    var filterBtn = createFilterBtn(
      function () { runFilter(articles, filterBtn, cache); },
      function () { resetFilter(articles, filterBtn); }
    );
  }

  // ── Article page (/*/entry/:id) ───────────────────────────────────────────────
  function initArticle() {
    var navLinks = extractNavLinks();
    // Hide nav header only; keep the article section
    var header = document.querySelector('header');
    if (header) header.classList.add('_px-hide');

    // Extract feed name + link for back button
    var backHref = null;
    var backLabel = '←';
    var feedLink = document.querySelector('section header a[href*="/feed/"][href*="/entries"]');
    if (feedLink) {
      backHref = feedLink.getAttribute('href');
      backLabel = '‹ ' + normalizeText(feedLink.textContent);
    }

    // Topbar: ‹ Feed Name (flex:1, fills space) on left, ≡ on right
    var backBtn = el('a', { id: '_px-back' });
    backBtn.style.cssText = 'flex:1;position:relative;overflow:hidden;min-width:0;text-decoration:none;';
    var backSpan = document.createElement('span');
    backSpan.textContent = backLabel;
    backSpan.style.cssText = 'position:absolute;top:50%;left:14px;right:4px;transform:translateY(-50%);' +
      'font-size:14px;font-weight:500;color:#2563eb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    backBtn.appendChild(backSpan);
    if (backHref) {
      backBtn.href = backHref;
    } else {
      backBtn.href = '#';
      backBtn.addEventListener('click', function (e) { e.preventDefault(); history.back(); });
    }
    var menu   = buildMenuDropdown(navLinks);
    var topbar = el('div', { id: '_px-topbar' }, [backBtn, menu.menuBtn, menu.dropdown]);
    document.body.insertAdjacentElement('afterbegin', topbar);
    document.body.classList.add('_px-article');

    // Hide unwanted action buttons: Mark as unread, Share (keep Star and Download)
    document.querySelectorAll('section header li, section header form').forEach(function (item) {
      var span = item.querySelector('span');
      if (!span) return;
      var t = normalizeText(span.textContent);
      if (t === 'Mark as read' || t === 'Mark as unread' || t === 'Share' || t === 'Comments') item.style.display = 'none';
    });

    // Hide tags and raw URL from article header
    document.querySelectorAll('.entry-tags, .entry-url').forEach(function (node) {
      node.style.display = 'none';
    });
    // Hide category badge (span wrapping an /category/ link in the feed info row)
    document.querySelectorAll('section header a[href*="/category/"]').forEach(function (a) {
      var p = a.parentElement;
      if (p && p.tagName === 'SPAN') p.style.display = 'none';
    });
    // Hide raw URL link (anchor whose text content is a URL starting with http)
    document.querySelectorAll('section header a').forEach(function (a) {
      var t = a.textContent.trim();
      if (t.startsWith('http://') || t.startsWith('https://')) {
        var parent = a.parentElement;
        // hide the wrapper element, not just the link
        if (parent && parent.tagName !== 'HEADER') parent.style.display = 'none';
        else a.style.display = 'none';
      }
    });

    // Floating translate FAB — translates visible blocks in place, in parallel
    var contentEl = document.querySelector('.entry-content');
    if (contentEl) {
      var fab = el('button', { id: '_px-translate-fab', text: '⟳ Translate' });
      document.body.appendChild(fab);
      fab.addEventListener('click', function () { translateVisible(contentEl, fab); });
    }
  }

  // ── Translate helpers ─────────────────────────────────────────────────────────
  function getVisibleBlocks(contentEl) {
    var vh = window.innerHeight;
    var candidates = Array.from(contentEl.querySelectorAll('p, h2, h3, h4, h5, li, blockquote, td, th'))
      .filter(function (b) {
        if (!b.innerText.trim() || b.dataset.translated) return false;
        var r = b.getBoundingClientRect();
        return r.bottom > 0 && r.top < vh;
      });
    // Remove elements that are descendants of other elements in the list to
    // avoid double-translating nested structures (e.g. blockquote > p).
    return candidates.filter(function (b) {
      return !candidates.some(function (other) { return other !== b && other.contains(b); });
    });
  }

  function translateVisible(contentEl, fab) {
    var blocks = getVisibleBlocks(contentEl);
    if (!blocks.length) {
      var prev = fab.textContent;
      fab.textContent = '✓ Done';
      setTimeout(function () { fab.textContent = prev; }, 1200);
      return;
    }
    var total = blocks.length, done = 0;
    fab.disabled = true;
    fab.textContent = '⏳ 0/' + total;
    blocks.forEach(function (block) {
      var text = block.innerText.trim();
      fetch('/_proxy/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text }),
      }).then(function (resp) {
        if (!resp.ok) throw new Error(resp.status);
        return resp.json();
      }).then(function (data) {
        block.textContent = data.translated_text;
        block.dataset.translated = '1';
        done++;
        fab.textContent = done >= total ? '⟳ Translate' : '⏳ ' + done + '/' + total;
        if (done >= total) fab.disabled = false;
      }).catch(function () {
        done++;
        if (done >= total) { fab.textContent = '⟳ Translate'; fab.disabled = false; }
      });
    });
  }

  // ── Filter button ─────────────────────────────────────────────────────────────
  function createFilterBtn(onFilter, onReset) {
    var pagination = document.querySelector('.pagination-top .pagination') || document.querySelector('.pagination');
    if (!pagination) return null;
    var filterBtn = el('button', { id: '_px-filter-btn', text: '✦ Filter' });
    filterBtn.addEventListener('click', function () {
      if (filterBtn.dataset.active === 'true') onReset(); else onFilter();
    });
    var forward = pagination.querySelector('.pagination-forward');
    if (forward) pagination.insertBefore(filterBtn, forward);
    else pagination.appendChild(filterBtn);
    return filterBtn;
  }

  async function runFilter(articles, filterBtn, cache) {
    if (cache.matchSet) { applyFilter(articles, cache.matchSet, filterBtn); return; }
    filterBtn.dataset.loading = 'true';
    filterBtn.textContent = '⏳';
    var entries = collectEntryData(articles);
    if (!entries.length) { filterBtn.dataset.loading = 'false'; filterBtn.textContent = '✦ Filter'; return; }
    try {
      var resp = await fetch('/_proxy/filter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries: entries }) });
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
      if (id && matchSet.has(id)) { a.style.display = ''; shown++; } else a.style.display = 'none';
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

  function cleanPagination() {
    document.querySelectorAll('.pagination-forward, .pagination-backward').forEach(function (wrap) {
      Array.from(wrap.childNodes).forEach(function (node) { if (node.nodeType === Node.TEXT_NODE) node.remove(); });
    });
  }

  // ── Init ──────────────────────────────────────────────────────────────────────
  function init() {
    if (isCategoriesPage())      { initCategories();  return; }
    if (isFeedsPage())           { initFeeds();        return; }
    if (isArticlePage())         { initArticle();      return; }

    var catID  = getCategoryID();
    if (catID !== null)          { initCategoryEntries(catID); return; }

    var feedID = getFeedID();
    if (feedID !== null)         { initFeedEntries();  return; }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
