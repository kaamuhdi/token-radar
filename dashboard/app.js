// TokenScope's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, the filters, a per-protocol
// detail sheet and the model's own workings. No network: every byte it
// shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0') + 'x'; }

  // The model in one function: the page recomputes a row from the snapshot
  // figures and the multiples the program derived, and checks the number
  // board.json carries, so the page's code and the board's data are visibly
  // the same arithmetic.
  function impliedOf(row) {
    var v = Math.round(row.tvl_usd * row.multiple * row.growth_multiplier * row.maturity_multiplier);
    return Math.max(1, v);
  }

  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    var p = new URLSearchParams(h);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('min')) state.minTvl = Number(p.get('min')) || 0;
    // Only the tab and sort keys the page knows are honoured, so a
    // hand-edited hash cannot leave the board in an unknown state.
    if (p.get('tab') === 'live' || p.get('tab') === 'pre-token') state.tab = p.get('tab');
    var sorts = ['implied', 'name', 'tvl', 'growth', 'age'];
    if (sorts.indexOf(p.get('sort')) >= 0) state.sort = p.get('sort');
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.minTvl) p.set('min', String(state.minTvl));
    if (state.tab !== 'pre-token') p.set('tab', state.tab);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  /** Copy without the clipboard API: select a temporary field and copy it. */
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'absolute';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* the URL stays in the address bar */ }
    document.body.removeChild(ta);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (selected ? ' selected' : '') + '>' + esc(label) + '</option>';
  }

  function masthead() {
    return '<header class="masthead">' +
      '<div class="brand"><span class="ring" aria-hidden="true"></span><div><b>TOKENSCOPE</b><span>Pre-token protocol radar</span></div></div>' +
      '<div class="meta">' +
        '<span>Snapshot <b>' + esc(DATA.as_of) + '</b></span>' +
        '<span>Watchlist <b>' + DATA.watchlist_size + '</b></span>' +
        '<span>Board <b>' + DATA.board_size + ' rows</b></span>' +
        '<span>Model <b>' + esc(DATA.model_version) + '</b></span>' +
      '</div></header>';
  }

  function intro() {
    return '<section class="intro"><div>' +
      '<h1>' + DATA.watchlist_size + ' watchlist protocols, ranked by <em>implied value</em></h1>' +
      '<p>The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. ' +
      'The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, by TVL. ' +
      'Implied value is a model built from the snapshot alone — never a promise that a token is coming.</p></div>' +
      '<div class="facts">' +
        '<div class="fact"><span>Watchlist covered</span><b>' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b></div>' +
        '<div class="fact"><span>Pre-token rows scored</span><b>' + DATA.board_size + '</b></div>' +
        '<div class="fact"><span>Early rows below the floor</span><b>' + DATA.early_size + '</b></div>' +
        '<div class="fact"><span>Live-token protocols set aside</span><b>' + DATA.live_size + '</b></div>' +
      '</div></section>';
  }

  function topSignals() {
    var top = DATA.rows.slice(0, 3);
    var cards = top.map(function (r) {
      return '<button type="button" class="signal" data-slug="' + esc(r.slug) + '">' +
        '<span class="rk">RANK ' + r.rank + '</span><h3>' + esc(r.name) + '</h3>' +
        '<div class="vv">' + fmtUsd(r.implied_value_usd) + '</div>' +
        '<div class="ss">' + fmtUsd(r.tvl_usd) + ' TVL &middot; ' + fmtPct(r.change_7d) + ' 7d &middot; ' + esc(r.category || 'Other') + '</div></button>';
    }).join('');
    return '<section class="top3" aria-label="Top three by implied value">' + cards + '</section>';
  }

  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var catOpts = ['<option value="all">All categories</option>'].concat(cats.map(function (c) {
      return option(c, c, state.category === c);
    })).join('');
    var chainOpts = ['<option value="all">All chains</option>'].concat(chains.map(function (c) {
      return option(c, c, state.chain === c);
    })).join('');
    var tvlOpts = [[0, 'Any TVL'], [50000000, '$50M+'], [100000000, '$100M+'], [500000000, '$500M+'], [1000000000, '$1B+']].map(function (t) {
      return option(String(t[0]), t[1], state.minTvl === t[0]);
    }).join('');
    var n = state.tab === 'pre-token' ? filteredRows().length : DATA.live.length;
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Search name, category or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' + catOpts + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain">' + chainOpts + '</select></div>' +
      '<div class="field"><label for="minTvl">Min TVL</label><select id="minTvl" aria-label="Filter by minimum TVL">' + tvlOpts + '</select></div>' +
      '<div class="field"><label>Token status</label><div class="seg" role="group" aria-label="Token status">' +
        '<button type="button" id="tabPre" aria-pressed="' + (state.tab === 'pre-token') + '">Pre-token</button>' +
        '<button type="button" id="tabLive" aria-pressed="' + (state.tab === 'live') + '">Live token</button></div></div>' +
      '<button type="button" class="btn" id="clearBtn">Clear filters</button>' +
      '<button type="button" class="btn ghost" id="copyBtn">Copy link to this view</button>' +
      '<span class="shown">' + n + (state.tab === 'pre-token' ? ' rows shown' : ' live-token protocols') + '</span></div>';
  }

  function sortTh(key, label) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' &#9660;' : ' &#9650;') : '';
    return '<th scope="col"><button type="button" data-sort="' + key + '">' + label + arrow + '</button></th>';
  }

  function rowHtml(r, maxImplied) {
    var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
    var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down';
    var pct = Math.max(3, Math.round((r.implied_value_usd / maxImplied) * 100));
    return '<tr data-slug="' + esc(r.slug) + '" tabindex="0"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
      '<td class="num">' + r.rank + '</td>' +
      '<td><div class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.category || 'Other') + ' &middot; ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
      '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
      '<td class="num ' + growthClass + '">' + growth + '</td>' +
      '<td class="num">' + fmtAge(r.age_days) + '</td>' +
      '<td><div class="val"><div class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div><span class="num">' + fmtUsd(r.implied_value_usd) + '</span></div></td>' +
      '<td><span class="tag">no token</span></td></tr>';
  }

  function boardTable() {
    var list = sortRows(filteredRows());
    if (list.length === 0) {
      return '<div class="card"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category to see the board again.</p></div></div>';
    }
    var maxImplied = DATA.rows[0].implied_value_usd || 1;
    var rows = list.map(function (r) { return rowHtml(r, maxImplied); }).join('');
    return '<div class="card"><div class="scroll"><table>' +
      '<caption>Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.</caption>' +
      '<thead><tr>' + sortTh('implied', 'Rank') + sortTh('name', 'Protocol') + sortTh('tvl', 'TVL') + sortTh('growth', '7d') + sortTh('age', 'Age') + sortTh('implied', 'Implied value') + '<th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  function liveTable() {
    var rows = DATA.live.map(function (r) {
      return '<tr><td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.category || 'Other') + ' &middot; ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'up' : 'down') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
        '<td><span class="tag live">already trades</span></td></tr>';
    }).join('');
    return '<div class="card"><div class="scroll"><table>' +
      '<caption>Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col">TVL</th><th scope="col">7d</th><th scope="col">Market cap</th><th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></div>';
  }

  function methodPanel() {
    var m = DATA.model;
    var multRows = Object.keys(DATA.multiples).sort().map(function (c) {
      var e = DATA.multiples[c];
      return '<tr><td>' + esc(c) + '</td><td class="num">' + fmtMult(e.multiple) + '</td><td class="num">' + e.tokenized_n + '</td></tr>';
    }).join('');
    return '<section class="card method"><h2>How implied value is computed</h2>' +
      '<p>Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. ' +
      'A protocol records no token when its snapshot entry carries no market cap, no CoinGecko id and no symbol — the snapshot is a record, not proof, so a listed protocol may still have a token its record does not carry.</p>' +
      '<div class="formula">implied = round( tvl_usd x multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )</div>' +
      '<p>The multiple is the median market-cap-to-TVL ratio of the tokenized protocols in the same category (at least ' + m.min_category_n + ' of them; otherwise the global median ' + fmtMult(DATA.global_multiple) + '), clamped to ' + m.multiple_floor + 'x–' + m.multiple_cap + 'x. ' +
      'Age is the time since the protocol was first listed — how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. This is an estimate, not a price.</p>' +
      '<table class="mult"><caption>Category multiples used by the model</caption>' +
      '<thead><tr><th scope="col">Category</th><th scope="col">Multiple</th><th scope="col">Tokenized protocols</th></tr></thead>' +
      '<tbody>' + multRows + '</tbody></table></section>';
  }

  function detailSheet() {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) { row = DATA.rows[i]; break; }
    if (!row) return '';
    var recomputed = impliedOf(row);
    var match = recomputed === row.implied_value_usd;
    var steps = row.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(action) + '</b><span>' + esc(tail) + '</span></li>';
    }).join('');
    return '<div class="scrim" id="scrim"></div>' +
      '<aside class="sheet" id="sheet" aria-label="Protocol detail">' +
      '<div class="sheet-head"><div><span class="rk">RANK ' + row.rank + ' OF ' + DATA.board_size + '</span>' +
      '<h2>' + esc(row.name) + '</h2><p>' + esc(row.category || 'Other') + ' on ' + esc((row.chains || []).join(', ') || 'an unnamed chain') + '</p></div>' +
      '<button type="button" class="x" id="closeBtn" aria-label="Close details">Close</button></div>' +
      '<section><h3>Implied value</h3><div class="kv">' +
      '<div><span>TVL</span><b>' + fmtUsd(row.tvl_usd) + '</b></div>' +
      '<div><span>Seven-day growth</span><b>' + fmtPct(row.change_7d) + '</b></div>' +
      '<div><span>Age with no token</span><b>' + fmtAge(row.age_days) + '</b></div>' +
      '<div><span>Category multiple</span><b>' + fmtMult(row.multiple) + ' (' + esc(row.multiple_source) + ')</b></div>' +
      '<div><span>Growth multiplier</span><b>' + row.growth_multiplier.toFixed(4) + '</b></div>' +
      '<div><span>Maturity multiplier</span><b>' + row.maturity_multiplier.toFixed(4) + '</b></div>' +
      '<div><span>Implied value</span><b>' + fmtUsd(row.implied_value_usd) + '</b></div></div>' +
      '<p>Model ' + esc(DATA.model_version) + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) +
      (match ? ', the same number the board carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.</p></section>' +
      '<section><h3>Farm plan</h3><ol class="steps">' + steps + '</ol></section>' +
      '</aside>';
  }

  function render() {
    var html = '<div class="wrap">' + masthead() + intro() + topSignals() + controls() +
      (state.tab === 'pre-token' ? boardTable() : liveTable()) +
      (state.tab === 'pre-token' ? methodPanel() : '') + '</div>' + detailSheet();
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    bind();
    if (state.selected) {
      var sheet = document.getElementById('sheet');
      if (sheet) sheet.scrollTop = 0;
    }
  }

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; writeHash(); render(); });
    var cat = document.getElementById('category');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); render(); });
    var minTvl = document.getElementById('minTvl');
    if (minTvl) minTvl.addEventListener('change', function () { state.minTvl = Number(minTvl.value) || 0; writeHash(); render(); });
    var tabPre = document.getElementById('tabPre');
    if (tabPre) tabPre.addEventListener('click', function () { state.tab = 'pre-token'; writeHash(); render(); });
    var tabLive = document.getElementById('tabLive');
    if (tabLive) tabLive.addEventListener('click', function () { state.tab = 'live'; writeHash(); render(); });
    var clearBtn = document.getElementById('clearBtn');
    if (clearBtn) clearBtn.addEventListener('click', function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; writeHash(); render(); });
    var copyBtn = document.getElementById('copyBtn');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      writeHash();
      var url = window.location.href;
      var done = function () {
        copyBtn.textContent = 'Copied';
        window.setTimeout(function () { copyBtn.textContent = 'Copy link to this view'; }, 1500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { fallbackCopy(url); done(); });
      } else { fallbackCopy(url); done(); }
    });
    var sortBtns = app.querySelectorAll('[data-sort]');
    Array.prototype.forEach.call(sortBtns, function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = -1; }
        writeHash(); render();
      });
    });
    var rows = app.querySelectorAll('tbody tr[data-slug]');
    Array.prototype.forEach.call(rows, function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(tr.getAttribute('data-slug')); }
      });
    });
    var signals = app.querySelectorAll('.signal[data-slug]');
    Array.prototype.forEach.call(signals, function (s) {
      s.addEventListener('click', function () { openDetail(s.getAttribute('data-slug')); });
    });
    var scrim = document.getElementById('scrim');
    if (scrim) scrim.addEventListener('click', closeDetail);
    var closeBtn = document.getElementById('closeBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeDetail);
    var search = document.getElementById('q');
    if (search && state.q) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  }

  function openDetail(slug) {
    state.selected = slug;
    writeHash();
    render();
  }
  function closeDetail() {
    state.selected = null;
    writeHash();
    render();
  }

  readHash();
  render();
  // A hash that arrives while the page is already open (back/forward, a
  // pasted link) replaces the whole view: reset first, because readHash
  // only sets the keys the hash actually carries.
  window.addEventListener('hashchange', function () {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.minTvl = 0;
    state.tab = 'pre-token';
    state.sort = 'implied';
    state.dir = -1;
    state.selected = null;
    readHash();
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) closeDetail();
  });
})();
