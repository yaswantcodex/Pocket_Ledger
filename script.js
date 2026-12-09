(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CATS = [
    { id: 'food', name: 'Food & dining' },
    { id: 'groceries', name: 'Groceries' },
    { id: 'transport', name: 'Transport' },
    { id: 'housing', name: 'Housing & bills' },
    { id: 'shopping', name: 'Shopping' },
    { id: 'health', name: 'Health' },
    { id: 'fun', name: 'Entertainment' },
    { id: 'other', name: 'Other' }
  ];
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const catOf = (id) => CAT[id] || CAT.other;
  const LOCALES = { INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB', AED: 'en-AE', SGD: 'en-SG' };
  const LS_KEY = 'pocket-ledger-v1';

  const state = {
    mode: 'pending', // pending | local | db
    local: { expenses: [], settings: { currency: 'INR', budget: 0 } },
    lsOk: true,
    dbList: [], dbCfg: { currency: 'INR', budget: 0 }, dbConfirmed: false, dbError: false, slow: false,
    profile: null, col: null, downloads: null,
    month: '', cat: 'all', q: '', editingId: null, confirmId: null, dateTouched: false
  };
  let confirmTimer = null, toastTimer = null;

  /* ---------- dates ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayStr = () => ymd(new Date());
  const addMonths = (key, delta) => { const p = key.split('-').map(Number); const d = new Date(p[0], p[1] - 1 + delta, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const monthLabel = (key) => { const p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
  const daysIn = (key) => { const p = key.split('-').map(Number); return new Date(p[0], p[1], 0).getDate(); };
  const dayLabel = (ds) => { const p = ds.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); };

  /* ---------- data access ---------- */
  const cfg = () => (state.mode === 'db' ? state.dbCfg : state.local.settings);
  const isSample = () => (state.mode === 'db' ? state.dbConfirmed && state.dbList.length === 0 : state.local.expenses.length === 0);
  const realList = () => (state.mode === 'db' ? state.dbList : state.local.expenses);
  function sampleList() {
    const t = new Date();
    const at = (off) => ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() - off));
    const S = [
      [0, 'Chai and samosa', 60, 'food'], [0, 'Auto to office', 95, 'transport'], [1, 'Weekly vegetables', 640, 'groceries'],
      [2, 'Dinner out', 1180, 'food'], [3, 'Pharmacy', 350, 'health'], [3, 'Metro card top-up', 500, 'transport'],
      [5, 'Movie tickets', 760, 'fun'], [6, 'Mobile recharge', 299, 'housing'], [8, 'Earphones', 1999, 'shopping'],
      [9, 'Electricity bill', 1850, 'housing'], [11, 'Groceries', 2210, 'groceries'], [13, 'Lunch with team', 420, 'food'],
      [15, 'Coffee beans', 560, 'groceries'], [17, 'Cab to airport', 840, 'transport']
    ];
    return S.map((s, i) => ({ id: 's' + i, date: at(s[0]), note: s[1], amount: s[2], category: s[3], createdAt: '', sample: true }));
  }
  const list = () => (isSample() ? sampleList() : realList());
  const monthItems = () => list().filter((e) => e.date.slice(0, 7) === state.month);
  const cents = (e) => Math.round(e.amount * 100);
  const sumC = (items) => items.reduce((a, e) => a + cents(e), 0);
  const validExpense = (e) => e && typeof e.amount === 'number' && isFinite(e.amount) && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date);

  function lsRead() {
    try { const raw = localStorage.getItem(LS_KEY); if (raw) return JSON.parse(raw); } catch (e) { /* ignore */ }
    return null;
  }
  function lsWrite() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.local)); state.lsOk = true; } catch (e) { state.lsOk = false; }
    return state.lsOk;
  }

  /* ---------- formatting ---------- */
  const fmtCache = {};
  function fmt(n) {
    const cur = cfg().currency;
    const whole = Math.abs(n - Math.round(n)) < 0.005;
    const k = cur + (whole ? 'w' : 'd');
    if (!fmtCache[k]) {
      fmtCache[k] = new Intl.NumberFormat(LOCALES[cur] || 'en-US', { style: 'currency', currency: cur, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    }
    return fmtCache[k].format(n);
  }
  function compact(n) {
    return new Intl.NumberFormat(LOCALES[cfg().currency] || 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }
  function symbol() {
    const cur = cfg().currency;
    const part = new Intl.NumberFormat(LOCALES[cur] || 'en-US', { style: 'currency', currency: cur }).formatToParts(0).find((p) => p.type === 'currency');
    return part ? part.value : cur;
  }
  function parseAmount(v) {
    const s = String(v).replace(/[,\s]/g, '').replace(/^[^\d.]+/, '');
    const n = Number(s);
    if (!isFinite(n) || n < 0 || n >= 1e9) return NaN;
    return Math.round(n * 100) / 100;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return m * p;
  }

  /* ---------- ui helpers ---------- */
  function toast(msg) {
    $('toastText').textContent = msg;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3600);
  }
  function applySizes(root) {
    root.querySelectorAll('[data-w]').forEach((el) => { el.style.width = el.dataset.w; });
    root.querySelectorAll('[data-h]').forEach((el) => { el.style.height = el.dataset.h; });
  }

  /* ---------- render ---------- */
  function renderHeader() {
    $('monthLabel').textContent = monthLabel(state.month);
    $('thisMonth').hidden = state.month === todayStr().slice(0, 7);
  }

  function renderBanner() {
    const b = $('banner');
    if (state.mode === 'db' && state.dbConfirmed && state.local.expenses.length > 0) {
      const n = state.local.expenses.length;
      b.innerHTML = '<span>' + n + (n === 1 ? ' expense is' : ' expenses are') + ' saved only in this browser.</span><button class="btn small primary" type="button" data-act="migrate">Move to my account</button>';
      b.hidden = false;
    } else if (state.mode === 'db' && !state.dbConfirmed && (state.dbError || state.slow)) {
      b.innerHTML = '<span>Still trying to reach your saved expenses.</span>';
      b.hidden = false;
    } else {
      b.hidden = true;
      b.innerHTML = '';
    }
  }

  function renderSummary() {
    const items = monthItems();
    const total = sumC(items) / 100;
    $('sumLabel').textContent = 'Spent in ' + monthLabel(state.month);
    $('sumTotal').textContent = fmt(total);

    const prevKey = addMonths(state.month, -1);
    const prevC = sumC(list().filter((e) => e.date.slice(0, 7) === prevKey));
    const diff = sumC(items) - prevC;
    let d;
    if (prevC === 0) d = 'Nothing recorded in ' + monthLabel(prevKey) + ' to compare with.';
    else if (diff === 0) d = 'The same as ' + monthLabel(prevKey) + '.';
    else d = fmt(Math.abs(diff) / 100) + (diff > 0 ? ' more' : ' less') + ' than ' + monthLabel(prevKey) + '.';
    $('sumDelta').textContent = d;

    // budget
    const budget = cfg().budget;
    const meter = $('meter');
    const text = $('budgetText');
    if (budget > 0) {
      const pct = Math.min(100, (total / budget) * 100);
      const over = total > budget;
      meter.hidden = false;
      meter.classList.toggle('over', over);
      meter.setAttribute('aria-valuenow', String(Math.round(pct)));
      $('meterFill').style.width = pct + '%';
      text.classList.toggle('over', over);
      text.textContent = over
        ? 'Over budget by ' + fmt(total - budget) + ' (' + Math.round((total / budget) * 100) + '% used)'
        : fmt(budget - total) + ' left of ' + fmt(budget) + ' (' + Math.round(pct) + '% used)';
    } else {
      meter.hidden = true;
      text.classList.remove('over');
      text.textContent = 'Set a budget to see how much of the month you have used.';
    }

    // stats
    const now = todayStr();
    const curKey = now.slice(0, 7);
    const denom = state.month === curKey ? Number(now.slice(8)) : state.month < curKey ? daysIn(state.month) : 0;
    $('statAvg').textContent = denom > 0 && items.length ? fmt(total / denom) : '—';
    $('statCount').textContent = String(items.length);
    const by = {};
    items.forEach((e) => { by[e.category] = (by[e.category] || 0) + cents(e); });
    const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
    const topEl = $('statTop');
    if (top) topEl.innerHTML = esc(catOf(top).name) + '<small>' + esc(fmt(by[top] / 100)) + '</small>';
    else topEl.textContent = '—';
  }

  function renderCats() {
    const items = monthItems();
    const by = {};
    items.forEach((e) => { const id = catOf(e.category).id; by[id] = (by[id] || 0) + cents(e); });
    const ids = Object.keys(by).sort((a, b) => by[b] - by[a]);
    const total = ids.reduce((a, id) => a + by[id], 0);
    const box = $('cats');
    if (!ids.length) {
      box.innerHTML = '<p class="empty">No spending recorded in ' + esc(monthLabel(state.month)) + '.</p>';
      return;
    }
    box.innerHTML = ids.map((id) => {
      const share = total ? (by[id] / total) * 100 : 0;
      const active = state.cat === id;
      return '<button class="catrow cat-' + id + (active ? ' active' : '') + '" type="button" data-cat="' + id + '" aria-pressed="' + active + '">' +
        '<span class="cname"><i class="sw" aria-hidden="true"></i>' + esc(CAT[id].name) + '</span>' +
        '<span class="camt">' + esc(fmt(by[id] / 100)) + '</span>' +
        '<span class="cpct">' + Math.round(share) + '%</span>' +
        '<span class="cbar"><span data-w="' + share.toFixed(1) + '%"></span></span></button>';
    }).join('');
    applySizes(box);
  }

  function renderDaily() {
    const n = daysIn(state.month);
    const vals = new Array(n).fill(0);
    monthItems().forEach((e) => { const d = Number(e.date.slice(8, 10)); if (d >= 1 && d <= n) vals[d - 1] += cents(e); });
    const maxC = Math.max(0, ...vals);
    const nm = niceMax(maxC / 100);
    const now = todayStr();
    const todayD = state.month === now.slice(0, 7) ? Number(now.slice(8)) : -1;
    const labelDays = new Set([1, 5, 10, 15, 20, 25, n]);
    const p = state.month.split('-').map(Number);
    let bars = '', xs = '';
    vals.forEach((v, i) => {
      const day = i + 1;
      const title = new Date(p[0], p[1] - 1, day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ': ' + fmt(v / 100);
      bars += v > 0
        ? '<span class="bar" data-h="' + Math.max(1.5, (v / (nm * 100)) * 100).toFixed(2) + '%" title="' + esc(title) + '"></span>'
        : '<span class="bar zero" title="' + esc(title) + '"></span>';
      xs += '<span' + (day === todayD ? ' class="now"' : '') + '><i>' + (labelDays.has(day) ? day : '') + '</i></span>';
    });
    const box = $('daily');
    box.innerHTML =
      '<div class="yaxis" aria-hidden="true"><span>' + esc(compact(nm)) + '</span><span>' + esc(compact(nm / 2)) + '</span><span>0</span></div>' +
      '<div class="plot"><div class="gl g0"></div><div class="gl g1"></div><div class="gl g2"></div><div class="bars">' + bars + '</div></div>' +
      '<div class="xaxis" aria-hidden="true">' + xs + '</div>';
    applySizes(box);
    const hi = vals.indexOf(maxC);
    $('dailyCaption').textContent = maxC > 0
      ? 'Highest day: ' + dayLabel(state.month + '-' + pad(hi + 1)) + ' at ' + fmt(maxC / 100) + '. Amounts in ' + cfg().currency + '.'
      : 'No spending recorded in this month yet.';
  }

  function renderLedger() {
    const box = $('list');
    const sample = isSample();
    $('sampleNote').hidden = !sample;
    if (state.mode === 'db' && !state.dbConfirmed && state.dbList.length === 0) {
      box.innerHTML = '<p class="empty">' + ((state.dbError || state.slow) ? 'Still trying to reach your saved expenses…' : 'Loading your expenses…') + '</p>';
      $('ledgerMeta').textContent = '';
      return;
    }
    const all = monthItems();
    let items = all.slice();
    if (state.cat !== 'all') items = items.filter((e) => catOf(e.category).id === state.cat);
    const q = state.q.trim().toLowerCase();
    if (q) items = items.filter((e) => (e.note || '').toLowerCase().includes(q) || catOf(e.category).name.toLowerCase().includes(q));
    items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || '') < (a.createdAt || '') ? -1 : (b.createdAt || '') > (a.createdAt || '') ? 1 : 0));

    const filtered = state.cat !== 'all' || q;
    $('ledgerMeta').textContent = all.length
      ? (filtered ? 'Showing ' + items.length + ' of ' + all.length + ' in ' : all.length + (all.length === 1 ? ' entry in ' : ' entries in ')) + monthLabel(state.month)
      : '';

    if (!items.length) {
      box.innerHTML = '<p class="empty">' + (all.length
        ? 'Nothing matches these filters.'
        : 'No expenses in ' + esc(monthLabel(state.month)) + ' yet. Add one with the form to start this month.') + '</p>';
      return;
    }
    const groups = [];
    items.forEach((e) => {
      const g = groups[groups.length - 1];
      if (g && g.date === e.date) g.items.push(e); else groups.push({ date: e.date, items: [e] });
    });
    box.innerHTML = groups.map((g) => {
      const dayTotal = sumC(g.items) / 100;
      const rows = g.items.map((e) => {
        const c = catOf(e.category);
        const label = e.note || c.name;
        const right = sample
          ? '<span class="tag">Sample</span>'
          : '<div class="acts">' +
            '<button class="link" type="button" data-act="edit" aria-label="Edit ' + esc(label) + '">Edit</button>' +
            '<button class="link danger' + (state.confirmId === e.id ? ' confirm' : '') + '" type="button" data-act="del" aria-label="Delete ' + esc(label) + '">' + (state.confirmId === e.id ? 'Confirm delete' : 'Delete') + '</button></div>';
        return '<li class="row" data-id="' + esc(e.id) + '"><i class="sw cat-' + c.id + '" aria-hidden="true"></i>' +
          '<div class="what"><span class="note">' + esc(label) + '</span>' + (e.note ? '<span class="catname">' + esc(c.name) + '</span>' : '') + '</div>' +
          '<span class="amt">' + esc(fmt(e.amount)) + '</span>' + right + '</li>';
      }).join('');
      return '<section class="day"><h3 class="dayhead"><span>' + esc(dayLabel(g.date)) + '</span><span class="dt">' + esc(fmt(dayTotal)) + '</span></h3><ul class="rows">' + rows + '</ul></section>';
    }).join('');
  }

  function renderPrefs() {
    const cur = cfg().currency;
    $('currency').value = cur;
    $('budgetCur').textContent = symbol();
    $('formCur').textContent = symbol();
    const bi = $('budgetInput');
    if (document.activeElement !== bi) bi.value = cfg().budget > 0 ? String(cfg().budget) : '';
    $('exportBtn').hidden = !(state.downloads && realList().length > 0);
    $('fFilter').value = state.cat;
    let note;
    if (state.mode === 'db') note = 'Saved to your account. Only you can see these entries.';
    else if (state.mode === 'pending') note = 'Checking where to save your expenses…';
    else if (!state.lsOk) note = 'Browser storage is unavailable here, so entries last only until you close this page.';
    else note = 'Saved in this browser on this device. They do not sync to other devices.';
    $('storeNote').textContent = note;
  }

  function renderAll() {
    try {
      renderBanner(); renderHeader(); renderSummary(); renderCats(); renderDaily(); renderLedger(); renderPrefs();
    } catch (err) {
      if (window.console) console.error(err);
    }
  }

  /* ---------- writes ---------- */
  const newId = () => 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function saveExpense(data, id) {
    if (state.mode === 'db') {
      const ref = id ? state.col.doc(id) : state.col.doc();
      await ref.set(data);
    } else if (id) {
      const i = state.local.expenses.findIndex((e) => e.id === id);
      if (i >= 0) state.local.expenses[i] = Object.assign({ id }, data);
      if (!lsWrite()) toast('Could not save in this browser. Entries will be lost when you close the page.');
    } else {
      state.local.expenses.push(Object.assign({ id: newId() }, data));
      if (!lsWrite()) toast('Could not save in this browser. Entries will be lost when you close the page.');
    }
  }
  async function removeExpense(id) {
    if (state.mode === 'db') await state.col.doc(id).delete();
    else { state.local.expenses = state.local.expenses.filter((e) => e.id !== id); lsWrite(); }
  }
  async function saveSettings(next) {
    if (state.mode === 'db') {
      state.dbCfg = next;
      renderAll();
      await state.profile.set({ currency: next.currency, budget: next.budget });
    } else {
      state.local.settings = next;
      lsWrite();
      renderAll();
    }
  }
  const failMsg = (err) => 'Could not save: ' + ((err && (err.message || err.code)) || 'unknown error');

  /* ---------- form ---------- */
  function setFormMode(editing) {
    $('formTitle').textContent = editing ? 'Edit expense' : 'Add expense';
    $('saveBtn').textContent = editing ? 'Update expense' : 'Add expense';
    $('cancelEdit').hidden = !editing;
  }
  function resetForm() {
    $('fAmount').value = '';
    $('fNote').value = '';
    $('formMsg').textContent = '';
    state.editingId = null;
    setFormMode(false);
  }
  function startEdit(id) {
    const e = realList().find((x) => x.id === id);
    if (!e) return;
    state.editingId = id;
    $('fAmount').value = String(e.amount);
    $('fCat').value = catOf(e.category).id;
    $('fDate').value = e.date;
    state.dateTouched = true;
    $('fNote').value = e.note || '';
    $('formMsg').textContent = '';
    setFormMode(true);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('entryForm').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    $('fAmount').focus();
  }

  $('entryForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = $('formMsg');
    const amount = parseAmount($('fAmount').value);
    if (!(amount > 0)) { msg.textContent = 'Enter an amount above zero, like 250 or 249.50.'; $('fAmount').focus(); return; }
    let date = $('fDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayStr();
    else if (!state.dateTouched && !state.editingId) date = todayStr();
    const category = CAT[$('fCat').value] ? $('fCat').value : 'other';
    const note = $('fNote').value.trim().slice(0, 80);
    const editing = state.editingId;
    const existing = editing ? realList().find((x) => x.id === editing) : null;
    const data = { amount, category, date, note, createdAt: existing && existing.createdAt ? existing.createdAt : new Date().toISOString() };
    msg.textContent = '';
    $('saveBtn').disabled = true;
    try {
      await saveExpense(data, editing);
      state.month = date.slice(0, 7);
      state.confirmId = null;
      toast((editing ? 'Updated ' : 'Added ') + fmt(amount) + ' in ' + catOf(category).name);
      resetForm();
      renderAll();
      $('fAmount').focus();
    } catch (err) {
      msg.textContent = failMsg(err);
    } finally {
      $('saveBtn').disabled = false;
    }
  });
  $('fAmount').addEventListener('input', () => { $('formMsg').textContent = ''; });
  $('fDate').addEventListener('input', () => { state.dateTouched = true; });
  $('cancelEdit').addEventListener('click', () => { resetForm(); });

  /* ---------- events ---------- */
  $('prevMonth').addEventListener('click', () => { state.month = addMonths(state.month, -1); renderAll(); });
  $('nextMonth').addEventListener('click', () => { state.month = addMonths(state.month, 1); renderAll(); });
  $('thisMonth').addEventListener('click', () => { state.month = todayStr().slice(0, 7); renderAll(); });
  $('fq').addEventListener('input', (e) => { state.q = e.target.value; renderLedger(); });
  $('fFilter').addEventListener('change', (e) => { state.cat = e.target.value; renderCats(); renderLedger(); });
  $('cats').addEventListener('click', (e) => {
    const row = e.target.closest('[data-cat]');
    if (!row) return;
    state.cat = state.cat === row.dataset.cat ? 'all' : row.dataset.cat;
    $('fFilter').value = state.cat;
    renderCats(); renderLedger();
  });
  $('list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    const li = e.target.closest('[data-id]');
    if (!btn || !li) return;
    const id = li.dataset.id;
    if (btn.dataset.act === 'edit') { startEdit(id); return; }
    if (btn.dataset.act === 'del') {
      if (state.confirmId !== id) {
        state.confirmId = id;
        renderLedger();
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => { state.confirmId = null; renderLedger(); }, 4000);
        const again = $('list').querySelector('[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"] [data-act="del"]');
        if (again) again.focus();
        return;
      }
      clearTimeout(confirmTimer);
      state.confirmId = null;
      try {
        await removeExpense(id);
        if (state.editingId === id) resetForm();
        toast('Expense deleted');
      } catch (err) { toast(failMsg(err)); }
      renderAll();
    }
  });
  $('budgetInput').addEventListener('change', async (e) => {
    const raw = e.target.value.trim();
    const n = raw === '' ? 0 : parseAmount(raw);
    if (isNaN(n)) { toast('Enter the budget as a number, like 30000.'); renderPrefs(); return; }
    try { await saveSettings({ currency: cfg().currency, budget: n }); } catch (err) { toast(failMsg(err)); }
  });
  $('currency').addEventListener('change', async (e) => {
    try { await saveSettings({ currency: e.target.value, budget: cfg().budget }); } catch (err) { toast(failMsg(err)); }
  });
  $('banner').addEventListener('click', (e) => {
    if (e.target.closest('[data-act="migrate"]')) migrate();
  });

  async function migrate() {
    const src = state.local.expenses.slice();
    try {
      for (const e of src) {
        const body = { amount: e.amount, category: e.category, date: e.date, note: e.note || '', createdAt: e.createdAt || new Date().toISOString() };
        await state.col.doc().set(body);
        state.local.expenses = state.local.expenses.filter((x) => x.id !== e.id);
        lsWrite();
      }
      if (!state.dbCfg.budget && state.local.settings.budget > 0) {
        state.dbCfg = { currency: state.local.settings.currency, budget: state.local.settings.budget };
        await state.profile.set(state.dbCfg);
      }
      toast('Moved ' + src.length + (src.length === 1 ? ' expense' : ' expenses') + ' to your account');
    } catch (err) {
      toast(failMsg(err));
    }
    renderAll();
  }

  /* ---------- export ---------- */
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  $('exportBtn').addEventListener('click', async () => {
    if (!state.downloads) return;
    const rows = realList().slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const lines = [['Date', 'Category', 'Note', 'Amount', 'Currency']].concat(
      rows.map((e) => [e.date, catOf(e.category).name, e.note || '', e.amount.toFixed(2), cfg().currency])
    ).map((r) => r.map(csvCell).join(','));
    try {
      await state.downloads.save({ filename: 'pocket-ledger-' + todayStr() + '.csv', data: '﻿' + lines.join('\r\n') });
      toast('Export saved');
    } catch (err) {
      if (err && err.code === 'declined') return;
      toast('Could not save the file: ' + ((err && (err.message || err.code)) || 'unknown error'));
    }
  });

  /* ---------- startup ---------- */
  async function connect() {
    const c = window.claude;
    if (!c || typeof c.use !== 'function') { state.mode = 'local'; renderAll(); return; }
    c.use('downloads').then((d) => { state.downloads = d || null; renderPrefs(); }).catch(() => {});
    let db = null, uid = null;
    try {
      db = await c.use('db');
      const user = await c.use('user');
      uid = user ? await user.id() : null;
      if (db && uid) {
        state.profile = db.doc('data/users/' + uid + '/profile');
        state.col = state.profile.collection('expenses');
      }
    } catch (err) { db = null; uid = null; }
    if (!db || !uid || !state.col) { state.mode = 'local'; renderAll(); return; }
    state.mode = 'db';
    renderAll();
    const slowTimer = setTimeout(() => { if (!state.dbConfirmed) { state.slow = true; renderAll(); } }, 10000);
    state.col.onSnapshot((snap) => {
      state.dbList = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter(validExpense);
      if (!snap.metadata.fromCache) { state.dbConfirmed = true; clearTimeout(slowTimer); }
      state.dbError = false;
      renderAll();
    }, () => { state.dbError = true; clearTimeout(slowTimer); renderAll(); });
    state.profile.onSnapshot((snap) => {
      if (snap.exists) {
        const d = snap.data() || {};
        state.dbCfg = { currency: LOCALES[d.currency] ? d.currency : 'INR', budget: Number(d.budget) > 0 ? Number(d.budget) : 0 };
      }
      renderAll();
    }, () => {});
  }

  function init() {
    const saved = lsRead();
    if (saved && typeof saved === 'object') {
      state.local.expenses = Array.isArray(saved.expenses) ? saved.expenses.filter(validExpense) : [];
      const s = saved.settings || {};
      state.local.settings = { currency: LOCALES[s.currency] ? s.currency : 'INR', budget: Number(s.budget) > 0 ? Number(s.budget) : 0 };
    }
    state.month = todayStr().slice(0, 7);
    const catOptions = CATS.map((c) => '<option value="' + c.id + '">' + esc(c.name) + '</option>').join('');
    $('fCat').innerHTML = catOptions;
    $('fFilter').innerHTML = '<option value="all">All categories</option>' + catOptions;
    $('currency').innerHTML = Object.keys(LOCALES).map((k) => '<option value="' + k + '">' + k + '</option>').join('');
    $('fDate').value = todayStr();
    renderAll();
    connect();
  }
  init();
})();
