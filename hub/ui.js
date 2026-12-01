(function () {
  var Eng = window.HubEngine;
  var works = window.HUB_WORKS;
  var site = window.HUB_SITE;

  var STORAGE_KEY = 'ai-workshop-v1';
  var storageWarned = false;
  var toastTimer = null;
  var focusAfterRender = null;

  var els = {
    siteTitle: document.getElementById('site-title'),
    heroLine1: document.getElementById('hero-line1'),
    heroLine2: document.getElementById('hero-line2'),
    heroText: document.getElementById('hero-text'),
    heroStats: document.getElementById('hero-stats'),
    search: document.getElementById('search'),
    sort: document.getElementById('sort'),
    filters: document.getElementById('filters'),
    resultCount: document.getElementById('result-count'),
    workList: document.getElementById('work-list'),
    empty: document.getElementById('empty'),
    emptyText: document.getElementById('empty-text'),
    emptyReset: document.getElementById('empty-reset'),
    aboutTitle: document.getElementById('about-title'),
    aboutSteps: document.getElementById('about-steps'),
    siteFooter: document.getElementById('site-footer'),
    toast: document.getElementById('toast')
  };

  function showLoadError(msg) {
    var target = els.workList || document.body;
    var p = document.createElement('p');
    p.textContent = msg;
    if (els.workList) {
      els.workList.innerHTML = '';
      els.workList.appendChild(p);
    } else {
      document.body.insertBefore(p, document.body.firstChild);
    }
  }

  if (!Eng || !works) {
    showLoadError('파일을 불러오지 못했어요');
    return;
  }

  var state = {
    category: 'all',
    query: '',
    sort: 'default',
    favorites: []
  };

  function categoryLabel(id) {
    var list = Eng.CATEGORIES;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i].label;
    }
    return id;
  }

  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.setAttribute('data-show', 'true');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.removeAttribute('data-show');
      toastTimer = null;
    }, 2000);
  }

  function warnStorageOnce() {
    if (storageWarned) return;
    storageWarned = true;
    showToast('이 브라우저에서는 즐겨찾기가 저장되지 않아요');
  }

  function loadSaved() {
    var text = null;
    try {
      text = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      warnStorageOnce();
      return Eng.defaultSaved();
    }
    var validIds = [];
    for (var i = 0; i < works.length; i++) validIds.push(works[i].id);
    return Eng.parseSaved(text, validIds);
  }

  function saveState() {
    var payload = Eng.serializeSaved({
      version: 1,
      favorites: state.favorites,
      sort: state.sort
    });
    try {
      localStorage.setItem(STORAGE_KEY, payload);
      return true;
    } catch (e) {
      warnStorageOnce();
      return false;
    }
  }

  function knownCategoryIds() {
    var ids = Object.create(null);
    ids.all = true;
    ids.fav = true;
    var cats = Eng.CATEGORIES;
    for (var i = 0; i < cats.length; i++) ids[cats[i].id] = true;
    return ids;
  }

  function decodeParam(raw, fallback) {
    try {
      return decodeURIComponent(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeHash() {
    var c = state.category || 'all';
    var q = state.query || '';
    var hash = '#works';
    if (c !== 'all' || q) {
      hash = '#works?c=' + encodeURIComponent(c) + '&q=' + encodeURIComponent(q);
    }
    if (location.hash !== hash) {
      history.replaceState(null, '', location.pathname + location.search + hash);
    }
  }

  function hasFilterState() {
    return state.category !== 'all' || !!(state.query && String(state.query).length);
  }

  function readHashIntoState() {
    var raw = location.hash || '';
    if (raw === '#works' || raw === '#about') return { scrollOnly: raw.slice(1) };
    if (raw.indexOf('#works?') !== 0) return null;

    var queryStr = raw.slice('#works?'.length);
    var params = Object.create(null);
    var parts = queryStr.split('&');
    for (var i = 0; i < parts.length; i++) {
      var pair = parts[i].split('=');
      var rawKey = pair[0] || '';
      var rawVal = pair.slice(1).join('=') || '';
      var key = decodeParam(rawKey, null);
      if (key === null) continue;
      var valFallback = key === 'c' ? 'all' : '';
      params[key] = decodeParam(rawVal, valFallback);
    }

    var known = knownCategoryIds();
    var c = params.c || 'all';
    if (!known[c]) c = 'all';
    var q = params.q || '';
    return { category: c, query: q };
  }

  function scrollToSection(id) {
    var el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView();
    }
  }

  function findChip(categoryId) {
    if (!els.filters) return null;
    var buttons = els.filters.querySelectorAll('button.chip');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].getAttribute('data-category') === categoryId) return buttons[i];
    }
    return null;
  }

  function findFavButton(workId) {
    if (!els.workList) return null;
    var cards = els.workList.querySelectorAll('li.card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-id') === workId) {
        return cards[i].querySelector('button.card-fav');
      }
    }
    return null;
  }

  function restoreFocus() {
    if (!focusAfterRender) return;
    var target = null;
    if (focusAfterRender.type === 'chip') {
      target = findChip(focusAfterRender.id);
    } else if (focusAfterRender.type === 'fav') {
      target = findFavButton(focusAfterRender.id);
      if (!target) target = findChip(state.category) || findChip('all');
    }
    focusAfterRender = null;
    if (target && typeof target.focus === 'function') target.focus();
  }

  function fillStaticOnce() {
    if (site) {
      if (els.siteTitle) els.siteTitle.textContent = site.title || '';
      document.title = site.title || document.title;
      if (els.heroLine1) els.heroLine1.textContent = site.heroLine1 || '';
      if (els.heroLine2) els.heroLine2.textContent = site.heroLine2 || '';
      if (els.heroText) els.heroText.textContent = site.heroText || '';
      if (els.aboutTitle) els.aboutTitle.textContent = site.aboutTitle || '';
      if (els.siteFooter) els.siteFooter.textContent = site.footer || '';

      if (els.aboutSteps && Array.isArray(site.aboutSteps)) {
        els.aboutSteps.innerHTML = '';
        for (var i = 0; i < site.aboutSteps.length; i++) {
          var step = site.aboutSteps[i];
          var li = document.createElement('li');
          li.className = 'step';

          var num = document.createElement('span');
          num.className = 'step-num';
          num.textContent = (i + 1 < 10 ? '0' : '') + String(i + 1);

          var title = document.createElement('strong');
          title.className = 'step-title';
          title.textContent = step.title || '';

          var text = document.createElement('p');
          text.className = 'step-text';
          text.textContent = step.text || '';

          li.appendChild(num);
          li.appendChild(title);
          li.appendChild(text);
          els.aboutSteps.appendChild(li);
        }
      }
    }

    if (els.sort) {
      els.sort.innerHTML = '';
      var sorts = Eng.SORTS;
      for (var s = 0; s < sorts.length; s++) {
        var opt = document.createElement('option');
        opt.value = sorts[s].id;
        opt.textContent = sorts[s].label;
        els.sort.appendChild(opt);
      }
    }
  }

  function makeStat(num, label) {
    var li = document.createElement('li');
    li.className = 'stat';
    var strong = document.createElement('strong');
    strong.className = 'stat-num';
    strong.textContent = String(num);
    var span = document.createElement('span');
    span.className = 'stat-label';
    span.textContent = label;
    li.appendChild(strong);
    li.appendChild(span);
    return li;
  }

  function renderStats(counts) {
    if (!els.heroStats) return;
    els.heroStats.innerHTML = '';
    els.heroStats.appendChild(makeStat(counts.all, '전체'));
    var cats = Eng.CATEGORIES;
    for (var i = 0; i < cats.length; i++) {
      var id = cats[i].id;
      els.heroStats.appendChild(makeStat(counts[id] || 0, cats[i].label));
    }
  }

  function renderChips(counts) {
    if (!els.filters) return;
    els.filters.innerHTML = '';

    function addChip(id, label, count) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.setAttribute('data-category', id);
      btn.setAttribute('aria-pressed', state.category === id ? 'true' : 'false');
      btn.appendChild(document.createTextNode(label + ' '));
      var span = document.createElement('span');
      span.className = 'chip-count';
      span.textContent = String(count);
      btn.appendChild(span);
      els.filters.appendChild(btn);
    }

    addChip('all', '전체', counts.all || 0);
    var cats = Eng.CATEGORIES;
    for (var i = 0; i < cats.length; i++) {
      addChip(cats[i].id, cats[i].label, counts[cats[i].id] || 0);
    }
    addChip('fav', '즐겨찾기', counts.fav || 0);
  }

  function renderResultCount(filteredLen) {
    if (!els.resultCount) return;
    var q = (state.query || '').trim();
    if (q) {
      els.resultCount.textContent = '‘' + q + '’ 검색 결과 ' + filteredLen + '개';
    } else {
      els.resultCount.textContent = filteredLen + '개 작품';
    }
  }

  function makeCard(work, todayStr) {
    var fav = state.favorites.indexOf(work.id) !== -1;
    var li = document.createElement('li');
    li.className = fav ? 'card is-fav' : 'card';
    li.setAttribute('data-category', work.category);
    li.setAttribute('data-id', work.id);

    var top = document.createElement('div');
    top.className = 'card-top';

    var label = document.createElement('span');
    label.className = 'card-label';
    label.textContent = work.label || '';
    top.appendChild(label);

    if (Eng.isNew(work, todayStr)) {
      var neu = document.createElement('span');
      neu.className = 'card-new';
      neu.textContent = 'NEW';
      top.appendChild(neu);
    }

    var favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'card-fav';
    favBtn.setAttribute('aria-pressed', fav ? 'true' : 'false');
    favBtn.setAttribute('aria-label', fav ? '즐겨찾기에서 빼기' : '즐겨찾기에 추가');
    favBtn.textContent = fav ? '★' : '☆';
    top.appendChild(favBtn);

    li.appendChild(top);

    var cat = document.createElement('p');
    cat.className = 'card-cat';
    cat.textContent = categoryLabel(work.category);
    li.appendChild(cat);

    var title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = work.title || '';
    li.appendChild(title);

    var summary = document.createElement('p');
    summary.className = 'card-summary';
    summary.textContent = work.summary || '';
    li.appendChild(summary);

    if (work.tags && work.tags.length) {
      var tags = document.createElement('ul');
      tags.className = 'card-tags';
      for (var t = 0; t < work.tags.length; t++) {
        var tagLi = document.createElement('li');
        tagLi.textContent = work.tags[t];
        tags.appendChild(tagLi);
      }
      li.appendChild(tags);
    }

    if (work.note) {
      var note = document.createElement('p');
      note.className = 'card-note';
      note.textContent = work.note;
      li.appendChild(note);
    }

    var open = document.createElement('a');
    open.className = 'card-open';
    open.href = work.url;
    open.setAttribute('aria-label', work.title + ' 열기');
    open.textContent = '열기';
    li.appendChild(open);

    return li;
  }

  function renderEmpty(filteredLen, counts) {
    if (!els.empty) return;
    if (filteredLen > 0) {
      els.empty.hidden = true;
      return;
    }
    els.empty.hidden = false;
    if (els.emptyText) {
      if (state.category === 'fav' && (counts.fav || 0) === 0) {
        els.emptyText.textContent = '즐겨찾기한 작품이 없어요. 카드의 ☆을 눌러 보세요';
      } else {
        els.emptyText.textContent = '찾는 작품이 없어요';
      }
    }
  }

  function render() {
    var counts = Eng.countByCategory(works, state.favorites);
    var filtered = Eng.filterWorks(works, {
      category: state.category,
      query: state.query,
      favorites: state.favorites
    });
    var sorted = Eng.sortWorks(filtered, state.sort, state.favorites);
    var todayStr = Eng.todayString();

    renderStats(counts);
    renderChips(counts);
    renderResultCount(sorted.length);

    if (els.search && els.search.value !== state.query) {
      els.search.value = state.query;
    }
    if (els.sort && els.sort.value !== state.sort) {
      els.sort.value = state.sort;
    }

    if (els.workList) {
      els.workList.innerHTML = '';
      for (var i = 0; i < sorted.length; i++) {
        els.workList.appendChild(makeCard(sorted[i], todayStr));
      }
    }

    renderEmpty(sorted.length, counts);
    restoreFocus();
  }

  function setState(patch, opts) {
    opts = opts || {};
    var prevFav = state.favorites;
    var prevSort = state.sort;
    var prevCat = state.category;
    var prevQuery = state.query;

    if (patch.category !== undefined) state.category = patch.category;
    if (patch.query !== undefined) state.query = patch.query;
    if (patch.sort !== undefined) state.sort = patch.sort;
    if (patch.favorites !== undefined) state.favorites = patch.favorites;

    var needSave =
      patch.favorites !== undefined ||
      patch.sort !== undefined ||
      prevFav !== state.favorites ||
      prevSort !== state.sort;
    if (needSave && !opts.skipSave) saveState();

    var needHash =
      !opts.skipHash &&
      (state.category !== prevCat || state.query !== prevQuery || opts.forceHash);
    if (needHash) writeHash();

    render();
  }

  function bindEvents() {
    if (els.filters) {
      els.filters.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('button.chip') : null;
        if (!btn || !els.filters.contains(btn)) return;
        var cat = btn.getAttribute('data-category') || 'all';
        focusAfterRender = { type: 'chip', id: cat };
        setState({ category: cat });
      });
    }

    if (els.workList) {
      els.workList.addEventListener('click', function (e) {
        var open = e.target.closest ? e.target.closest('a.card-open') : null;
        if (open && els.workList.contains(open)) {
          writeHash();
          return;
        }

        var btn = e.target.closest ? e.target.closest('button.card-fav') : null;
        if (!btn || !els.workList.contains(btn)) return;
        var card = btn.closest('li.card');
        if (!card) return;
        var id = card.getAttribute('data-id');
        if (!id) return;
        var had = state.favorites.indexOf(id) !== -1;
        var next = Eng.toggleFavorite(state.favorites, id);
        var alreadyWarned = storageWarned;
        focusAfterRender = { type: 'fav', id: id };
        setState({ favorites: next });
        if (!(storageWarned && !alreadyWarned)) {
          showToast(had ? '즐겨찾기에서 뺐어요' : '즐겨찾기에 넣었어요');
        }
      });
    }

    if (els.search) {
      els.search.addEventListener('input', function () {
        setState({ query: els.search.value });
      });
      els.search.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setState({ query: '' });
        }
      });
    }

    if (els.sort) {
      els.sort.addEventListener('change', function () {
        setState({ sort: els.sort.value });
      });
    }

    if (els.emptyReset) {
      els.emptyReset.addEventListener('click', function () {
        setState({ query: '', category: 'all' });
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key !== '/') return;
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.target && e.target.isContentEditable) return;
      e.preventDefault();
      if (els.search) els.search.focus();
    });

    window.addEventListener('hashchange', function () {
      var raw = location.hash || '';
      if (raw === '#about') {
        scrollToSection('about');
        return;
      }
      if (raw === '#works') {
        if (hasFilterState()) writeHash();
        scrollToSection('works');
        return;
      }
      var info = readHashIntoState();
      if (info && !info.scrollOnly) {
        setState(
          { category: info.category, query: info.query },
          { skipHash: true }
        );
        scrollToSection('works');
      }
    });
  }

  // --- boot ---
  var validated = Eng.validateWorks(works);
  if (!validated.ok) {
    showLoadError('작품 목록에 문제가 있어요');
    if (validated.errors && validated.errors.length) {
      console.error(validated.errors);
    }
    return;
  }

  fillStaticOnce();

  var saved = loadSaved();
  state.favorites = saved.favorites || [];
  state.sort = saved.sort || 'default';

  var hashInfo = readHashIntoState();
  var scrollTarget = null;
  if (hashInfo) {
    if (hashInfo.scrollOnly) {
      scrollTarget = hashInfo.scrollOnly;
    } else {
      state.category = hashInfo.category;
      state.query = hashInfo.query;
    }
  }

  bindEvents();
  render();

  if (scrollTarget) {
    scrollToSection(scrollTarget);
  } else if (hashInfo && (hashInfo.category || hashInfo.query !== undefined)) {
    scrollToSection('works');
  }
})();
