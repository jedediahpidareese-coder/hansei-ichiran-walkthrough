/* Hansei Ichiran site: find a domain by name (task B1a, 2026-11-27).

   Two uses.

   1. The search box of the home page. Paste this into index.qmd (inside a ```{=html} block):

      <div class="domain-search">
        <label for="domain-search-input">Find a domain</label>
        <input type="search" id="domain-search-input" placeholder="Saga, 佐賀, 佐嘉" autocomplete="off">
        <ul id="domain-search-results" class="domain-search-results"></ul>
      </div>
      <script src="assets/domain-search.js"></script>
      <script>
        HIDomainSearch.searchBox({input: 'domain-search-input', results: 'domain-search-results',
                                  index: 'domains/search.json', base: 'domains/'});
      </script>

      The box fetches domains/search.json (written by _tools/build_domain_pages.py) and lists up to
      twelve domains whose names contain what the visitor typed; Enter opens the first.

   2. The filter box of domains/index.qmd, which narrows the table rows (data-search attribute) as the
      visitor types: HIDomainSearch.filterTable(inputId, tableId, countId).

   Matching: roman letters are compared without long marks, case, spaces, hyphens or apostrophes, and
   with ou, oo, uu and aa written as one vowel (Ōtaki, Ootaki and Otaki all match; Ohtaki does not);
   characters are compared after 44 old forms are folded to new ones (關 to 関, 澤 to 沢 and others), and
   without 藩. A domain matches when the folded query is part of any of its folded names.
*/
var HIDomainSearch = (function () {
  'use strict';
  var OLD = '雜兒廣豐澤眞龍邨佛國會學產龜德狹嚴臺黑櫻瀨條發濱關淺靜實與髙﨑內戶數稅錢鄕縣嶋權參礮擧莊';
  var NEW = '雑児広豊沢真竜村仏国会学産亀徳狭厳台黒桜瀬条発浜関浅静実与高崎内戸数税銭郷県島権参砲挙荘';
  var FOLD = {};
  Array.from(OLD).forEach(function (c, i) { FOLD[c] = Array.from(NEW)[i]; });

  function foldKanji(s) {
    return Array.from(String(s == null ? '' : s)).map(function (c) { return FOLD[c] || c; }).join('')
      .replace(/藩/g, '').replace(/[\s　]/g, '');
  }
  function foldRoman(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[\s\-'’.]/g, '').replace(/ou/g, 'o').replace(/oo/g, 'o').replace(/uu/g, 'u').replace(/aa/g, 'a');
  }
  function fold(s) { return foldRoman(foldKanji(s)); }

  function filterTable(inputId, tableId, countId) {
    var input = document.getElementById(inputId);
    var table = document.getElementById(tableId);
    var count = countId ? document.getElementById(countId) : null;
    if (!input || !table) return;
    var rows = Array.from(table.querySelectorAll('tbody tr'));
    var keys = rows.map(function (tr) {
      return (tr.getAttribute('data-search') || '').split(/\s+/).map(fold).join(' ');
    });
    function apply() {
      var q = fold(input.value);
      var shown = 0;
      rows.forEach(function (tr, i) {
        var ok = !q || keys[i].indexOf(q) >= 0;
        tr.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      if (count) count.textContent = q ? shown + ' of ' + rows.length + ' domains' : '';
    }
    input.addEventListener('input', apply);
    apply();
  }

  function searchBox(opts) {
    var input = document.getElementById(opts.input);
    var list = document.getElementById(opts.results);
    var base = opts.base || '';
    var max = opts.max || 12;
    if (!input || !list) return;
    var items = null;
    fetch(opts.index).then(function (r) { return r.json(); }).then(function (j) {
      items = (j.domains || []).map(function (d) {
        var names = [d.name, d.kanji, d.slug].concat(d.aliases || []).concat(d.folded || []);
        return { d: d, keys: names.map(fold) };
      });
      if (input.value) render();
    }).catch(function () { list.innerHTML = '<li>The list of domains could not be loaded.</li>'; });

    function render() {
      var q = fold(input.value);
      list.innerHTML = '';
      if (!q || !items) return;
      var hits = [];
      items.forEach(function (it) {
        var best = 9;
        it.keys.forEach(function (k) {
          var i = k.indexOf(q);
          if (i === 0) best = Math.min(best, k.length === q.length ? 0 : 1);
          else if (i > 0) best = Math.min(best, 2);
        });
        if (best < 9) hits.push({ it: it, rank: best });
      });
      hits.sort(function (a, b) { return a.rank - b.rank || a.it.d.name.localeCompare(b.it.d.name); });
      hits.slice(0, max).forEach(function (h) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.href = base + h.it.d.slug + '.html';
        a.textContent = h.it.d.name + ' (' + h.it.d.kanji + ')';
        li.appendChild(a);
        list.appendChild(li);
      });
      if (!hits.length) list.innerHTML = '<li>No domain has that name in the dataset.</li>';
    }
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var a = list.querySelector('a');
        if (a) { window.location.href = a.href; e.preventDefault(); }
      }
    });
  }

  return { fold: fold, foldKanji: foldKanji, foldRoman: foldRoman, filterTable: filterTable, searchBox: searchBox };
})();
