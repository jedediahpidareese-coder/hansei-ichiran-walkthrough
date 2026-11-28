/* ============================================================
   Hansei Ichiran page viewer (revised)
   ------------------------------------------------------------
   Left  : the page image (OpenSeadragon, single-image source) with boxes
           placed in image coordinates; they pan and zoom with the page.
           Hover a box to highlight its row; click it to zoom and open its detail.
   Right : the page summary and the figures on the page; hover a row to light
           up its box; click it to zoom and open its detail.
   Top   : notes in English or in modern Japanese; a domain search; a fascicle
           filter; a list of pages grouped by domain.

   Start-up fetches data/index.json only. Opening a page fetches that page's
   bundle (data/p/<data id>.json?h=<hash>), then its image.

   Addresses (in the hash):
     #p=<image stem>          a page-side by its image name (lower_p045_left)
     #p=<entry id>            an entry by id (saga_kokudaka)
     #d=<slug>                a domain's first page-side; the page list is narrowed to it
     #d=<slug>&p=<stem|id>    a page-side within a domain's narrowed list
     &v=<number>[~n]          after either: highlight the row and box whose figure
                              equals the number (the n-th such with ~n)
   ============================================================ */

/* ---------------- pure functions (no DOM; tested by _test_addresses.mjs) ---------------- */
var HIPure = (function () {
  'use strict';

  // old form -> new form, folded in searches always
  const KANJI_FOLD = {
    '髙': '高', '﨑': '崎', '內': '内', '戶': '戸', '澤': '沢', '邨': '村', '兒': '児', '鹽': '塩',
    '豐': '豊', '龜': '亀', '濱': '浜', '廣': '広', '德': '徳', '會': '会', '縣': '県', '國': '国',
  };
  // 嘉/賀 and 邑/村 are not folded here: they name the same domain only where the
  // domain list gives both spellings, and each domain's aliases list both in that case.

  function foldKanji(s) {
    return [...String(s == null ? '' : s)].map(c => KANJI_FOLD[c] || c).join('');
  }
  function foldRoman(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[\s\-‐‑–—'’.・]/g, '');
  }
  function foldQuery(s) { return foldRoman(foldKanji(s)); }

  // labels: drop bracketed notes and spaces, fold old and new forms (as the earlier viewer did)
  const LABEL_FOLD = { '雜': '雑', '兒': '児', '廣': '広', '豐': '豊', '澤': '沢', '眞': '真', '龍': '竜', '邨': '村', '佛': '仏', '國': '国', '會': '会', '學': '学', '產': '産' };
  function normField(s) {
    if (!s) return '';
    s = String(s).replace(/[（(][^)）]*[)）]/g, '').replace(/\s+/g, '');
    return [...s].map(c => LABEL_FOLD[c] || c).join('');
  }

  function parseNum(s) {
    if (s == null) return null;
    const t = String(s).replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
  }

  /* "#p=lower_p045_left&v=724739~2" -> {p, d, v, n} */
  function parseHash(hash) {
    const out = { p: null, d: null, v: null, n: 1 };
    let h = String(hash || '');
    if (h.startsWith('#')) h = h.slice(1);
    if (!h) return out;
    h.split('&').forEach(part => {
      const i = part.indexOf('=');
      if (i < 0) return;
      const k = part.slice(0, i).trim();
      let val;
      try { val = decodeURIComponent(part.slice(i + 1)).trim(); } catch (e) { val = part.slice(i + 1).trim(); }
      if (!val) return;
      if (k === 'p') out.p = val;
      else if (k === 'd') out.d = val.toLowerCase();
      else if (k === 'v') {
        const m = /^(-?[\d,]+(?:\.\d+)?)(?:~(\d+))?$/.exec(val);
        if (m) {
          out.v = parseNum(m[1]);
          if (m[2]) out.n = Math.max(1, parseInt(m[2], 10));
        }
      }
    });
    return out;
  }

  /* {p, d, v, n} -> "#d=saga&p=lower_p046_right&v=354450" */
  function writeHash(st) {
    const parts = [];
    if (st && st.d) parts.push('d=' + encodeURIComponent(st.d));
    if (st && st.p) parts.push('p=' + encodeURIComponent(st.p));
    if (st && st.v != null && (st.d || st.p)) parts.push('v=' + String(st.v) + (st.n && st.n > 1 ? '~' + st.n : ''));
    return parts.length ? '#' + parts.join('&') : '';
  }

  /* lookup tables over index.pages */
  function buildLookups(pages) {
    const byId = new Map(), byStem = new Map();
    pages.forEach((p, i) => {
      byId.set(p.id, i);
      const prev = byStem.get(p.stem);
      // a stem opens its first entry in sequence order, preferring an entry that is not a second listing
      if (prev === undefined) byStem.set(p.stem, i);
      else if (pages[prev].id !== pages[prev].data && p.id === p.data) byStem.set(p.stem, i);
    });
    return { byId, byStem };
  }
  /* "lower_p045_left" or "saga_kokudaka" -> entry index, or -1 */
  function resolvePage(lookups, key) {
    if (!key) return -1;
    if (lookups.byStem.has(key)) return lookups.byStem.get(key);
    if (lookups.byId.has(key)) return lookups.byId.get(key);
    return -1;
  }
  /* the shortest key that opens exactly this entry */
  function pageKey(pages, lookups, i) {
    const p = pages[i];
    return lookups.byStem.get(p.stem) === i ? p.stem : p.id;
  }

  /* the rows (and, failing that, boxes) whose figure equals v; returns the n-th (1-based) or null */
  function findFigure(rows, boxes, v, n) {
    if (v == null) return null;
    n = n || 1;
    const exact = [], whole = [];
    (rows || []).forEach((r, i) => {
      const x = parseNum(r.parsed);
      if (x == null) return;
      if (x === v) exact.push({ row: i, box: r.box || null });
      else if (Math.trunc(x) === Math.trunc(v) && Number.isInteger(v)) whole.push({ row: i, box: r.box || null });
    });
    let list = exact.length ? exact : whole;
    if (!list.length) {
      (boxes || []).forEach(b => {
        const x = parseNum(b.value);
        if (x != null && (x === v || (Number.isInteger(v) && Math.trunc(x) === v))) list.push({ row: null, box: b.id });
      });
    }
    return list[n - 1] || null;
  }

  /* domain search: romanized names without macrons, case or hyphens; kanji in old or new forms */
  function prepareDomains(domains) {
    (domains || []).forEach(d => { d._keys = [...new Set((d.aliases || []).concat([d.name_jp, d.name_en, d.slug]).map(foldQuery).filter(Boolean))]; });
    return domains;
  }
  function searchDomains(domains, q, limit) {
    const fq = foldQuery(q);
    if (!fq) return [];
    const hits = [];
    (domains || []).forEach(d => {
      const keys = d._keys || [...new Set((d.aliases || []).concat([d.name_jp, d.name_en, d.slug]).map(foldQuery).filter(Boolean))];
      let best = 9;
      keys.forEach(k => {
        if (k === fq) best = Math.min(best, 0);
        else if (k.startsWith(fq)) best = Math.min(best, 1);
        else if (k.includes(fq)) best = Math.min(best, 2);
      });
      if (best < 9) hits.push({ d, best });
    });
    hits.sort((a, b) => a.best - b.best || a.d.name_en.localeCompare(b.d.name_en));
    return hits.slice(0, limit || 12).map(h => h.d);
  }

  /* kanji page number for display beside the arabic one */
  function pageLabel(p) {
    if (!p || !p.book_page) return '';
    return p.page_n != null ? `page ${p.page_n} (${p.book_page})` : `page ${p.book_page}`;
  }
  function fascicleLabel(f) { return Number(f) ? `Fascicle ${f}` : 'Front matter'; }

  function altText(p) {
    if (!p) return 'Page image';
    const where = [pageLabel(p) ? 'printed ' + pageLabel(p) : '', fascicleLabel(p.fascicle).toLowerCase(), `volume ${p.volume}`].filter(Boolean).join(', ');
    const who = p.domain_jp ? `${p.domain_en} (${p.domain_jp})` : p.domain_en;
    return `Scan of the Hansei Ichiran, ${where}: ${who}`;
  }

  function citation(p, volumes, address) {
    const vol = (volumes && volumes[String(p.volume)]) || {};
    const parts = [
      'Ōtsuka Takematsu, ed. Hansei ichiran (藩制一覧)',
      `vol. ${p.volume}`,
      `Nihon Shiseki Kyōkai, ${vol.year || '1928-29'}`,
    ];
    let s = parts.join(', ') + '.';
    if (p.book_page) s += ` ${p.page_n != null ? 'P. ' + p.page_n + ' (' + p.book_page + ')' : 'P. ' + p.book_page}.`;
    if (vol.ndl) s += ` National Diet Library Digital Collections, persistent ID ${vol.ndl}.`;
    if (address) s += ` ${address}`;
    return s;
  }

  return { KANJI_FOLD, foldKanji, foldRoman, foldQuery, normField, parseNum, parseHash, writeHash,
           buildLookups, resolvePage, pageKey, findFigure, prepareDomains, searchDomains,
           pageLabel, fascicleLabel, altText, citation };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HIPure;

/* ---------------- the app (browser only) ---------------- */
if (typeof document !== 'undefined') (function () {
  'use strict';
  const P = HIPure;
  const $ = (sel) => document.querySelector(sel);

  let INDEX = null, pages = [], lookups = null, domainsBySlug = new Map();
  let current = -1, currentBundle = null, openToken = 0;
  let viewMoved = false;
  let narrow = null;            // slug or null
  let fascicle = 'all';         // 'all' or '0'..'9'
  let lang = 'en';              // 'en' or 'modern_jp'
  let pendingFigure = null;     // {v, n} to highlight once the image has opened
  let hashFigure = null;        // {v, n} kept in the address while its page is open
  let viewer = null;
  let overlaysById = {};
  let displayRows = [];
  const bundleCache = new Map();

  function escapeHtml(s) {
    if (s == null) return '';
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function imageUrl(p) { return INDEX.image_base + encodeURIComponent(p.stem) + '.' + INDEX.image_ext; }
  function bundleUrl(p) { return `data/p/${encodeURIComponent(p.data)}.json?h=${p.h}`; }
  function loadBundle(p) {
    if (!bundleCache.has(p.data)) {
      bundleCache.set(p.data, fetch(bundleUrl(p)).then(r => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      }).catch(e => { bundleCache.delete(p.data); throw e; }));
    }
    return bundleCache.get(p.data);
  }

  /* ---------------- page type for list labels ---------------- */
  function pageType(p) {
    const t = (p.topic || '').toLowerCase();
    const tn = p.fascicle || 0;
    const off = /official|officer|職員|councill|governor|chiji|shokuin|参事|san.?ji|roster|appointee|shosanji|personnel|administrative/.test(t);
    const mil = /militar|兵隊|\btroop|\barmy|battalion|platoon|artiller|warship|\bnavy\b|heitai|銃|砲|\bcorps\b|soldier|standing army/.test(t);
    if (tn === 0) return /colophon|imprint|奥付/.test(t) ? 'Colophon' : 'Contents';
    if (tn >= 8) {
      if (mil && !off) return 'Troops';
      if (off && !mil) return 'Officials';
      return 'Officials and troops';
    }
    const pop = /demograph|population|household|status.?(class|group)|census|male|female|人口|outcaste|clerg|retainer/.test(t);
    const fis = /kokudaka|land assess|land yield|land.?tax|fiscal|\btax|revenue|product|gendaka|currency|草高|assessed|landholding/.test(t);
    if (pop && fis) return 'Land, taxes and people';
    if (pop) return 'Population and households';
    if (fis) return 'Land and taxes';
    return 'Land, taxes and people';
  }

  /* ---------------- the narrowed list ---------------- */
  function navList() {
    let list;
    if (narrow && domainsBySlug.has(narrow)) {
      list = domainsBySlug.get(narrow).pages.map(id => lookups.byId.get(id)).filter(i => i !== undefined);
    } else {
      list = pages.map((p, i) => i);
    }
    if (fascicle !== 'all') list = list.filter(i => String(pages[i].fascicle) === fascicle);
    return list;
  }
  function neighbours() {
    const list = navList();
    const pos = list.indexOf(current);
    if (pos >= 0) return { prev: pos > 0 ? list[pos - 1] : -1, next: pos < list.length - 1 ? list[pos + 1] : -1, pos, len: list.length };
    const seq = current >= 0 ? pages[current].seq : 0;
    const after = list.filter(i => pages[i].seq > seq), before = list.filter(i => pages[i].seq < seq);
    return { prev: before.length ? before[before.length - 1] : -1, next: after.length ? after[0] : -1, pos: -1, len: list.length };
  }

  function renderPageList() {
    const box = $('#page-list');
    const list = navList();
    const groups = [], byKey = new Map();
    list.forEach(i => {
      const p = pages[i];
      const key = p.domain_jp || p.domain_en || 'front';
      if (!byKey.has(key)) { const g = { key, p, items: [] }; byKey.set(key, g); groups.push(g); }
      byKey.get(key).items.push(i);
    });
    if (!groups.length) { box.innerHTML = '<p class="page-list-empty">No pages in this selection.</p>'; return; }
    box.innerHTML = groups.map(g => {
      const head = g.p.domain_jp
        ? `<span class="pl-jp">${escapeHtml(g.p.domain_jp)}</span> <span class="pl-en">${escapeHtml(g.p.domain_en)}</span>`
        : `<span class="pl-en">${escapeHtml(g.p.domain_en)}</span>`;
      const items = g.items.map(i => {
        const p = pages[i];
        const bits = [P.fascicleLabel(p.fascicle), p.book_page ? P.pageLabel(p) : '', pageType(p)].filter(Boolean).join(' · ');
        return `<li><button type="button" data-i="${i}" class="${i === current ? 'is-current' : ''}" title="${escapeHtml(p.topic)}">${escapeHtml(bits)}</button></li>`;
      }).join('');
      return `<section class="pl-group"><h3>${head} <span class="pl-count">${g.items.length}</span></h3><ul>${items}</ul></section>`;
    }).join('');
  }
  function toggleList(show) {
    const box = $('#page-list');
    const on = show == null ? box.hidden : show;
    if (on) {
      renderPageList();
      box.hidden = false;
      const cur = box.querySelector('.is-current');
      if (cur) cur.scrollIntoView({ block: 'center' });
    } else box.hidden = true;
    $('#list-toggle').setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  function renderNarrowChip() {
    const chip = $('#narrow-chip');
    if (narrow && domainsBySlug.has(narrow)) {
      const d = domainsBySlug.get(narrow);
      $('#narrow-label').textContent = `Pages of ${d.name_en} (${d.name_jp}): ${d.pages.length}`;
      chip.hidden = false;
    } else chip.hidden = true;
  }

  function renderNav() {
    const nb = neighbours();
    $('#prev-page').disabled = nb.prev < 0;
    $('#next-page').disabled = nb.next < 0;
    $('#page-count').textContent = nb.pos >= 0 ? `${nb.pos + 1} of ${nb.len}` : `${nb.len} pages`;
    renderNarrowChip();
    if (!$('#page-list').hidden) renderPageList();
  }

  /* ---------------- page meta ---------------- */
  function domainOf(slug) { return domainsBySlug.get(slug); }
  function renderPageMeta(p, entry) {
    const pl = P.pageLabel(p);
    $('#image-caption').textContent = [`Volume ${p.volume}`, P.fascicleLabel(p.fascicle), pl].filter(Boolean).join(' · ');
    $('#osd').setAttribute('aria-label', P.altText(p));
    const links = (p.slugs || []).map(s => {
      const d = domainOf(s);
      if (!d) return '';
      return `<li><a href="../domains/${encodeURIComponent(s)}.html">${escapeHtml(d.name_en)} <span class="jp">${escapeHtml(d.name_jp)}</span></a>` +
             (narrow === s ? '' : ` <a class="narrow-link" href="${P.writeHash({ d: s })}">pages of this domain only</a>`) + `</li>`;
    }).join('');
    const e = entry || {};
    $('#page-summary').innerHTML = `
      <div class="summary-title">
        <span class="summary-domain">${escapeHtml(p.domain_jp)} ${p.domain_en ? `<span class="summary-domain-en">${p.domain_jp ? '(' + escapeHtml(p.domain_en) + ')' : escapeHtml(p.domain_en)}</span>` : ''}</span>
        ${pl ? `<span class="summary-bookpage">${escapeHtml(pl)}</span>` : ''}
      </div>
      <div class="summary-topic">Volume ${p.volume} · ${escapeHtml(P.fascicleLabel(p.fascicle))} — ${escapeHtml(e.topic || p.topic)}</div>
      ${e.header_jp ? `<span class="summary-kanji">${escapeHtml(e.header_jp)}</span>` : ''}
      ${e.header_en ? `<span class="summary-en-head">${escapeHtml(e.header_en)}</span>` : ''}
      ${e.summary ? `<p>${escapeHtml(e.summary)}</p>` : (entry ? '' : '<p class="muted">Loading this page…</p>')}
      ${links ? `<ul class="domain-links" aria-label="Domain pages">${links}</ul>` : ''}
      <div class="cite">
        <button type="button" id="cite-btn" class="cite-btn" aria-expanded="false">Cite this page</button>
        <div id="cite-box" class="cite-box" hidden>
          <p id="cite-text"></p>
          <button type="button" id="cite-copy" class="cite-copy">Copy</button>
        </div>
      </div>`;
    const btn = $('#cite-btn');
    btn.addEventListener('click', () => {
      const box = $('#cite-box');
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
      if (!box.hidden) {
        const addr = location.href.split('#')[0] + '#p=' + encodeURIComponent(P.pageKey(pages, lookups, current));
        $('#cite-text').textContent = P.citation(p, INDEX.volumes, addr);
      }
    });
    $('#cite-copy').addEventListener('click', () => {
      const t = $('#cite-text').textContent;
      const done = () => { $('#cite-copy').textContent = 'Copied'; setTimeout(() => { const c = $('#cite-copy'); if (c) c.textContent = 'Copy'; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => selectText($('#cite-text')));
      else selectText($('#cite-text'));
    });
  }
  function selectText(el) {
    const r = document.createRange(); r.selectNodeContents(el);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }

  /* ---------------- furigana ---------------- */
  function gloss(label) { return (currentBundle && currentBundle.glossary && currentBundle.glossary[label]) || {}; }
  function renderLabel(label) {
    const g = gloss(label);
    if (g.furigana) return `<ruby>${escapeHtml(label)}<rt>${escapeHtml(g.furigana)}</rt></ruby>`;
    return escapeHtml(label);
  }

  /* ---------------- cross-highlight ---------------- */
  function boxById(id) { return currentBundle ? currentBundle.boxes.find(b => b.id === id) : null; }
  function setActive({ box = null, row = null, scrollRow = false } = {}) {
    Object.entries(overlaysById).forEach(([id, el]) => el.classList.toggle('active', id === box));
    let first = null;
    document.querySelectorAll('.extract-table tr[data-row]').forEach(tr => {
      const i = Number(tr.dataset.row);
      const on = (row != null && i === row) || (box != null && displayRows[i] && displayRows[i].box === box);
      tr.classList.toggle('active', on);
      if (on && !first) first = tr;
    });
    if (scrollRow && first) {
      const pane = $('.data-pane');
      const rr = first.getBoundingClientRect(), pr = pane.getBoundingClientRect();
      if (rr.top < pr.top + 60 || rr.bottom > pr.bottom - 10) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  function clearActive() {
    Object.values(overlaysById).forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.extract-table tr.active').forEach(tr => tr.classList.remove('active'));
  }

  /* ---------------- on-page tooltip ---------------- */
  function showTip(b, clientX, clientY) {
    const tip = $('#osd-tip');
    const main = lang === 'modern_jp' ? (b.modern_jp || b.printed) : (b.en || b.modern_jp || b.printed);
    const cls = lang === 'en' ? 'tip-en' : 'tip-kanji';
    tip.innerHTML = `<span class="${cls}">${escapeHtml(main)}</span>` + (b.value ? `<span class="tip-val">${escapeHtml(b.value)}</span>` : '');
    tip.hidden = false;
    const pane = $('.page-pane').getBoundingClientRect();
    let x = clientX - pane.left + 16, y = clientY - pane.top + 14;
    tip.style.left = '0px'; tip.style.top = '0px';
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > pane.width - 8) x = clientX - pane.left - tw - 14;
    if (y + th > pane.height - 8) y = clientY - pane.top - th - 14;
    tip.style.left = Math.max(6, x) + 'px';
    tip.style.top = Math.max(6, y) + 'px';
  }
  function hideTip() { $('#osd-tip').hidden = true; }

  /* ---------------- the table ---------------- */
  function renderTable() {
    const tbody = $('#extract-rows');
    tbody.innerHTML = '';
    displayRows = [];
    $('#col2-head').textContent = lang === 'en' ? 'English' : 'Reading';
    if (!currentBundle) return;
    const seen = new Set();
    currentBundle.rows.forEach(r => {
      // only exact duplicates (same label, figure and unit) are shown once
      const k = `${P.normField(r.field_jp)}|${r.parsed}|${r.unit || ''}`;
      if (seen.has(k)) return;
      seen.add(k);
      displayRows.push(r);
    });
    if (!displayRows.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty">No figures recorded for this page.</td></tr>';
      return;
    }
    displayRows.forEach((r, i) => {
      const tr = document.createElement('tr');
      tr.dataset.row = String(i);
      const g = gloss(r.field_jp);
      if (r.box) tr.classList.add('has-anno');
      const col2 = lang === 'en' ? (g.en || '') : (g.furigana || '');
      tr.innerHTML = `
        <td class="field-jp">${r.box ? '<span class="dot-anno" aria-hidden="true"></span>' : ''}${renderLabel(r.field_jp)}</td>
        <td class="field-en">${escapeHtml(col2)}</td>
        <td class="value">${escapeHtml(r.parsed)}</td>
        <td class="unit">${escapeHtml(r.unit || '')}</td>`;
      tr.tabIndex = 0;
      tr.addEventListener('mouseenter', () => setActive({ box: r.box || null, row: i }));
      tr.addEventListener('mouseleave', clearActive);
      const act = () => { if (r.box) zoomToBox(r.box); openDetail({ row: i, box: r.box || null }); };
      tr.addEventListener('click', act);
      tr.addEventListener('keydown', e => { if (e.key === 'Enter') act(); });
      tbody.appendChild(tr);
    });
  }

  /* ---------------- boxes on the image ---------------- */
  function rectFor(b) { return new OpenSeadragon.Rect(b.x, b.y, b.w, b.h); }
  function addOverlays() {
    overlaysById = {};
    if (!currentBundle) return;
    currentBundle.boxes.forEach(b => {
      const el = document.createElement('div');
      el.className = 'hl-box' + (String(b.label).startsWith('○') ? ' is-marker' : '');
      el.dataset.box = b.id;
      el.addEventListener('mouseenter', e => { setActive({ box: b.id, scrollRow: true }); showTip(b, e.clientX, e.clientY); });
      el.addEventListener('mousemove', e => showTip(b, e.clientX, e.clientY));
      el.addEventListener('mouseleave', () => { clearActive(); hideTip(); });
      viewer.addOverlay({ element: el, location: viewer.viewport.imageToViewportRectangle(rectFor(b)) });
      overlaysById[b.id] = el;
    });
  }
  /* Re-place every box from scratch on open and on resize: a page opened while its container
     was collapsed (a background tab) computes every box against a degenerate viewport. */
  function placeOverlays() {
    if (!viewer || viewer.world.getItemCount() === 0) return;
    viewer.clearOverlays();
    addOverlays();
  }
  function zoomToBox(id) {
    const b = boxById(id);
    if (!b || !viewer) return;
    viewMoved = true;
    const r = rectFor(b);
    const padX = r.width * 3.2, padY = r.height * 0.18;
    const padded = new OpenSeadragon.Rect(r.x - padX, r.y - padY, r.width + padX * 2, r.height + padY * 2);
    viewer.viewport.fitBoundsWithConstraints(viewer.viewport.imageToViewportRectangle(padded), false);
    const el = overlaysById[id];
    if (el) el.classList.add('active');
  }

  /* ---------------- detail window ---------------- */
  function drawCrop(b) {
    const canvas = $('#detail-crop');
    const p = pages[current];
    if (!b) { canvas.style.display = 'none'; return; }
    canvas.style.display = '';
    canvas.setAttribute('aria-label', `The box for ${b.label} on ${P.pageLabel(p) || 'this page'}, as printed: ${b.printed}`);
    const ctx = canvas.getContext('2d');
    canvas.width = 10; canvas.height = 10; ctx.clearRect(0, 0, 10, 10);
    const img = new Image();
    const token = openToken;
    img.onload = () => {
      if (token !== openToken) return;
      const padX = Math.max(14, b.w * 0.25), padY = Math.max(14, b.h * 0.06);
      const x0 = Math.max(0, b.x - padX), y0 = Math.max(0, b.y - padY);
      const x1 = Math.min(img.naturalWidth, b.x + b.w + padX), y1 = Math.min(img.naturalHeight, b.y + b.h + padY);
      const sw = Math.max(1, x1 - x0), sh = Math.max(1, y1 - y0);
      const scale = Math.min(1, 1600 / Math.max(sw, sh));
      canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
      ctx.drawImage(img, x0, y0, sw, sh, 0, 0, canvas.width, canvas.height);
    };
    img.src = imageUrl(p);
  }
  function openDetail({ row = null, box = null }) {
    const r = row != null ? displayRows[row] : (box ? displayRows.find(x => x.box === box) : null);
    const b = box ? boxById(box) : (r && r.box ? boxById(r.box) : null);
    const label = (b && b.label) || (r && r.field_jp) || '';
    const g = gloss(r ? r.field_jp : label);
    $('#detail-master').textContent = label;
    $('#detail-kanji').textContent = (b && b.printed) || (r ? (r.raw || `${r.field_jp} ${r.parsed || ''}`) : '—');
    $('#detail-modern-jp').textContent = (b && b.modern_jp) || (g.furigana ? `${r ? r.field_jp : label}（${g.furigana}）` : '—');
    $('#detail-en').textContent = (b && b.en) || g.en || 'No English note has been written for this label.';
    $('#detail-value').textContent = r ? `${r.parsed}${r.unit ? ' ' + r.unit : ''}` : ((b && b.value) || '—');
    drawCrop(b);
    const zlink = $('#detail-zoom-link');
    zlink.style.display = b ? '' : 'none';
    zlink.onclick = () => { closeDetail(); if (b) zoomToBox(b.id); };
    $('#detail-modal').hidden = false;
    $('#detail-close').focus();
  }
  function closeDetail() { $('#detail-modal').hidden = true; }

  /* ---------------- the address ---------------- */
  function writeAddress() {
    if (current < 0) return;
    const st = { d: null, p: null, v: null, n: 1 };
    if (narrow && domainsBySlug.has(narrow)) {
      st.d = narrow;
      const first = lookups.byId.get(domainsBySlug.get(narrow).pages[0]);
      if (current !== first || hashFigure) st.p = P.pageKey(pages, lookups, current);
    } else st.p = P.pageKey(pages, lookups, current);
    if (hashFigure) { st.v = hashFigure.v; st.n = hashFigure.n; }
    const h = P.writeHash(st);
    if (h !== location.hash) history.replaceState(null, '', location.pathname + location.search + h);
  }
  function applyHash() {
    const st = P.parseHash(location.hash);
    let target = -1;
    if (st.d && domainsBySlug.has(st.d)) {
      narrow = st.d;
      const first = lookups.byId.get(domainsBySlug.get(st.d).pages[0]);
      target = st.p ? P.resolvePage(lookups, st.p) : first;
      if (target === undefined || target < 0) target = first === undefined ? -1 : first;
    } else {
      narrow = null;
      if (st.p) target = P.resolvePage(lookups, st.p);
    }
    const missing = (st.p || st.d) && target < 0;
    if (target < 0) target = 0;
    hashFigure = st.v != null ? { v: st.v, n: st.n } : null;
    openEntry(target, { figure: hashFigure, notice: missing ? 'The page or domain in this address was not found; the first page is shown.' : '' });
  }

  /* ---------------- page load ---------------- */
  async function openEntry(i, opts = {}) {
    if (i < 0 || i >= pages.length) return;
    const token = ++openToken;
    if (!opts.figure) hashFigure = null;
    current = i;
    const p = pages[i];
    hideTip(); closeDetail();
    pendingFigure = opts.figure || null;
    currentBundle = null;
    renderPageMeta(p, null);
    renderTable();
    $('#extract-rows').innerHTML = '<tr><td colspan="4" class="empty">Loading…</td></tr>';
    setNote(opts.notice || '');
    renderNav();
    writeAddress();
    viewer.clearOverlays();
    overlaysById = {};
    let bundle = null;
    try { bundle = await loadBundle(p); }
    catch (e) {
      if (token !== openToken) return;
      $('#extract-rows').innerHTML = '<tr><td colspan="4" class="empty">The figures for this page could not be loaded.</td></tr>';
    }
    if (token !== openToken) return;
    if (bundle) {
      currentBundle = bundle;
      renderPageMeta(p, bundle.entries[p.id] || bundle.entries[p.data] || null);
      renderTable();
    }
    viewer.open({ type: 'image', url: imageUrl(p) });
  }
  function setNote(t) {
    const n = $('#figure-note');
    n.textContent = t;
    n.hidden = !t;
  }
  function applyPendingFigure() {
    if (!pendingFigure || !currentBundle) return;
    const f = pendingFigure;
    pendingFigure = null;
    const hit = P.findFigure(displayRows, currentBundle.boxes, f.v, f.n);
    if (!hit) { setNote(`No figure equal to ${f.v.toLocaleString('en-US')} is recorded on this page.`); return; }
    setActive({ box: hit.box, row: hit.row, scrollRow: true });
    if (hit.row != null) {
      const tr = document.querySelector(`.extract-table tr[data-row="${hit.row}"]`);
      if (tr) { tr.classList.add('is-target'); tr.scrollIntoView({ block: 'center' }); }
    }
    if (hit.box) { zoomToBox(hit.box); const el = overlaysById[hit.box]; if (el) el.classList.add('is-target'); }
  }

  /* ---------------- search ---------------- */
  function renderSearch() {
    const q = $('#domain-search').value;
    const ul = $('#search-results');
    const hits = P.searchDomains(INDEX.domains, q, 12);
    if (!q.trim()) { ul.hidden = true; ul.innerHTML = ''; return; }
    ul.innerHTML = hits.length
      ? hits.map((d, k) => `<li role="option"><a href="${P.writeHash({ d: d.slug })}" data-k="${k}"><span class="sr-en">${escapeHtml(d.name_en)}</span> <span class="sr-jp">${escapeHtml(d.name_jp)}</span> <span class="sr-n">${d.pages.length} page${d.pages.length === 1 ? '' : 's'}</span></a></li>`).join('')
      : '<li class="sr-none">No domain matches.</li>';
    ul.hidden = false;
  }
  function closeSearch() { $('#search-results').hidden = true; }

  /* ---------------- init ---------------- */
  async function init() {
    try {
      const r = await fetch('data/index.json');
      if (!r.ok) throw new Error(String(r.status));
      INDEX = await r.json();
    } catch (e) {
      document.body.innerHTML = `<p style="padding:40px;color:#a8362a;font-family:Georgia,serif">The page list could not be loaded (${escapeHtml(e.message)}).</p>`;
      return;
    }
    pages = INDEX.pages;
    lookups = P.buildLookups(pages);
    P.prepareDomains(INDEX.domains);
    INDEX.domains.forEach(d => domainsBySlug.set(d.slug, d));

    viewer = OpenSeadragon({
      id: 'osd',
      prefixUrl: 'https://cdn.jsdelivr.net/npm/openseadragon@4.1.0/build/openseadragon/images/',
      showNavigationControl: false,
      showNavigator: true,
      navigatorPosition: 'BOTTOM_RIGHT',
      navigatorHeight: 92, navigatorWidth: 70,
      navigatorBorderColor: 'rgba(200,90,50,0.7)',
      navigatorDisplayRegionColor: 'rgba(200,90,50,0.9)',
      minZoomImageRatio: 0.7,
      maxZoomPixelRatio: 2.4,
      visibilityRatio: 0.85,
      constrainDuringPan: true,
      animationTime: 0.7,
      springStiffness: 7,
      gestureSettingsTouch: { pinchToZoom: true, flickEnabled: true, clickToZoom: false, dblClickToZoom: true },
      gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true },
      zoomPerScroll: 1.35,
      immediateRender: false,
      preserveImageSizeOnResize: true,
    });
    // The page is refitted to the frame whenever the frame changes size, until the reader
    // zooms, pans or opens a figure; after that the reader's view is kept.
    viewer.addHandler('open', () => { viewMoved = false; viewer.viewport.goHome(true); placeOverlays(); applyPendingFigure(); });
    viewer.addHandler('resize', () => { if (!viewMoved && viewer.isOpen()) viewer.viewport.goHome(true); placeOverlays(); });
    ['canvas-drag', 'canvas-scroll', 'canvas-pinch', 'canvas-double-click'].forEach(ev => viewer.addHandler(ev, () => { viewMoved = true; }));
    if (window.ResizeObserver) {
      const osdEl = document.getElementById('osd');
      let lastW = osdEl.clientWidth, lastH = osdEl.clientHeight;
      new ResizeObserver(() => {
        const w = osdEl.clientWidth, h = osdEl.clientHeight;
        if (w > 2 && (w !== lastW || h !== lastH)) {
          lastW = w; lastH = h;
          if (viewer.isOpen()) { viewer.forceResize(); if (!viewMoved) viewer.viewport.goHome(true); placeOverlays(); }
        }
      }).observe(osdEl);
    }
    // a click (not a drag) on the image opens the detail of the smallest box under it
    viewer.addHandler('canvas-click', (event) => {
      if (!event.quick || !currentBundle) return;
      const ipt = viewer.viewport.viewportToImageCoordinates(viewer.viewport.pointFromPixel(event.position));
      let best = null, bestArea = Infinity;
      currentBundle.boxes.forEach(b => {
        if (ipt.x >= b.x && ipt.x <= b.x + b.w && ipt.y >= b.y && ipt.y <= b.y + b.h && b.w * b.h < bestArea) { bestArea = b.w * b.h; best = b; }
      });
      if (best) { hideTip(); zoomToBox(best.id); openDetail({ box: best.id }); }
    });

    const go = (i) => { if (i >= 0) openEntry(i); };
    $('#prev-page').addEventListener('click', () => go(neighbours().prev));
    $('#next-page').addEventListener('click', () => go(neighbours().next));
    $('#zoom-in').addEventListener('click', () => { viewMoved = true; viewer.viewport.zoomBy(1.5).applyConstraints(); });
    $('#zoom-out').addEventListener('click', () => { viewMoved = true; viewer.viewport.zoomBy(1 / 1.5).applyConstraints(); });
    $('#zoom-home').addEventListener('click', () => { viewMoved = false; viewer.viewport.goHome(); });

    $('#list-toggle').addEventListener('click', () => toggleList());
    $('#page-list').addEventListener('click', e => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      toggleList(false);
      openEntry(Number(b.dataset.i));
    });
    $('#fascicle-filter').addEventListener('change', e => {
      fascicle = e.target.value;
      const list = navList();
      if (list.length && list.indexOf(current) < 0) openEntry(list[0]);
      else renderNav();
    });
    $('#narrow-clear').addEventListener('click', () => {
      narrow = null;
      hashFigure = null;
      writeAddress();
      renderNav();
      renderPageMeta(pages[current], currentBundle ? (currentBundle.entries[pages[current].id] || null) : null);
    });

    const input = $('#domain-search');
    input.addEventListener('input', renderSearch);
    input.addEventListener('focus', renderSearch);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const a = $('#search-results a');
        if (a) { location.hash = a.getAttribute('href'); closeSearch(); input.blur(); }
      } else if (e.key === 'Escape') { closeSearch(); input.blur(); }
    });
    $('#search-results').addEventListener('click', e => {
      const a = e.target.closest('a');
      if (a) { closeSearch(); input.value = ''; }
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('.search-wrap')) closeSearch();
      if (!e.target.closest('#page-list') && !e.target.closest('#list-toggle') && !$('#page-list').hidden) toggleList(false);
    });

    document.querySelectorAll('.lang-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        lang = btn.dataset.lang;
        renderTable();
      });
    });

    $('#detail-close').addEventListener('click', closeDetail);
    $('#detail-modal').addEventListener('click', e => { if (e.target.id === 'detail-modal') closeDetail(); });

    document.addEventListener('keydown', e => {
      const tag = (e.target.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const modalOpen = !$('#detail-modal').hidden;
      if (e.key === 'Escape') {
        if (modalOpen) closeDetail();
        else if (!$('#page-list').hidden) toggleList(false);
        else viewer.viewport.goHome();
      }
      else if (e.key === 'ArrowRight' && !modalOpen) go(neighbours().next);
      else if (e.key === 'ArrowLeft' && !modalOpen) go(neighbours().prev);
      else if (e.key === '+' || e.key === '=') viewer.viewport.zoomBy(1.4).applyConstraints();
      else if (e.key === '-') viewer.viewport.zoomBy(1 / 1.4).applyConstraints();
      else if (e.key === '0') viewer.viewport.goHome();
    });

    window.addEventListener('hashchange', applyHash);
    applyHash();
  }

  init();
})();
