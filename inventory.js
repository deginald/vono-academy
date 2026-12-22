// Vono Academy: product inventory and reordering (clinic phase 3).
// Instructors (Inventory access) take products out and receive deliveries; who did it is recorded.
// Directors (Inventory setup) add and edit products, count the shelf and mark orders.
// Nothing is erased: every change goes in the product's history; products are retired, not deleted.
(function () {
  'use strict';
  var KIND = { added: 'Added', out: 'Took out', 'in': 'Received', count: 'Count', ordered: 'Ordered', edited: 'Edited', retired: 'Retired', restored: 'Back on the list', asked: 'Asked to reorder', ask_cleared: 'Reorder request cleared' };

  function view(env) {
    var sb = env.sb, esc = env.esc, main = env.main, manage = env.can('inventory_setup');
    var data = null, tab = 'all', q = '', showRetired = false, mode = env.start === 'reorder' && manage ? 'reorder' : 'list', usage = null, extra = [];
    var money = function (v) { return '$' + (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var err = function (e) { return env.errText(e); };
    function low(p) { return p.on_hand <= p.reorder_at; }
    function label(p) { return p.name + (p.size ? ' · ' + p.size : ''); }
    function active() { return data.products.filter(function (p) { return p.active; }); }
    function toOrder(p) { return Math.max(p.order_qty || 1, p.reorder_at - p.on_hand + 1) ; }
    function asked(p) { return !!p.asked_at && !(p.on_order > 0); }
    function needs(p) { return p.active && (low(p) || asked(p)); }
    function when(t) {
      var d = new Date(t), n = new Date();
      return d.toDateString() === n.toDateString() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    function day(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
    function askedLine(p) { return 'Reorder asked by ' + (p.asked_mine ? 'you' : esc(p.asked_by || 'someone')) + ', ' + esc(when(p.asked_at)); }
    function stateChip(p) {
      if (p.on_order > 0) return '<span class="chip headsup">Reordered' + (p.ordered_at ? ' ' + esc(day(p.ordered_at)) : '') + '</span>';
      return p.on_hand <= 0 ? '<span class="chip alert">Out</span>' : low(p) ? '<span class="chip serious">Low</span>' : '<span class="chip ok">OK</span>';
    }

    async function load() {
      var r = await sb.rpc('va_inventory');
      if (r.error) { main.innerHTML = env.head('Inventory', '') + '<div class="error-box">' + esc(err(r.error)) + '</div>'; return false; }
      data = r.data; return true;
    }
    async function refresh() { if (await load()) draw(); }

    // Instructors: what's on the shelf, take out, receive, ask to reorder
    function drawSimple() {
      var right = '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end"><button class="btn secondary" type="button" id="ivrecv">Receive delivery</button><button class="btn" type="button" id="ivtake">Take out</button></div>';
      var list = active().filter(function (p) { return !q || (p.name + ' ' + (p.size || '') + ' ' + (p.category || '')).toLowerCase().indexOf(q.toLowerCase()) !== -1; });
      main.innerHTML = env.head('Inventory', 'Take products out as you use them, add deliveries, and ask to reorder when something is running low.', right) +
        '<div style="display:flex;justify-content:flex-end;margin:14px 0 10px"><input type="search" class="ivin" id="ivq" placeholder="Search products" value="' + esc(q) + '" style="width:260px" aria-label="Search products"></div>' +
        '<section class="card" style="padding:6px 16px">' + (list.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Product</th><th class="num">On shelf</th><th>Status</th><th></th></tr></thead><tbody>' +
          list.map(function (p) {
            var act = p.on_order > 0 ? '' : asked(p) ? '<span class="ivasked">' + askedLine(p) + '</span>' : '<button class="btn secondary small" type="button" data-ivask="' + p.id + '">Ask to reorder</button>';
            return '<tr><td><b>' + esc(p.name) + '</b>' + (p.size ? '<div class="muted" style="font-size:13px">' + esc(p.size) + '</div>' : '') + '</td><td class="num"><b style="font-size:17px' + (p.on_hand <= 0 ? ';color:#B91C1C' : '') + '">' + p.on_hand + '</b></td><td>' + stateChip(p) + '</td>' +
              '<td style="text-align:right;white-space:nowrap"><div style="display:inline-flex;gap:6px;align-items:center;justify-content:flex-end;flex-wrap:wrap">' + act + '<button class="btn secondary small" type="button" data-ivt="' + p.id + '">Take out</button></div></td></tr>';
          }).join('') + '</tbody></table></div>'
          : '<div class="muted" style="padding:14px 0">' + (data.products.length ? 'No products match.' : 'No products yet. A director adds them.') + '</div>') + '</section>' +
        '<div class="muted" style="font-size:13px;margin-top:8px">“Reorder asked” shows to everyone, so no one asks twice. Your director sees it and puts it on the reorder list.</div>';
      bind();
    }

    function draw() {
      if (!manage) { drawSimple(); return; }
      var act = active(), lows = act.filter(function (p) { return low(p) || asked(p); }), nAsk = act.filter(asked).length, onord = act.filter(function (p) { return p.on_order > 0; });
      var cats = []; act.forEach(function (p) { if (p.category && cats.indexOf(p.category) === -1) cats.push(p.category); }); cats.sort();
      var right = '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:center"><button class="btn secondary" type="button" id="ivtake">Take out</button><button class="btn secondary" type="button" id="ivrecv">Receive delivery</button>' +
        (manage ? '<div class="rdm"><button type="button" class="rdots" aria-haspopup="true" aria-expanded="false" aria-label="More inventory actions">⋯</button><div class="smenu" role="menu" hidden><button type="button" role="menuitem" id="ivcount">Count shelf<span>Set what’s really on the shelf</span></button><button type="button" role="menuitem" id="ivuse2">Usage by month</button></div></div><button class="btn" type="button" id="ivadd">+ Add product</button>' : '') + '</div>';
      var tile = function (k, v, sub, color) { return '<div class="rtl"><span>' + k + '</span><b' + (color ? ' style="color:' + color + '"' : '') + '>' + v + '</b><small>' + sub + '</small></div>'; };
      var html = env.head('Inventory', 'Take products out as they’re used, add deliveries, and reorder when they run low', right) +
        '<div class="rtiles">' + tile('Products', act.length, cats.length ? 'in ' + cats.length + ' categor' + (cats.length === 1 ? 'y' : 'ies') : 'on the list') +
        tile('To reorder', lows.length, (nAsk ? nAsk + ' asked by instructors · ' : '') + '<a href="#" id="ivreo" style="color:var(--teal);font-weight:600;text-decoration:none">Reorder list</a>', lows.length ? '#B42318' : '') +
        tile('On order', onord.length, onord.length ? 'waiting for delivery' : 'nothing on order') +
        tile('Used this month', data.used_month, (data.cost_known ? 'items · about ' + money(data.used_month_cost) : 'items') + ' · <a href="#" id="ivuse" style="color:var(--teal);font-weight:600;text-decoration:none">By month</a>') + '</div>';
      if (mode === 'reorder') html += reorderHtml(lows.concat(act.filter(function (p) { return extra.indexOf(p.id) !== -1 && lows.indexOf(p) === -1; })));
      else if (mode === 'usage') html += '<section class="card" id="ivusage"><div class="muted">Loading…</div></section>';
      else {
        html += '<div class="rtool"><div class="fchp" role="group" aria-label="Show">' + [['all', 'All · ' + act.length], ['low', 'To reorder · ' + lows.length]].concat(cats.map(function (c) { return [c, c]; })).map(function (t) {
            return '<button type="button"' + (tab === t[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + ' data-ivtab="' + esc(t[0]) + '">' + esc(t[1]) + '</button>'; }).join('') + '</div><span class="sp"></span>' +
          '<input type="search" class="ivin" id="ivq" placeholder="Search products" value="' + esc(q) + '" style="width:260px" aria-label="Search products"></div>';
        var list = data.products.filter(function (p) {
          if (!showRetired && !p.active) return false;
          if (tab === 'low' && !needs(p)) return false;
          if (tab !== 'all' && tab !== 'low' && p.category !== tab) return false;
          if (q && (p.name + ' ' + (p.supplier || '') + ' ' + (p.category || '')).toLowerCase().indexOf(q.toLowerCase()) === -1) return false;
          return true;
        });
        var PAL = [['#EBF0FA', '#3157A8'], ['#E7F3F1', '#0F766E'], ['#FBF3E4', '#B7791F'], ['#F3EEFB', '#6B3FA0'], ['#FCEDEB', '#B42318'], ['#EEF0F4', '#3B4660']];
        var icon = function (p) { var k = p.category || p.name, ci = cats.indexOf(p.category), pc = PAL[(ci < 0 ? 5 : ci) % PAL.length]; return '<span class="ivic" aria-hidden="true" style="background:' + pc[0] + ';color:' + pc[1] + '">' + esc(String(k).replace(/[^A-Za-z ]/g, '').trim().slice(0, 2).toUpperCase() || '·') + '</span>'; };
        var bar = function (p) {
          var top = Math.max(p.on_hand, p.reorder_at * 2, 1), w = Math.min(100, p.on_hand * 100 / top), mk = Math.min(100, p.reorder_at * 100 / top);
          var cl = p.on_hand <= 0 ? 'out' : low(p) ? 'lo' : '';
          return '<div class="ivstk" role="img" aria-label="' + p.on_hand + ' on hand, reorder at ' + p.reorder_at + '"><i class="' + cl + '" style="width:' + Math.max(p.on_hand > 0 ? 3 : 2, w).toFixed(0) + '%"></i>' + (p.reorder_at > 0 ? '<em style="left:' + mk.toFixed(0) + '%"></em>' : '') + '</div>';
        };
        html += '<section class="card" style="padding:4px 20px">' + (list.length ? '<div class="table-wrap"><table class="rt"><thead><tr><th scope="col">Product</th><th scope="col" class="hm" style="width:22%">On hand · reorder point</th><th scope="col" class="num">On hand</th><th scope="col" class="hm">Supplier</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Take out</span></th></tr></thead><tbody>' +
          list.map(function (p) {
            var chip = !p.active ? '<span class="rchip g">Retired</span>' : p.on_hand <= 0 ? '<span class="rchip r">Out</span>' : low(p) ? '<span class="rchip a">Low</span>' : '<span class="rchip t">OK</span>';
            if (p.active && p.on_order > 0) chip += ' <span class="rchip g">On order · ' + p.on_order + '</span>';
            if (p.active && asked(p)) chip += ' <span class="rchip b" title="' + esc(askedLine(p).replace(/<[^>]+>/g, '')) + '">Asked by ' + (p.asked_mine ? 'you' : esc((p.asked_by || 'someone').split(' ')[0])) + '</span>';
            return '<tr class="clickable" data-ivp="' + p.id + '" style="cursor:pointer' + (p.active ? '' : ';opacity:.6') + '"><td><div class="rwho">' + icon(p) + '<div style="min-width:0"><b style="font-weight:600">' + esc(p.name) + '</b><small>' + esc([p.category, p.size].filter(Boolean).join(' · ')) + '</small></div></div></td>' +
              '<td class="hm">' + bar(p) + '</td><td class="num"' + (p.on_hand <= 0 ? ' style="color:#B42318"' : '') + '>' + p.on_hand + '</td><td class="hm mu">' + esc(p.supplier || '') + '</td><td><div style="display:flex;gap:4px;flex-wrap:wrap">' + chip + '</div></td>' +
              '<td style="text-align:right">' + (p.active ? '<button class="btn secondary small" type="button" data-ivt="' + p.id + '">Take out</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div><div class="muted" style="font-size:12.5px;margin:8px 0 10px">The dark tick is the reorder point. The bar turns amber at or below it and red when the shelf is empty.</div>'
          : '<div class="muted" style="padding:14px 0">' + (data.products.length ? 'No products match.' : (manage ? 'No products yet. Tap “+ Add product” to start your list.' : 'No products yet. A director adds them.')) + '</div>') + '</section>' +
          (data.products.some(function (p) { return !p.active; }) ? '<div style="margin-top:8px"><label style="font-size:14px"><input type="checkbox" id="ivret"' + (showRetired ? ' checked' : '') + '> Show retired products</label></div>' : '');
      }
      main.innerHTML = html;
      bind();
      if (mode === 'usage') drawUsage();
    }

    function grouped(list) {
      var by = {};
      list.forEach(function (p) { var k = p.supplier || 'No supplier listed'; (by[k] = by[k] || []).push(p); });
      Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return (asked(b) ? 1 : 0) - (asked(a) ? 1 : 0) || a.name.localeCompare(b.name); }); });
      return { by: by, sup: Object.keys(by).sort(function (a, b) { return (a === 'No supplier listed') - (b === 'No supplier listed') || a.localeCompare(b); }) };
    }
    function reorderHtml(lows) {
      var g = grouped(lows), by = g.by, sup = g.sup, nAsk = lows.filter(asked).length;
      var others = active().filter(function (p) { return lows.indexOf(p) === -1; });
      var supCost = function (list) { var t = 0, k = true; list.forEach(function (p) { var n = qtys[p.id] !== undefined ? parseInt(qtys[p.id], 10) || 0 : p.on_order ? 0 : toOrder(p); if (p.cost == null) k = false; else t += n * Number(p.cost); }); return k ? t : null; };
      return '<div id="ivreolist" style="margin-top:4px"><div class="rtool noprint"><div><h2 style="margin:0;font-size:20px">Reorder list</h2><div class="muted" style="font-size:13.5px;margin-top:2px">' + lows.length + ' product' + (lows.length === 1 ? '' : 's') + ' · grouped by supplier · instructor requests first. Change how many to order if you need to.</div></div><span class="sp"></span>' +
        '<button class="btn secondary" type="button" id="ivback">‹ All products</button><button class="btn secondary" type="button" id="ivprint">Print</button></div>' +
        (lows.length ? sup.map(function (s) {
          var c = supCost(by[s]), n = by[s].length;
          return '<section class="card ivsup"><div class="ivsuph"><div><h3 style="margin:0;font-size:17px">' + esc(s) + '</h3><div class="muted" style="font-size:12.5px">' + n + ' product' + (n === 1 ? '' : 's') + (c != null ? ' · about ' + money(c) : '') + '</div></div>' +
            (manage ? '<button class="btn small noprint" type="button" data-ivsupord="' + esc(s) + '">Mark ' + n + ' ordered</button>' : '') + '</div>' +
            '<table class="rt"><tbody>' + by[s].map(function (p) {
            return '<tr data-ivsupr="' + esc(s) + '"><td><b style="font-weight:600">' + esc(label(p)) + '</b>' + (p.on_hand <= 0 ? ' <span class="rchip r" style="margin-left:4px">Out</span>' : '') + (asked(p) ? ' <span class="rchip b" style="margin-left:4px">Asked by ' + esc((p.asked_by || 'someone').split(' ')[0]) + ', ' + esc(day(p.asked_at)) + '</span> <button type="button" class="linkbtn noprint" style="font-size:13px" data-ivclr="' + p.id + '">Not needed</button>' : '') +
              '<div class="muted" style="font-size:12.5px;margin-top:2px">' + p.on_hand + ' on hand · reorder at ' + p.reorder_at + (p.on_order ? ' · <b>' + p.on_order + ' already on order</b>' : '') + '</div></td>' +
              '<td class="num" style="width:150px;font-weight:500">Order <input type="number" class="ivin" min="0" step="1" data-ord="' + p.id + '" value="' + (qtys[p.id] !== undefined ? esc(qtys[p.id]) : p.on_order ? 0 : toOrder(p)) + '" style="width:72px;display:inline-block;text-align:right" aria-label="How many ' + esc(p.name) + ' to order"></td>' +
              '<td class="num mu" style="width:100px">' + (p.cost != null ? money(p.cost) + ' ea' : '') + '</td></tr>';
          }).join('') + '</tbody></table></section>';
        }).join('') + (manage ? '<div class="rtool noprint" style="margin-top:4px"><span class="muted" style="font-size:13px">Marked products show “On order” until the delivery is received.</span><span class="sp"></span><button class="btn secondary" type="button" id="ivordered">Mark all as ordered</button></div>' : '')
          : '<section class="card"><div class="muted">Nothing is low or asked for right now.</div></section>') +
        (others.length ? '<div class="rtool noprint" style="margin-top:10px"><select id="ivextra" class="ivin" style="max-width:340px" aria-label="Add another product to this list"><option value="">+ Add another product to this list</option>' +
          others.map(function (p) { return '<option value="' + p.id + '">' + esc(label(p)) + ' (' + p.on_hand + ' on hand)</option>'; }).join('') + '</select></div>' : '') + '</div>';
    }

    var qtys = {};
    function keepQty() { main.querySelectorAll('[data-ord]').forEach(function (i) { qtys[i.dataset.ord] = i.value; }); }
    function printList() {
      keepQty();
      var rows = active().filter(function (p) { return qtys[p.id] !== undefined && parseInt(qtys[p.id], 10) > 0; });
      if (!rows.length) { env.toast('Enter how many to order first', true); return; }
      var g = grouped(rows), e2 = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
      var dt = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      var html = '<!doctype html><html><head><meta charset="utf-8"><title>Reorder list</title><style>' +
        'body{font:14px/1.45 Inter,Arial,sans-serif;color:#14213D;margin:40px 48px}h1{font-size:24px;margin:0}.meta{color:#5B6478;margin-top:4px}' +
        'h2{font-size:15px;margin:24px 0 6px;border-bottom:1.5px solid #14213D;padding-bottom:5px}table{width:100%;border-collapse:collapse}td{padding:8px 0;border-bottom:1px solid #E3E6EC;vertical-align:top}' +
        'td.c{width:26px}td.n{text-align:right;width:90px;font-weight:700}td.h{width:110px;color:#3A4256}.box{display:inline-block;width:13px;height:13px;border:1.5px solid #3A4256;border-radius:3px;margin-top:2px}' +
        '.who{display:block;font-size:12px;color:#6B3FA0}.sig{margin-top:36px;display:flex;gap:40px;color:#5B6478;font-size:12.5px}.sig span{flex:1;border-top:1px solid #3A4256;padding-top:5px}' +
        '.top{display:flex;justify-content:space-between;align-items:flex-start}@page{margin:0.6in}</style></head><body>' +
        '<div class="top"><div><h1>Reorder list</h1><div class="meta">' + e2(env.school || '') + (env.school ? ', ' : '') + 'printed ' + e2(dt) + '</div></div><div class="meta">' + rows.length + ' product' + (rows.length === 1 ? '' : 's') + '</div></div>' +
        g.sup.map(function (s) { return '<h2>' + e2(s) + '</h2><table>' + g.by[s].map(function (p) {
          return '<tr><td class="c"><span class="box"></span></td><td>' + e2(label(p)) + (asked(p) ? '<span class="who">Asked by ' + e2(p.asked_by || 'someone') + ', ' + e2(day(p.asked_at)) + '</span>' : '') + '</td><td class="h">' + p.on_hand + ' on shelf</td><td class="n">Order ' + parseInt(qtys[p.id], 10) + '</td></tr>'; }).join('') + '</table>'; }).join('') +
        '<div class="sig"><span>Ordered by</span><span>Date</span></div><script>window.onload=function(){window.print();}<\/script></body></html>';
      var w = window.open('', '_blank');
      if (!w) { window.print(); return; }
      w.document.open(); w.document.write(html); w.document.close();
    }

    async function drawUsage() {
      var box = document.getElementById('ivusage'); if (!box) return;
      var now = new Date(), ym = usage || (now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'));
      usage = ym;
      var y = +ym.slice(0, 4), mo = +ym.slice(5, 7), from = ym + '-01', last = new Date(y, mo, 0).getDate(), to = ym + '-' + String(last).padStart(2, '0');
      var r = await sb.rpc('va_inventory_usage', { p_from: from, p_to: to });
      if (!document.getElementById('ivusage')) return;
      var rows = r.data || [], tot = rows.reduce(function (n, x) { return n + (x.used || 0); }, 0), cost = rows.reduce(function (n, x) { return n + Number(x.cost || 0); }, 0);
      box.innerHTML = '<div class="line"><h2 style="margin:0">Products used</h2><div class="row noprint"><input type="month" class="ivin" id="ivmon" value="' + ym + '" style="width:180px"><button class="btn secondary small" type="button" id="ivprint2">Print</button><button class="btn secondary small" type="button" id="ivback2">Back to the list</button></div></div>' +
        (r.error ? '<div class="error-box">' + esc(err(r.error)) + '</div>' : rows.length ? '<table class="t"><thead><tr><th>Product</th><th>Category</th><th class="num">Used</th>' + (data.cost_known ? '<th class="num">Cost</th>' : '') + '</tr></thead><tbody>' +
          rows.map(function (x) { return '<tr><td><b>' + esc(x.name) + '</b>' + (x.size ? ' · ' + esc(x.size) : '') + '</td><td>' + esc(x.category || '') + '</td><td class="num">' + x.used + '</td>' + (data.cost_known ? '<td class="num">' + (x.cost == null ? '—' : money(x.cost)) + '</td>' : '') + '</tr>'; }).join('') +
          '<tr><td colspan="2"><b>Total</b></td><td class="num"><b>' + tot + '</b></td>' + (data.cost_known ? '<td class="num"><b>' + money(cost) + '</b></td>' : '') + '</tr></tbody></table>'
          : '<div class="muted" style="padding:14px 0">Nothing was taken out that month.</div>');
      var mi = document.getElementById('ivmon'); if (mi) mi.onchange = function () { if (mi.value) { usage = mi.value; drawUsage(); } };
      var b2 = document.getElementById('ivback2'); if (b2) b2.onclick = function () { mode = 'list'; draw(); };
      var p2 = document.getElementById('ivprint2'); if (p2) p2.onclick = function () { window.print(); };
    }

    function bind() {
      var $ = function (id) { return document.getElementById(id); };
      if ($('ivtake')) $('ivtake').onclick = function () { takeForm(null); };
      if ($('ivrecv')) $('ivrecv').onclick = receiveForm;
      if ($('ivcount')) $('ivcount').onclick = function () { countForm(null); };
      if ($('ivadd')) $('ivadd').onclick = function () { productForm(null); };
      if ($('ivreo')) $('ivreo').onclick = function (e) { e.preventDefault(); mode = 'reorder'; draw(); };
      if ($('ivuse')) $('ivuse').onclick = function (e) { e.preventDefault(); mode = 'usage'; draw(); };
      if ($('ivback')) $('ivback').onclick = function () { keepQty(); mode = 'list'; draw(); };
      if ($('ivprint')) $('ivprint').onclick = printList;
      if ($('ivextra')) $('ivextra').onchange = function () { if (this.value) { keepQty(); extra.push(this.value); draw(); } };
      main.querySelectorAll('[data-ivclr]').forEach(function (b) { b.onclick = async function () {
        var p = byId(b.dataset.ivclr); if (!p || !confirm('Clear the request for ' + p.name + '? It comes off the reorder list unless it is low.')) return;
        keepQty();
        var r = await sb.rpc('va_inventory_ask_clear', { p_id: p.id });
        if (r.error) { env.toast(err(r.error), true); return; }
        env.toast('Request cleared'); refresh();
      }; });
      main.querySelectorAll('[data-ivask]').forEach(function (b) { b.onclick = async function () {
        var p = byId(b.dataset.ivask); if (!p) return;
        b.disabled = true;
        var r = await sb.rpc('va_inventory_ask', { p_id: p.id });
        if (r.error) { env.toast(err(r.error), true); refresh(); return; }
        env.toast('Asked to reorder ' + p.name); refresh();
      }; });
      if ($('ivret')) $('ivret').onchange = function () { showRetired = this.checked; draw(); };
      if ($('ivq')) $('ivq').oninput = function () { q = this.value; var pos = this.selectionStart; draw(); var n = $('ivq'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} };
      main.querySelectorAll('[data-ivtab]').forEach(function (b) { b.onclick = function () { tab = b.dataset.ivtab; draw(); }; });
      main.querySelectorAll('[data-ivt]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); takeForm(b.dataset.ivt); }; });
      main.querySelectorAll('[data-ivp]').forEach(function (tr) { tr.onclick = function () { productCard(tr.dataset.ivp); }; });
      main.querySelectorAll('[data-ord]').forEach(function (i) { i.oninput = function () { qtys[i.dataset.ord] = i.value; }; });
      if (env.bindDots) env.bindDots(main);
      if ($('ivuse2')) $('ivuse2').onclick = function () { mode = 'usage'; draw(); };
      main.querySelectorAll('[data-ivsupord]').forEach(function (b) {
        b.onclick = async function () {
          var items = []; main.querySelectorAll('tr[data-ivsupr]').forEach(function (tr) { if (tr.dataset.ivsupr !== b.dataset.ivsupord) return; var i = tr.querySelector('[data-ord]'); var n = parseInt(i.value, 10); if (n > 0) items.push({ id: i.dataset.ord, qty: n }); });
          if (!items.length) { env.toast('Enter how many to order', true); return; }
          this.disabled = true;
          var r = await sb.rpc('va_inventory_ordered', { p_items: items });
          if (r.error) { env.toast(err(r.error), true); this.disabled = false; return; }
          items.forEach(function (x) { delete qtys[x.id]; });
          env.toast(items.length + ' product' + (items.length === 1 ? '' : 's') + ' from ' + b.dataset.ivsupord + ' marked as ordered'); refresh();
        };
      });
      if ($('ivordered')) $('ivordered').onclick = async function () {
        var items = []; main.querySelectorAll('[data-ord]').forEach(function (i) { var n = parseInt(i.value, 10); if (n > 0) items.push({ id: i.dataset.ord, qty: n }); });
        if (!items.length) { env.toast('Enter how many to order', true); return; }
        this.disabled = true;
        var r = await sb.rpc('va_inventory_ordered', { p_items: items });
        if (r.error) { env.toast(err(r.error), true); this.disabled = false; return; }
        env.toast(items.length + ' product' + (items.length === 1 ? '' : 's') + ' marked as ordered'); mode = 'list'; extra = []; qtys = {}; refresh();
      };
    }

    function pickHtml(id, sel) {
      return '<select id="' + id + '"><option value="">Pick a product</option>' + active().map(function (p) {
        return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(label(p)) + ' (' + p.on_hand + ' on hand)</option>'; }).join('') + '</select>';
    }
    function byId(id) { return data.products.find(function (p) { return p.id === id; }); }

    function takeForm(pid) {
      if (!active().length) { env.toast('No products yet', true); return; }
      var m = VA.modal('<h2>Take out</h2><div class="field"><label for="tkp">Product</label>' + pickHtml('tkp', pid) + '</div>' +
        '<div class="field"><span class="label-caps">How many</span><div class="row" style="align-items:center;gap:10px;flex-wrap:nowrap"><button class="btn secondary" type="button" id="tkm" aria-label="One less">−</button><b id="tkn" style="font-size:28px;min-width:40px;text-align:center">1</b><button class="btn secondary" type="button" id="tkpl" aria-label="One more">+</button></div><div class="muted" id="tkleft" style="font-size:13px;margin-top:6px"></div></div>' +
        '<div class="field"><label for="tknote">Note (optional)</label><input id="tknote" maxlength="300"></div>' +
        '<div class="error-box" id="tke" hidden></div><div class="row"><button class="btn secondary" type="button" id="tkx">Cancel</button><button class="btn" type="button" id="tks">Take out 1</button></div>'), el = m.el, n = 1;
      function upd() {
        var p = byId(el.querySelector('#tkp').value), left = el.querySelector('#tkleft');
        if (p && n > p.on_hand) n = Math.max(1, p.on_hand);
        el.querySelector('#tkn').textContent = n; el.querySelector('#tks').textContent = 'Take out ' + n;
        if (!p) { left.textContent = ''; return; }
        var after = p.on_hand - n;
        left.innerHTML = p.on_hand <= 0 ? '<span style="color:#B91C1C">None on the shelf.' + (manage ? ' If there are some, count the shelf first.' : '') + '</span>'
          : after + ' left on the shelf after this.' + (after <= p.reorder_at ? ' <span style="color:#B91C1C">That’s at or below the reorder point, so it goes on the reorder list.</span>' : '');
        el.querySelector('#tks').disabled = p.on_hand <= 0;
      }
      el.querySelector('#tkp').onchange = upd;
      el.querySelector('#tkm').onclick = function () { if (n > 1) n--; upd(); };
      el.querySelector('#tkpl').onclick = function () { n++; upd(); };
      el.querySelector('#tkx').onclick = m.close;
      el.querySelector('#tks').onclick = async function () {
        var p = byId(el.querySelector('#tkp').value), e = el.querySelector('#tke');
        if (!p) { e.textContent = 'Pick a product.'; e.hidden = false; return; }
        this.disabled = true;
        var r = await sb.rpc('va_inventory_take', { p_id: p.id, p_qty: n, p_note: el.querySelector('#tknote').value });
        if (r.error) { e.textContent = err(r.error); e.hidden = false; this.disabled = false; return; }
        m.close(); env.toast('Took out ' + n + ' ' + p.name); refresh();
      };
      upd();
    }

    function receiveForm() {
      var act = active(); if (!act.length) { env.toast('No products yet', true); return; }
      var ord = act.filter(function (p) { return p.on_order > 0; }), rest = act.filter(function (p) { return !(p.on_order > 0); });
      var row = function (p) { return '<tr><td>' + esc(label(p)) + (p.on_order ? '<div class="muted" style="font-size:13px">ordered ' + p.on_order + '</div>' : '') + '</td><td class="num" style="width:90px"><input type="number" class="ivin" min="0" step="1" data-rc="' + p.id + '" value="' + (p.on_order || '') + '" style="width:80px" aria-label="How many ' + esc(p.name) + ' came in"></td></tr>'; };
      var m = VA.modal('<h2>Receive delivery</h2><div class="muted" style="font-size:14px;margin-top:-6px">Enter how many of each came in. Leave the rest blank.</div>' +
        (ord.length ? '<div class="label-caps">On order</div><table class="t"><tbody>' + ord.map(row).join('') + '</tbody></table>' : '') +
        '<details' + (ord.length ? '' : ' open') + '><summary style="cursor:pointer;font-weight:600;margin:6px 0">' + (ord.length ? 'Something else came in' : 'Products') + '</summary><table class="t"><tbody>' + rest.map(row).join('') + '</tbody></table></details>' +
        '<div class="error-box" id="rce" hidden></div><div class="row"><button class="btn secondary" type="button" id="rcx">Cancel</button><button class="btn" type="button" id="rcs">Add to shelf</button></div>'), el = m.el;
      el.querySelector('#rcx').onclick = m.close;
      el.querySelector('#rcs').onclick = async function () {
        var items = [], e = el.querySelector('#rce');
        el.querySelectorAll('[data-rc]').forEach(function (i) { var n = parseInt(i.value, 10); if (n > 0) items.push({ id: i.dataset.rc, qty: n }); });
        if (!items.length) { e.textContent = 'Enter how many came in.'; e.hidden = false; return; }
        this.disabled = true;
        var r = await sb.rpc('va_inventory_receive', { p_items: items });
        if (r.error) { e.textContent = err(r.error); e.hidden = false; this.disabled = false; return; }
        m.close(); env.toast('Delivery added'); refresh();
      };
    }

    function countForm(pid) {
      var m = VA.modal('<h2>Count shelf</h2><div class="muted" style="font-size:14px;margin-top:-6px">Type how many are really there. Vono fixes the number and notes the difference.</div>' +
        '<div class="field"><label for="cnp">Product</label>' + pickHtml('cnp', pid) + '</div>' +
        '<div class="field"><label for="cnq">On the shelf now</label><input id="cnq" type="number" min="0" step="1" inputmode="numeric"><div class="muted" id="cnh" style="font-size:13px;margin-top:4px"></div></div>' +
        '<div class="field"><label for="cnn">Note (optional)</label><input id="cnn" maxlength="300" placeholder="For example: found a box in the back"></div>' +
        '<div class="error-box" id="cne" hidden></div><div class="row"><button class="btn secondary" type="button" id="cnx">Cancel</button><button class="btn" type="button" id="cns">Save count</button></div>'), el = m.el;
      function upd() { var p = byId(el.querySelector('#cnp').value), v = el.querySelector('#cnq').value; el.querySelector('#cnh').textContent = p ? 'Vono has ' + p.on_hand + '.' + (v !== '' ? ' Difference: ' + ((+v - p.on_hand) > 0 ? '+' : '') + (+v - p.on_hand) + '.' : '') : ''; }
      el.querySelector('#cnp').onchange = upd; el.querySelector('#cnq').oninput = upd;
      el.querySelector('#cnx').onclick = m.close;
      el.querySelector('#cns').onclick = async function () {
        var p = byId(el.querySelector('#cnp').value), v = el.querySelector('#cnq').value, e = el.querySelector('#cne');
        if (!p) { e.textContent = 'Pick a product.'; e.hidden = false; return; }
        if (v === '' || +v < 0 || Math.floor(+v) !== +v) { e.textContent = 'Enter how many are on the shelf (a whole number).'; e.hidden = false; return; }
        this.disabled = true;
        var r = await sb.rpc('va_inventory_count', { p_id: p.id, p_qty: +v, p_note: el.querySelector('#cnn').value });
        if (r.error) { e.textContent = err(r.error); e.hidden = false; this.disabled = false; return; }
        m.close(); env.toast('Count saved'); refresh();
      };
      upd();
    }

    function productForm(pid) {
      var p = pid ? byId(pid) : null, cats = [], sups = [];
      data.products.forEach(function (x) { if (x.category && cats.indexOf(x.category) === -1) cats.push(x.category); if (x.supplier && sups.indexOf(x.supplier) === -1) sups.push(x.supplier); });
      var f = function (k, lab, attrs, val) { return '<div class="field"><label for="pf_' + k + '">' + lab + '</label><input id="pf_' + k + '" data-pf="' + k + '" ' + (attrs || '') + ' value="' + esc(val == null ? '' : val) + '"></div>'; };
      var m = VA.modal('<h2>' + (p ? 'Edit product' : 'Add product') + '</h2>' +
        f('name', 'Product name', 'maxlength="120"', p && p.name) +
        '<div class="row">' + f('category', 'Category', 'list="pfcats" maxlength="60" placeholder="For example: Disinfectant"', p && p.category) + f('size', 'Size', 'maxlength="60" placeholder="For example: 64 oz"', p && p.size) + '</div>' +
        '<div class="row">' + f('supplier', 'Supplier', 'list="pfsups" maxlength="80"', p && p.supplier) + f('cost', 'Cost each (optional)', 'inputmode="decimal" placeholder="0.00"', p && p.cost != null ? Number(p.cost).toFixed(2) : '') + '</div>' +
        '<div class="row">' + (p ? '<div class="field"><label>On hand</label><div style="padding:10px 0;font-weight:700">' + p.on_hand + ' <span class="muted" style="font-weight:400;font-size:13px">(change with Take out, Receive or Count)</span></div></div>' : f('on_hand', 'On hand now', 'type="number" min="0" step="1"', '0')) +
          f('reorder_at', 'Reorder at', 'type="number" min="0" step="1"', p ? p.reorder_at : 1) + f('order_qty', 'How many to order', 'type="number" min="1" step="1"', p ? p.order_qty : 1) + '</div>' +
        '<datalist id="pfcats">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist><datalist id="pfsups">' + sups.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
        '<div class="muted" style="font-size:13px">It goes on the reorder list when on hand is at or below “Reorder at.”</div>' +
        '<div class="error-box" id="pfe" hidden></div><div class="row"><button class="btn secondary" type="button" id="pfx">Cancel</button><button class="btn" type="button" id="pfs">' + (p ? 'Save' : 'Add product') + '</button></div>'), el = m.el;
      el.querySelector('#pfx').onclick = m.close;
      el.querySelector('#pfs').onclick = async function () {
        var rec = {}; el.querySelectorAll('[data-pf]').forEach(function (i) { rec[i.dataset.pf] = i.value; });
        var e = el.querySelector('#pfe');
        if (!(rec.name || '').trim()) { e.textContent = 'Enter the product name.'; e.hidden = false; return; }
        this.disabled = true;
        var r = await sb.rpc('va_product_save', { p_id: p ? p.id : null, p: rec });
        if (r.error) { e.textContent = err(r.error); e.hidden = false; this.disabled = false; return; }
        m.close(); env.toast(p ? 'Saved' : 'Product added'); refresh();
      };
      el.querySelector('#pf_name').focus();
    }

    async function productCard(pid) {
      var p = byId(pid); if (!p) return;
      var m = VA.modal('<div class="line"><h2 style="margin:0">' + esc(p.name) + '</h2>' + (p.size ? '<span class="muted">' + esc(p.size) + '</span>' : '') + '</div>' +
        '<div class="muted" style="font-size:14px">' + [p.category, p.supplier, p.cost != null ? money(p.cost) + ' each' : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
        '<div class="stats" style="grid-template-columns:repeat(3,1fr)"><div class="stat"><div class="k">On hand</div><div class="v">' + p.on_hand + '</div></div><div class="stat"><div class="k">Reorder at</div><div class="v">' + p.reorder_at + '</div></div><div class="stat"><div class="k">On order</div><div class="v">' + p.on_order + '</div></div></div>' +
        '<div class="row" style="flex-wrap:wrap">' + (p.active ? '<button class="btn secondary" type="button" id="pctk">Take out</button>' : '') +
          (manage ? (p.active ? '<button class="btn secondary" type="button" id="pccn">Count shelf</button>' : '') + '<button class="btn secondary" type="button" id="pced">Edit</button><button class="btn secondary" type="button" id="pcrt">' + (p.active ? 'Retire' : 'Put back on the list') + '</button>' : '') + '</div>' +
        '<div class="label-caps">History</div><div id="pch" class="muted">Loading…</div>' +
        '<div class="row"><button class="btn secondary" type="button" id="pcx">Close</button></div>'), el = m.el;
      el.querySelector('#pcx').onclick = m.close;
      var on = function (id, fn) { var b = el.querySelector(id); if (b) b.onclick = function () { m.close(); fn(); }; };
      on('#pctk', function () { takeForm(p.id); }); on('#pccn', function () { countForm(p.id); }); on('#pced', function () { productForm(p.id); });
      var rt = el.querySelector('#pcrt');
      if (rt) rt.onclick = async function () {
        if (p.active && !confirm('Retire ' + p.name + '? It leaves the list and the reorder list. Its history is kept, and you can put it back.')) return;
        var r = await sb.rpc('va_product_retire', { p_id: p.id, p_active: !p.active });
        if (r.error) { env.toast(err(r.error), true); return; }
        m.close(); env.toast(p.active ? 'Retired' : 'Back on the list'); refresh();
      };
      var r = await sb.rpc('va_product_history', { p_id: p.id }), box = el.querySelector('#pch');
      if (!box) return;
      if (r.error) { box.textContent = err(r.error); return; }
      box.innerHTML = (r.data || []).length ? '<table class="t"><tbody>' + r.data.map(function (h) {
        var what = KIND[h.kind] || h.kind;
        if (h.kind === 'out') what = 'Took out ' + (-h.change); else if (h.kind === 'in') what = 'Received ' + h.change; else if (h.kind === 'added') what = 'Added with ' + h.after + ' on hand';
        else if (h.kind === 'count') what = 'Count: ' + h.after + ' on the shelf (' + (h.change > 0 ? '+' : '') + h.change + ')';
        return '<tr><td style="white-space:nowrap;font-size:13px">' + esc(new Date(h.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</td><td style="font-size:14px"><b>' + esc(what) + '</b>' + (h.note && h.kind !== 'count' ? ' · ' + esc(h.note) : h.note && h.kind === 'count' && h.note.indexOf('Shelf count:') !== 0 ? ' · ' + esc(h.note) : '') + '</td><td style="font-size:13px" class="muted">' + esc(h.by || '') + '</td></tr>';
      }).join('') + '</tbody></table>' : 'No history yet.';
    }

    main.innerHTML = env.head('Inventory', '') + '<div class="muted">Loading…</div>';
    load().then(function (ok) { if (ok) { draw(); if (env.start === 'take') takeForm(null); } });
  }

  var css = document.createElement('style');
  css.textContent = '.ivin{min-height:40px;box-sizing:border-box;border-radius:10px;border:1px solid var(--field,#C9D0DC);padding:0 10px;font:500 15px Inter,sans-serif;color:var(--ink,#14213D);background:#fff}' +
    '.chip.ivask{background:#F3EEFB;color:#6B3FA0}.ivwho{font-size:13px;color:#6B3FA0;margin-top:2px}.ivwho .lnk{background:none;border:0;padding:0 0 0 6px;color:var(--muted,#5B6478);text-decoration:underline;cursor:pointer;font:inherit}' +
    '.ivasked{font-size:13px;color:#6B3FA0;border:1px dashed #CDB8EA;border-radius:8px;padding:5px 9px;white-space:normal;text-align:left}' +
    '@media print{.noprint,.side,nav{display:none!important}}';
  document.head.appendChild(css);
  window.VAInv = { view: view };
})();
