// Vono Academy: chemical service record cards (student fills in, instructor approves).
// Shared by student.html (the student's phone) and director.html (instructors, front desk, client page).
(function () {
  var esc = function (s) { return VA.esc(s == null ? '' : String(s)); };
  var GROUPS = {
    hist6: { label: 'Chemicals in the last 6 months', multi: true, none: 'None', opts: ['None', 'Relaxer', 'Color', 'Lightener', 'Perm', 'Keratin'] },
    away: { label: 'At home or another salon', multi: true, none: 'Nothing', opts: ['Box color', 'Henna / metallic dye', 'Nothing'] },
    hair: { label: 'Hair condition', multi: true, opts: ['Fine', 'Medium', 'Coarse', 'Porous', 'Dry', 'Damaged'] },
    elasticity: { label: 'Elasticity', opts: ['Good', 'Fair', 'Poor'] },
    scalp: { label: 'Scalp', opts: ['Healthy', 'Irritated', 'Abrasions'] },
    strand: { label: 'Strand test', opts: ['Passed', 'Not passed', 'Not needed'] },
    patch: { label: 'Patch test', opts: ['Negative', 'Positive', 'Not needed'] },
    results: { label: 'Results', opts: ['Good', 'Fair', 'Needs follow-up'] }
  };
  var CSS = '.chm .cs{background:#fff;border:1px solid var(--line,#E5E8EE);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px}' +
    '.chm .cs h3{margin:0 0 4px;font:700 15px "Space Grotesk",Inter,sans-serif;display:flex;justify-content:space-between;align-items:baseline;gap:8px}.chm .cs h3 small{font:500 12px Inter,sans-serif;color:var(--muted,#6B7489)}' +
    '.chm .gl{font-size:12.5px;font-weight:600;color:#3B4660;margin-top:6px}.chm .gc{display:flex;flex-wrap:wrap;gap:6px}' +
    '.chm .gc button{border:1px solid #D9DEE6;border-radius:999px;padding:7px 12px;font:600 13px Inter,sans-serif;background:#fff;color:#14213D;cursor:pointer}' +
    '.chm .gc button.on{background:#E7F3F1;border-color:#0F766E;color:#0F766E}.chm .gc button.on.bad{background:#FCEDEB;border-color:#B42318;color:#B42318}' +
    '.chm .two{display:grid;grid-template-columns:1fr 1fr;gap:8px}.chm input,.chm textarea{width:100%;box-sizing:border-box}.chm .fl{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:600;color:#3B4660}' +
    '.chm .stop{background:#FCEDEB;color:#B42318;border-radius:12px;padding:10px 12px;font-size:13.5px;font-weight:600;line-height:1.45}' +
    '.chm .past{background:#EBF0FA;color:#22407F;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.5}' +
    '.chm .back{background:#FBF3E4;color:#8A5A10;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.45}' +
    '.chv{display:grid;grid-template-columns:150px 1fr;gap:7px 14px;font-size:14px}.chv span{color:var(--muted,#6B7489)}.chv b{font-weight:600}' +
    '.chtag{display:inline-flex;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600}.chtag.a{background:#FBF3E4;color:#8A5A10}.chtag.t{background:#E7F3F1;color:#0F766E}.chtag.r{background:#FCEDEB;color:#B42318}.chtag.g{background:#EEF0F4;color:#5B6478}';
  function addCss() { if (document.getElementById('chemcss')) return; var st = document.createElement('style'); st.id = 'chemcss'; st.textContent = CSS; document.head.appendChild(st); }

  function mins(a, b) { if (!a || !b) return null; var p = a.split(':'), q = b.split(':'), m = (+q[0] * 60 + +q[1]) - (+p[0] * 60 + +p[1]); if (m < 0) m += 1440; return m; }
  function t12(hm) { if (!hm) return ''; var p = hm.split(':'), h = +p[0]; return ((h % 12) || 12) + ':' + p[1] + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function md(iso) { if (!iso) return ''; var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T12:00:00') : new Date(iso); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  function list(v) { return Array.isArray(v) ? v.join(', ') : (v || ''); }
  function stopReasons(d) {
    var r = [];
    if (d.scalp === 'Irritated' || d.scalp === 'Abrasions') r.push('the scalp is ' + d.scalp.toLowerCase());
    if (d.patch === 'Positive') r.push('the patch test was positive');
    if (d.strand === 'Not passed') r.push('the strand test didn’t pass');
    if ((d.away || []).indexOf('Henna / metallic dye') >= 0) r.push('there may be henna or metallic dye on the hair');
    return r;
  }
  function statusTag(s) { return s === 'approved' ? '<span class="chtag t">Approved</span>' : s === 'waiting' ? '<span class="chtag a">Waiting for approval</span>' : s === 'sent_back' ? '<span class="chtag r">Sent back</span>' : '<span class="chtag g">Not sent yet</span>'; }
  function catOf(service) { var s = String(service || '').toLowerCase(); return /relax|straight|textur/.test(s) ? 'Relaxer' : /perm|wave/.test(s) ? 'Perm' : /lighten|bleach|highlight/.test(s) ? 'Lightener' : /keratin/.test(s) ? 'Keratin' : /color|colour|tint|toner/.test(s) ? 'Color' : null; }

  // Fill a new card from the client's past cards here
  function prefill(past, service) {
    var d = { hist6: [], away: [] };
    var six = Date.now() - 183 * 864e5;
    past.forEach(function (p) { var c = catOf(p.service); if (c && Date.parse(p.at) >= six && d.hist6.indexOf(c) < 0) d.hist6.push(c); });
    if (past.length) { d.last_date = String(past[0].at).slice(0, 10); d.last_what = past[0].service + ', here'; }
    var same = past.find(function (p) { return catOf(p.service) && catOf(p.service) === catOf(service); }) || null;
    if (same && same.data) ['product', 'strength', 'developer', 'formula'].forEach(function (k) { if (same.data[k]) d[k] = same.data[k]; });
    if (!d.hist6.length && past.length === 0) d.hist6 = [];
    return d;
  }

  function chipsHtml(key, d) {
    var g = GROUPS[key], cur = d[key];
    var bad = { scalp: ['Irritated', 'Abrasions'], patch: ['Positive'], strand: ['Not passed'], away: ['Henna / metallic dye'] }[key] || [];
    return '<div class="gl">' + g.label + '</div><div class="gc" data-g="' + key + '">' + g.opts.map(function (o) {
      var on = g.multi ? (cur || []).indexOf(o) >= 0 : cur === o;
      return '<button type="button" class="' + (on ? 'on' : '') + (bad.indexOf(o) >= 0 ? ' bad' : '') + '" data-o="' + esc(o) + '" aria-pressed="' + on + '">' + esc(o) + '</button>';
    }).join('') + '</div>';
  }
  function formHtml(d, ctx) {
    var m = mins(d.applied, d.rinsed);
    return '<div class="chm" style="display:flex;flex-direction:column;gap:12px">' +
      (ctx.backNote ? '<div class="back"><b>Sent back:</b> ' + esc(ctx.backNote) + '</div>' : '') +
      (ctx.pastLine ? '<div class="past">' + ctx.pastLine + '</div>' : '') +
      '<div class="cs"><h3>Chemical history' + (ctx.hasPast ? '<small>filled in from past cards</small>' : '') + '</h3>' + chipsHtml('hist6', d) + chipsHtml('away', d) +
        '<div class="two" style="margin-top:6px"><label class="fl">Last chemical service<input type="date" data-f="last_date" value="' + esc(d.last_date || '') + '"></label><label class="fl">What and where<input data-f="last_what" placeholder="For example: Color, at home" value="' + esc(d.last_what || '') + '"></label></div></div>' +
      '<div class="cs"><h3>Before the service</h3>' + chipsHtml('hair', d) + chipsHtml('elasticity', d) + chipsHtml('scalp', d) + '</div>' +
      '<div class="cs"><h3>Tests</h3>' + chipsHtml('strand', d) + chipsHtml('patch', d) + '</div>' +
      '<div id="chstop"></div>' +
      '<div class="cs"><h3>Product and formula</h3><label class="fl">Product<input data-f="product" placeholder="Brand and product" value="' + esc(d.product || '') + '"></label>' +
        '<div class="two"><label class="fl">Strength<input data-f="strength" placeholder="Mild, regular, super…" value="' + esc(d.strength || '') + '"></label><label class="fl">Developer / volume<input data-f="developer" placeholder="If used" value="' + esc(d.developer || '') + '"></label></div>' +
        '<label class="fl">Formula or mixing notes<textarea data-f="formula" rows="2">' + esc(d.formula || '') + '</textarea></label></div>' +
      '<div class="cs"><h3>Processing and results<small id="chmin">' + (m != null ? m + ' min' : '') + '</small></h3>' +
        '<div class="two"><label class="fl">Applied<input type="time" data-f="applied" value="' + esc(d.applied || '') + '"></label><label class="fl">Rinsed<input type="time" data-f="rinsed" value="' + esc(d.rinsed || '') + '"></label></div>' +
        chipsHtml('results', d) + '<label class="fl" style="margin-top:6px">Notes and home care given<textarea data-f="notes" rows="2">' + esc(d.notes || '') + '</textarea></label></div>' +
      (ctx.reason ? '<div class="field"><label for="chrs">Why are you correcting it? (required)</label><input id="chrs" placeholder="For example: wrong strength entered"></div>' : '') +
      '<div class="error-box" id="che" hidden></div></div>';
  }
  function bindForm(root, d) {
    function stop() {
      var r = stopReasons(d), box = root.querySelector('#chstop');
      box.innerHTML = r.length ? '<div class="stop">Stop and get an instructor before going on: ' + esc(r.join(', ')) + '.</div>' : '';
    }
    root.querySelectorAll('[data-g]').forEach(function (g) {
      var key = g.dataset.g, def = GROUPS[key];
      g.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var o = b.dataset.o;
          if (def.multi) {
            var a = (d[key] || []).slice(), i = a.indexOf(o);
            if (i >= 0) a.splice(i, 1); else { a.push(o); if (def.none) a = o === def.none ? [o] : a.filter(function (x) { return x !== def.none; }); }
            d[key] = a;
          } else d[key] = d[key] === o ? null : o;
          g.querySelectorAll('button').forEach(function (x) { var on = def.multi ? d[key].indexOf(x.dataset.o) >= 0 : d[key] === x.dataset.o; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
          stop();
        };
      });
    });
    root.querySelectorAll('[data-f]').forEach(function (el) {
      el.oninput = function () {
        d[el.dataset.f] = el.value;
        if (el.dataset.f === 'applied' || el.dataset.f === 'rinsed') { var m = mins(d.applied, d.rinsed); d.minutes = m; root.querySelector('#chmin').textContent = m != null ? m + ' min' : ''; }
      };
    });
    stop();
  }
  function pastLine(p) {
    if (!p) return '';
    var x = p.data || {};
    return '<b>Last ' + esc(String(p.service || 'chemical service').toLowerCase()) + ' · ' + esc(md(p.at)) + '</b><br>' +
      esc([x.product, x.strength, x.developer].filter(Boolean).join(', ')) + (x.minutes ? ' · ' + esc(x.minutes) + ' min' : '') + (x.results ? ' · ' + esc(x.results) + ' results' : '') +
      (p.student_name ? '<br>by ' + esc(p.student_name) + (p.approved_by_name ? ', approved by ' + esc(p.approved_by_name) : '') : '');
  }

  // Student (or front desk) fills in the card for a ticket. done(card) after saving.
  async function fill(sb, ticketId, done) {
    addCss();
    var r = await sb.rpc('va_chem_card_get', { p_ticket: ticketId });
    if (r.error) { VA.toast(VA.errText(r.error), true); return; }
    var g = r.data, card = g.card, past = g.past || [];
    var d = card ? JSON.parse(JSON.stringify(card.data || {})) : prefill(past, g.ticket.service);
    ['hist6', 'away', 'hair'].forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; });
    var m = VA.modal('<h2 style="margin:0">Record card · ' + esc(g.ticket.service || 'Chemical service') + '</h2><div class="muted" style="font-size:14px;margin-top:-6px">' + esc(g.ticket.client_name) + (g.ticket.student_name ? ' · ' + esc(g.ticket.student_name) : '') + '</div>' +
      formHtml(d, { backNote: card && card.status === 'sent_back' ? card.sent_back_note : null, pastLine: pastLine(past[0]), hasPast: past.length > 0 }) +
      '<div class="row"><button class="btn secondary" id="chsv" type="button">Save for later</button><button class="btn" id="chgo" type="button">Send to instructor</button></div>');
    m.el.style.maxWidth = '560px';
    bindForm(m.el, d);
    async function save(submit) {
      var e = m.el.querySelector('#che'); e.hidden = true;
      d.minutes = mins(d.applied, d.rinsed);
      m.el.querySelectorAll('.row .btn').forEach(function (b) { b.disabled = true; });
      var x = await sb.rpc('va_chem_card_save', { p_ticket: ticketId, p_data: d, p_submit: submit });
      m.el.querySelectorAll('.row .btn').forEach(function (b) { b.disabled = false; });
      if (x.error) { e.textContent = VA.errText(x.error); e.hidden = false; e.scrollIntoView({ block: 'center' }); return; }
      m.close(); VA.toast(submit ? 'Sent to your instructor' : 'Saved'); if (done) done(x.data);
    }
    m.el.querySelector('#chsv').onclick = function () { save(false); };
    m.el.querySelector('#chgo').onclick = function () { save(true); };
  }

  function rows(k) {
    var d = k.data || {}, m = d.minutes != null && d.minutes !== '' ? d.minutes : mins(d.applied, d.rinsed), out = [];
    var add = function (a, b) { if (b) out.push([a, b]); };
    add('Client', esc(k.client_name) + (k.client_phone ? ' · ' + esc(k.client_phone) : ''));
    add('Date / service', esc(md(k.created_at)) + ' · ' + esc(k.service));
    add('Chemical history', esc([list(d.hist6) ? list(d.hist6) + ' in the last 6 months' : '', list(d.away) ? 'At home / elsewhere: ' + list(d.away) : '', d.last_date ? 'last ' + md(d.last_date) + (d.last_what ? ' (' + d.last_what + ')' : '') : ''].filter(Boolean).join(' · ')) || '—');
    add('Hair / scalp before', esc([list(d.hair), d.elasticity ? 'elasticity ' + d.elasticity.toLowerCase() : '', d.scalp ? 'scalp ' + d.scalp.toLowerCase() : ''].filter(Boolean).join(' · ')) || '—');
    add('Strand / patch test', esc((d.strand || '—') + ' · ' + (d.patch || '—')));
    add('Product / strength', esc([d.product, d.strength, d.developer].filter(Boolean).join(' · ')) || '—');
    if (d.formula) add('Formula', esc(d.formula));
    add('Processing', d.applied ? esc('Applied ' + t12(d.applied) + (d.rinsed ? ' · rinsed ' + t12(d.rinsed) : '') + (m != null ? ' · ' + m + ' minutes' : '')) : '—');
    add('Results / home care', esc([d.results, d.notes].filter(Boolean).join(' · ')) || '—');
    add('Student', esc(k.student_name || '') + (k.student_code ? ' (' + esc(k.student_code) + ')' : ''));
    if (k.approved_by_name) add('Approved by', esc(k.approved_by_name) + ' · ' + esc(new Date(k.approved_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })));
    return out;
  }
  function viewHtml(k) {
    var stopR = stopReasons(k.data || {});
    return '<div class="chv">' + rows(k).map(function (r) { return '<span>' + r[0] + '</span><b>' + r[1] + '</b>'; }).join('') + '</div>' +
      (stopR.length ? '<div class="chm"><div class="stop" style="margin-top:12px">Flagged: ' + esc(stopR.join(', ')) + '.</div></div>' : '') +
      ((k.edits || []).length ? '<div style="margin-top:12px;font-size:13px;color:var(--muted,#6B7489);line-height:1.6"><b style="color:#14213D">Corrections</b><br>' + k.edits.map(function (x) { return esc(new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' · ' + esc(x.by || '') + ': ' + esc(x.reason || ''); }).join('<br>') + '</div>' : '');
  }
  function print(k) {
    var w = window.open('', '_blank'); if (!w) { VA.toast('Allow pop-ups to print the card.', true); return; }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Chemical Service Record · ' + esc(k.client_name) + '</title><style>body{font-family:Inter,Arial,sans-serif;color:#222;margin:36px;font-size:12.5px}h1{font-size:18px;margin:2px 0 0;color:#14213D}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #14213D;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin-top:14px}td{border:1px solid #CCD2DC;padding:7px 9px;vertical-align:top}td.k{width:180px;background:#F5F6F8;font-weight:600}</style></head><body>' +
      '<div class="top"><div><div style="font-weight:700">' + esc(k.school_name || '') + '</div><h1>Chemical Service Record</h1></div><div>Printed ' + new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + '</div></div>' +
      '<table>' + rows(k).map(function (r) { return '<tr><td class="k">' + r[0] + '</td><td>' + r[1] + '</td></tr>'; }).join('') + '</table>' +
      (k.status !== 'approved' ? '<p style="margin-top:12px;color:#8A5A10"><b>Not approved yet.</b></p>' : '') +
      ((k.edits || []).length ? '<p style="margin-top:12px;color:#555">Corrected: ' + k.edits.map(function (x) { return esc(new Date(x.at).toLocaleDateString('en-US')) + ' by ' + esc(x.by || '') + ' (' + esc(x.reason || '') + ')'; }).join('; ') + '</p>' : '') +
      '<script>window.onload=function(){window.print()}<\/script></body></html>');
    w.document.close();
  }

  // Read-only card with the actions this login is allowed (approve, send back, correct, print)
  async function view(sb, cardId, opts) {
    addCss(); opts = opts || {};
    var r = await sb.rpc('va_chem_card', { p_card: cardId });
    if (r.error) { VA.toast(VA.errText(r.error), true); return; }
    var k = r.data;
    var m = VA.modal('<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><h2 style="margin:0">' + esc(k.client_name) + ' · ' + esc(k.service) + '</h2><div class="muted" style="font-size:13.5px;margin-top:2px">Chemical service record</div></div>' + statusTag(k.status) + '</div>' +
      (k.status === 'sent_back' && k.sent_back_note ? '<div class="chm"><div class="back"><b>Sent back:</b> ' + esc(k.sent_back_note) + '</div></div>' : '') +
      viewHtml(k) +
      (opts.canReview && k.status === 'waiting' ? '<div class="field" id="chbn" hidden><label for="chnote">What should the student fix?</label><input id="chnote" placeholder="For example: add the developer volume"></div>' : '') +
      '<div class="error-box" id="che" hidden></div>' +
      '<div class="row" style="flex-wrap:wrap">' + '<button class="btn secondary" id="chx" type="button">Close</button>' + (k.status !== 'draft' ? '<button class="btn secondary" id="chp" type="button">Print</button>' : '') +
      (opts.canReview && k.status === 'approved' ? '<button class="btn secondary" id="chc" type="button">Correct</button>' : '') +
      (opts.canReview && k.status === 'waiting' ? '<button class="btn secondary" id="chb" type="button">Send back with a note</button><button class="btn" id="cha" type="button">Approve</button>' : '') + '</div>');
    m.el.style.maxWidth = '640px';
    m.el.querySelector('#chx').onclick = m.close;
    var p = m.el.querySelector('#chp'); if (p) p.onclick = function () { print(k); };
    async function review(ok) {
      var e = m.el.querySelector('#che'); e.hidden = true;
      var x = await sb.rpc('va_chem_card_review', { p_card: k.id, p_approve: ok, p_note: ok ? null : m.el.querySelector('#chnote').value });
      if (x.error) { e.textContent = VA.errText(x.error); e.hidden = false; return; }
      m.close(); VA.toast(ok ? 'Record card approved' : 'Sent back to ' + (k.student_name || 'the student').split(' ')[0]); if (opts.changed) opts.changed();
    }
    var a = m.el.querySelector('#cha'); if (a) a.onclick = function () { review(true); };
    var b = m.el.querySelector('#chb');
    if (b) b.onclick = function () { var f = m.el.querySelector('#chbn'); if (f.hidden) { f.hidden = false; b.textContent = 'Send back'; m.el.querySelector('#chnote').focus(); return; } review(false); };
    var c = m.el.querySelector('#chc'); if (c) c.onclick = function () { m.close(); correct(sb, k, opts.changed); };
  }
  function correct(sb, k, changed) {
    addCss();
    var d = JSON.parse(JSON.stringify(k.data || {}));
    ['hist6', 'away', 'hair'].forEach(function (x) { if (!Array.isArray(d[x])) d[x] = []; });
    var m = VA.modal('<h2 style="margin:0">Correct the record card</h2><div class="muted" style="font-size:14px;margin-top:-6px">' + esc(k.client_name) + ' · ' + esc(k.service) + ' · ' + esc(md(k.created_at)) + '. What it said before is kept on the card.</div>' +
      formHtml(d, { reason: true }) + '<div class="row"><button class="btn secondary" id="chx" type="button">Cancel</button><button class="btn" id="chs" type="button">Save correction</button></div>');
    m.el.style.maxWidth = '560px';
    bindForm(m.el, d);
    m.el.querySelector('#chx').onclick = m.close;
    m.el.querySelector('#chs').onclick = async function () {
      var e = m.el.querySelector('#che'); e.hidden = true; d.minutes = mins(d.applied, d.rinsed);
      var x = await sb.rpc('va_chem_card_correct', { p_card: k.id, p_data: d, p_reason: m.el.querySelector('#chrs').value });
      if (x.error) { e.textContent = VA.errText(x.error); e.hidden = false; return; }
      m.close(); VA.toast('Correction saved'); if (changed) changed();
    };
  }

  window.VAChem = { fill: fill, view: view, statusTag: statusTag, pastLine: pastLine, md: md, addCss: addCss };
})();
