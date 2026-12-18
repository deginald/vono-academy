/* Vono Academy: consent forms. Signature pad, the settings editor, the signing pop-up at the desk,
   "Sign on a phone" (QR code), and the client's signed forms. Used by director.html and consent.html. */
(function () {
  'use strict';
  var QR_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
  var MONTHS = [[0, 'Every visit'], [1, '1 month'], [3, '3 months'], [6, '6 months'], [12, '12 months'], [24, '2 years']];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtD(iso) { return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }

  // ---------- Signature pad (finger, pen or mouse) ----------
  function pad(canvas) {
    var ctx = canvas.getContext('2d'), drawing = false, strokes = 0, last = null;
    function size() {
      var r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#14213D';
      strokes = 0;
    }
    function pt(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', function (e) { drawing = true; last = pt(e); canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#14213D'; ctx.fill(); strokes++; e.preventDefault(); });
    canvas.addEventListener('pointermove', function (e) { if (!drawing) return; var p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; strokes++; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { canvas.addEventListener(ev, function () { drawing = false; }); });
    size();
    return {
      isEmpty: function () { return strokes < 4; },
      clear: function () { ctx.clearRect(0, 0, canvas.width, canvas.height); strokes = 0; },
      toDataURL: function () {
        // shrink to a sensible size before saving
        var w = Math.min(canvas.width, 900), h = Math.round(canvas.height * w / canvas.width);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0, w, h);
        return c.toDataURL('image/png');
      },
      resize: size
    };
  }

  // The form body: wording, questions, signature box, typed-name backup. Returns {html, bind(root) -> reader}
  function formParts(form, clientName, idp) {
    idp = idp || 'cf';
    var qs = (form.questions || []).map(function (q) {
      if (q.type === 'yesno') return '<div class="cfq yn"><span>' + esc(q.label) + '</span><span class="cfyn" role="radiogroup" aria-label="' + esc(q.label) + '">' +
        '<button type="button" class="btn secondary small" data-q="' + esc(q.id) + '" data-a="Yes">Yes</button><button type="button" class="btn secondary small" data-q="' + esc(q.id) + '" data-a="No">No</button></span></div>';
      return '<div class="field cfq"><label for="' + idp + '_' + esc(q.id) + '">' + esc(q.label) + '</label><input id="' + idp + '_' + esc(q.id) + '" data-qt="' + esc(q.id) + '" maxlength="500"></div>';
    }).join('');
    var html = '<div class="cfbody">' + esc(form.body).replace(/\n/g, '<br>') + '</div>' + qs +
      '<div class="cfsigwrap" id="' + idp + '_sw"><div class="label-caps">Sign here</div><canvas class="cfsig" id="' + idp + '_sig" aria-label="Signature box. Sign with a finger, pen or mouse."></canvas>' +
      '<div class="cfsigrow"><span class="d">' + esc(clientName || '') + ' · ' + esc(fmtD(new Date().toISOString())) + '</span><button type="button" class="lnk" id="' + idp + '_clr">Clear</button></div></div>' +
      '<div class="cftyped" id="' + idp + '_tw" hidden><div class="field"><label for="' + idp + '_typed">Type your full name</label><input id="' + idp + '_typed" autocomplete="off"></div>' +
      '<label class="cfagree"><input type="checkbox" id="' + idp + '_agree"> I agree to the form above</label></div>' +
      '<button type="button" class="lnk" id="' + idp + '_sw2">Can’t sign on the screen? Type the name instead</button>';
    function bind(root) {
      var ans = {}, typed = false;
      var p = pad(root.querySelector('#' + idp + '_sig'));
      root.querySelector('#' + idp + '_clr').onclick = function () { p.clear(); };
      root.querySelectorAll('[data-q]').forEach(function (b) {
        b.onclick = function () {
          ans[b.dataset.q] = b.dataset.a;
          root.querySelectorAll('[data-q="' + b.dataset.q + '"]').forEach(function (o) { o.classList.toggle('picked', o === b); o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        };
      });
      root.querySelector('#' + idp + '_sw2').onclick = function () {
        typed = !typed;
        root.querySelector('#' + idp + '_sw').hidden = typed; root.querySelector('#' + idp + '_tw').hidden = !typed;
        this.textContent = typed ? 'Sign on the screen instead' : 'Can’t sign on the screen? Type the name instead';
        if (!typed) setTimeout(p.resize, 0);
      };
      return function read() {
        var out = { answers: {}, signature: null, typed: null };
        for (var i = 0; i < (form.questions || []).length; i++) {
          var q = form.questions[i];
          if (q.type === 'yesno') { if (!ans[q.id]) return { error: 'Answer: ' + q.label }; out.answers[q.id] = ans[q.id]; }
          else { var el = root.querySelector('[data-qt="' + q.id + '"]'); out.answers[q.id] = el ? el.value.trim() : ''; }
        }
        if (typed) {
          var t = root.querySelector('#' + idp + '_typed').value.trim();
          if (!t) return { error: 'Type the full name to sign.' };
          if (!root.querySelector('#' + idp + '_agree').checked) return { error: 'Check “I agree” to sign.' };
          out.typed = t;
        } else {
          if (p.isEmpty()) return { error: 'Sign in the box first.' };
          out.signature = p.toDataURL();
        }
        return out;
      };
    }
    return { html: html, bind: bind };
  }

  function loadQR() {
    if (window.qrcode) return Promise.resolve();
    return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = QR_URL; s.onload = ok; s.onerror = function () { bad(new Error('Couldn’t load the QR code maker. Check the internet connection.')); }; document.head.appendChild(s); });
  }

  // ---------- Signing at the desk ----------
  // ticket: {id, client_name}; forms: [{id, name}] still needed. env: {sb, toast, errText, onDone}
  async function sign(env, ticket, needed) {
    var all = (await env.sb.rpc('va_consent_forms_get')).data || [];
    var queue = needed.map(function (n) { return all.find(function (f) { return f.id === n.id; }); }).filter(Boolean);
    var done = 0;
    function next() {
      var form = queue.shift();
      if (!form) { if (env.onDone) env.onDone(done); return; }
      var parts = formParts(form, ticket.client_name, 'cs');
      var m = VA.modal('<div class="cfhead"><h2 style="margin:0">' + esc(form.name) + '</h2><span class="d">' + esc(ticket.client_name) + (queue.length ? ' · ' + (queue.length + 1) + ' forms to sign' : '') + '</span></div>' +
        '<div class="cfmain">' + parts.html + '</div>' +
        '<div class="cfphone" id="csph"><button type="button" class="btn secondary" id="csqr">Sign on a phone instead</button><span class="d">Shows a code the client scans to sign on their own phone.</span></div>' +
        '<div class="error-box" id="cserr" hidden></div>' +
        '<div class="row"><button class="btn secondary" id="cslater" type="button">Later</button><button class="btn" id="csok" type="button">Done</button></div>', { locked: true });
      m.el.classList.add('cfmodal');
      var read = parts.bind(m.el), poll = null;
      var err = function (t) { var e = m.el.querySelector('#cserr'); e.hidden = !t; e.textContent = t || ''; };
      var close = function () { if (poll) clearInterval(poll); m.close(); };
      m.el.querySelector('#cslater').onclick = function () { close(); if (env.onDone) env.onDone(done); };
      m.el.querySelector('#csok').onclick = async function () {
        var r = read(); if (r.error) return err(r.error);
        this.disabled = true;
        var x = await env.sb.rpc('va_consent_sign', { p_ticket: ticket.id, p_form: form.id, p_answers: r.answers, p_signature: r.signature, p_typed: r.typed });
        if (x.error) { this.disabled = false; return err(env.errText(x.error)); }
        done++; close(); env.toast('Consent signed'); next();
      };
      m.el.querySelector('#csqr').onclick = async function () {
        var b = this; b.disabled = true; err('');
        try {
          await loadQR();
          var x = await env.sb.rpc('va_consent_request', { p_ticket: ticket.id, p_form: form.id });
          if (x.error) throw x.error;
          var url = new URL('consent.html?t=' + x.data, location.href).href;
          var qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
          m.el.querySelector('.cfmain').innerHTML = '<div class="cfqr">' + qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }) +
            '<div><b>Have the client scan this with their phone camera.</b><div class="d">They read the form and sign on their phone. This closes by itself when they’re done. The code works for 30 minutes.</div>' +
            '<div class="d" style="margin-top:8px;word-break:break-all">' + esc(url) + '</div></div></div>';
          m.el.querySelector('#csph').hidden = true; m.el.querySelector('#csok').hidden = true;
          m.el.querySelector('#cslater').textContent = 'Close';
          poll = setInterval(async function () {
            var y = await env.sb.rpc('va_consent_request_done', { p_token: x.data });
            if (y.data === true) { done++; close(); env.toast(form.name + ' signed on their phone'); next(); }
          }, 3000);
        } catch (e) { b.disabled = false; err(env.errText(e)); }
      };
    }
    next();
  }

  // ---------- Settings → Clinic → Consent forms ----------
  async function settings(env) {
    var box = document.getElementById('consentset'); if (!box) return;
    var a = await env.sb.rpc('va_consent_forms_get'), b = await env.sb.rpc('va_clinic_settings');
    if (a.error || b.error) { box.innerHTML = '<h2 style="margin:0">Consent forms</h2><div class="error-box">' + esc(env.errText(a.error || b.error)) + '</div>'; return; }
    var forms = a.data.map(function (f) { return JSON.parse(JSON.stringify(f)); }), menu = b.data.menu || [];
    function draw() {
      box.innerHTML = '<div class="head" style="margin:0"><div><h2 style="margin:0">Consent forms</h2><div class="muted" style="font-size:14px">For services that need a signature, like color, relaxers or perms. Clients sign at check-in.</div></div>' +
        '<button class="btn secondary small" id="cfadd" type="button">+ Add a form</button></div>' +
        (forms.length ? forms.map(function (f, i) {
          return '<div class="cfedit" data-i="' + i + '"><div class="row"><div class="field"><label for="cfn' + i + '">Form name</label><input id="cfn' + i + '" data-k="name" value="' + esc(f.name) + '" placeholder="For example: Chemical services consent"></div>' +
            '<div class="field" style="max-width:200px"><label for="cfm' + i + '">Good for</label><select id="cfm' + i + '" data-k="months">' + MONTHS.map(function (o) { return '<option value="' + o[0] + '"' + (Number(f.months) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div>' +
            '<div class="field"><label for="cfb' + i + '">Wording</label><textarea id="cfb' + i + '" data-k="body" rows="5" placeholder="I understand my service is performed by a student under instructor supervision…">' + esc(f.body) + '</textarea></div>' +
            '<div class="label-caps">Services that need it</div><div class="cfsvcs">' + (menu.length ? menu.map(function (s) { var on = (f.service_ids || []).indexOf(s.id) !== -1; return '<label class="svcchip' + (on ? ' on' : '') + '"><input type="checkbox" data-svc="' + s.id + '"' + (on ? ' checked' : '') + '> ' + esc(s.name) + '</label>'; }).join('') : '<span class="muted">Add your services first (above).</span>') + '</div>' +
            '<div class="label-caps">Extra questions</div><div class="cfqs">' + (f.questions || []).map(function (q, j) {
              return '<div class="row cfqrow"><input data-ql="' + j + '" value="' + esc(q.label) + '" placeholder="Question" aria-label="Question ' + (j + 1) + '"><select data-qy="' + j + '" aria-label="Answer type"><option value="text"' + (q.type !== 'yesno' ? ' selected' : '') + '>Short answer</option><option value="yesno"' + (q.type === 'yesno' ? ' selected' : '') + '>Yes / No</option></select><button type="button" class="lnk" data-qd="' + j + '">Remove</button></div>';
            }).join('') + '<button type="button" class="btn secondary small" data-qa="1" style="align-self:flex-start">+ Add a question</button></div>' +
            '<label class="cfagree"><input type="checkbox" data-k="copy_to_notes"' + (f.copy_to_notes !== false ? ' checked' : '') + '> Copy answers into the client’s Notes (so every student sees them)</label>' +
            '<button type="button" class="lnk" data-del="1" style="color:var(--red);align-self:flex-start">Remove this form</button></div>';
        }).join('') : '<div class="muted">No consent forms yet.</div>') +
        '<div class="error-box" id="cferr" hidden></div><div><button class="btn" id="cfsave" type="button">Save consent forms</button></div>';
      box.querySelector('#cfadd').onclick = function () { pull(); forms.push({ name: 'Chemical services consent', body: '', months: 12, questions: [], copy_to_notes: true, service_ids: [] }); draw(); };
      box.querySelectorAll('.cfedit').forEach(function (ed) {
        var i = +ed.dataset.i;
        ed.querySelector('[data-qa]').onclick = function () { pull(); forms[i].questions.push({ id: '', label: '', type: 'text' }); draw(); };
        ed.querySelectorAll('[data-qd]').forEach(function (x) { x.onclick = function () { pull(); forms[i].questions.splice(+x.dataset.qd, 1); draw(); }; });
        ed.querySelector('[data-del]').onclick = function () { if (!confirm('Remove “' + (forms[i].name || 'this form') + '”? Forms already signed are kept.')) return; pull(); forms.splice(i, 1); draw(); };
        ed.querySelectorAll('[data-svc]').forEach(function (x) { x.onchange = function () { x.parentNode.classList.toggle('on', x.checked); }; });
      });
      box.querySelector('#cfsave').onclick = async function () {
        pull(); var btn = this, e = box.querySelector('#cferr'); btn.disabled = true;
        var x = await env.sb.rpc('va_consent_forms_save', { p_forms: forms });
        btn.disabled = false;
        if (x.error) { e.hidden = false; e.textContent = env.errText(x.error); return; }
        e.hidden = true; env.toast('Consent forms saved'); settings(env);
      };
    }
    function pull() {
      box.querySelectorAll('.cfedit').forEach(function (ed) {
        var f = forms[+ed.dataset.i];
        f.name = ed.querySelector('[data-k=name]').value.trim(); f.body = ed.querySelector('[data-k=body]').value;
        f.months = +ed.querySelector('[data-k=months]').value; f.copy_to_notes = ed.querySelector('[data-k=copy_to_notes]').checked;
        f.service_ids = Array.prototype.map.call(ed.querySelectorAll('[data-svc]:checked'), function (x) { return x.dataset.svc; });
        f.questions = (f.questions || []).map(function (q, j) { return { id: q.id, label: ed.querySelector('[data-ql="' + j + '"]').value.trim(), type: ed.querySelector('[data-qy="' + j + '"]').value }; });
      });
    }
    draw();
  }

  // ---------- Client page: signed forms ----------
  async function clientList(env, clientId, box) {
    if (!box) return;
    var r = await env.sb.rpc('va_client_consents', { p_client: clientId });
    if (r.error) { box.innerHTML = '<div class="error-box">' + esc(env.errText(r.error)) + '</div>'; return; }
    if (!r.data.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="label-caps" style="margin-top:6px">Signed forms</div>' + r.data.map(function (c, i) {
      return '<div class="cfrow"><span><b>' + esc(c.form_name) + '</b> <span class="d">· signed ' + esc(fmtD(c.signed_at)) + (c.method === 'phone' ? ' on their phone' : c.method === 'typed' ? ' by typed name' : '') + '</span>' +
        (c.expired ? ' <span class="chip">Expired</span>' : c.expires_at ? ' <span class="d">· good until ' + esc(fmtD(c.expires_at)) + '</span>' : ' <span class="d">· that visit only</span>') + '</span>' +
        '<button type="button" class="lnk" data-cfv="' + i + '">View / print</button></div>';
    }).join('');
    box.querySelectorAll('[data-cfv]').forEach(function (b) { b.onclick = function () { printOne(r.data[+b.dataset.cfv], env.schoolName); }; });
  }
  function printOne(c, school) {
    var w = window.open('', '_blank'); if (!w) { VA.toast('Allow pop-ups to view the form', true); return; }
    w.document.write('<!doctype html><title>' + esc(c.form_name) + '</title><style>body{font:14px/1.5 Inter,Arial,sans-serif;color:#14213D;max-width:720px;margin:32px auto;padding:0 16px}h1{font-size:20px;margin:0}.d{color:#666;font-size:12px}.sig{border-bottom:1px solid #999;max-width:420px}img{max-width:420px;display:block}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ddd;padding:5px 4px;vertical-align:top}</style>' +
      '<div class="d">' + esc(school || '') + '</div><h1>' + esc(c.form_name) + '</h1><p>' + esc(c.body).replace(/\n/g, '<br>') + '</p>' +
      (c.answers.length ? '<table>' + c.answers.map(function (a) { return '<tr><td>' + esc(a.label) + '</td><td><b>' + esc(a.answer || '—') + '</b></td></tr>'; }).join('') + '</table>' : '') +
      '<p style="margin-top:24px">Client: <b>' + esc(c.client_name || '') + '</b></p>' +
      (c.signature ? '<div class="sig"><img src="' + c.signature + '" alt="Signature"></div>' : '<p>Signed by typing: <b>' + esc(c.typed_name || '') + '</b> (agreed)</p>') +
      '<p class="d">Signed ' + esc(new Date(c.signed_at).toLocaleString('en-US')) + (c.method === 'phone' ? ' on the client’s phone' : '') + ' · Collected by ' + esc(c.collected_by_name || '') + (c.expires_at ? ' · Good until ' + esc(fmtD(c.expires_at)) : ' · That visit only') + '</p>' +
      '<script>window.onload=function(){window.print()}<\/script>');
    w.document.close();
  }

  window.VAConsent = { pad: pad, formParts: formParts, sign: sign, settings: settings, clientList: clientList };
})();
