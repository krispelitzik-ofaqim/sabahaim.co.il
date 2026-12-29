/* (owner, 29.12.2026) the shipping flow on the orders page, for rounds of 300 books.
   1. on every order: one big button, "סריקת מדבקת דואר" — the phone camera reads the Israel Post barcode (RR…IL) and the
      number is saved on that order, which becomes "נשלח" (and the customer gets the "sent" WhatsApp if that switch is on);
   2. on every order: a timeline of what happened and which messages went out;
   3. at the top: the automatic messages, one switch each, with the exact text and a test to the owner's own phone.
   The camera reading runs in the phone (ZXing); the picture never leaves it. Uses the page's TOKEN, ORDERS, api, esc, paint. */
(function () {
  'use strict';
  /* (owner, 29.12.2026) only two messages: a check after 6 working days, and a second after 12 if still not collected.
     The other messages still exist on the server, switched off, and are not shown. */
  var KEYS = [['check', 'בדיקה אחרי 6 ימי עסקים', 'רק אם החבילה עוד לא נאספה · כולל חבילות שכבר ממתינות'],
    ['check2', 'תזכורת אחרי 12 ימי עסקים', 'רק אם החבילה עדיין לא נאספה אחרי ההודעה הראשונה']];
  var FLOW = { auto: {}, texts: {}, tracker: false };
  var d = function (iso) { if (!iso) return ''; var t = new Date(iso); return t.getDate() + '.' + (t.getMonth() + 1) + ' ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
  var sentMsg = function (o, k) { var x = (o.log || []).filter(function (l) { return l.k === k && l.ok; })[0]; return x ? x.at : null; };

  /* the row on each order */
  window.flowRow = function (o) {
    var steps = [['התקבלה', o.at, sentMsg(o, 'recv')], ['נשלחה', o.sentAt || (o.tracking && o.status !== 'new' && o.status !== 'packed' ? 'x' : ''), sentMsg(o, 'sent')],
      ['בנקודת איסוף', o.pickupAt, sentMsg(o, 'pickup') || sentMsg(o, 'remind')], ['נאספה', o.doneAt || (o.status === 'done' ? 'x' : ''), sentMsg(o, 'done')]];
    return '<div class="flRow">' +
      '<button type="button" class="flScan" onclick="flowScan(event,\'' + esc(o.id) + '\')">📷 ' + (o.tracking ? 'סריקה מחדש · ' + esc(o.tracking) : 'סריקת מדבקת דואר') + '</button>' +
      '<div class="flLine">' + steps.map(function (s, i) {
        /* each step in its status colour (as the row stripe); the step the parcel is at now is filled, earlier ones are pale */
        var cur = s[1] && !(steps[i + 1] && steps[i + 1][1]);
        return '<span class="flSt' + (s[1] ? ' on c' + i : '') + (cur ? ' cur' : '') + '"><b>' + (s[1] ? '✓ ' : '') + s[0] + '</b>' + (s[1] && s[1] !== 'x' ? '<i>' + d(s[1]) + '</i>' : '') + (s[2] ? '<i class="flWa">וואטסאפ נשלח</i>' : '') + '</span>';
      }).join('<span class="flAr">←</span>') + '</div>' +
      (o.returning ? '<div class="flEv"><b>↩️ החבילה לא נאספה והדואר מחזיר אותה אלינו</b></div>' : '') +
      (o.trackEvent ? '<div class="flEv">מעקב הדואר: ' + esc(o.trackEvent) + '</div>' : '') +
      (o.stuck ? '<div class="flStuck">⚠️ הוכרז כתקוע או אבוד ב־' + d(o.stuck) + '</div>' : '') +
      '<div class="flBtns">' + (o.tracking ? '<button type="button" class="flStk" onclick="flowStuck(event,\'' + esc(o.id) + '\')">' + (o.stuck ? 'פנייה לדואר' : '⚠️ המשלוח נתקע או אבד') + '</button>' : '') +
      (o.stuck ? '<button type="button" class="flStk off" onclick="flowUnstuck(event,\'' + esc(o.id) + '\')">החבילה נמצאה</button>' : '') + '</div>' +
      (o.tracking ? '<a class="flLink" target="_blank" rel="noopener" onclick="event.stopPropagation()" href="https://mypost.israelpost.co.il/itemtrace?itemcode=' + encodeURIComponent(o.tracking) + '">מעקב באתר הדואר ↗</a>' : '') +
      '</div>';
  };

  /* (owner, 29.12.2026) a parcel that stopped moving: mark it stuck, and get the inquiry to Israel Post ready to paste */
  function inquiry(o) {
    var sent = o.sentAt ? new Date(o.sentAt).toLocaleDateString('he-IL') : '';
    return 'שלום רב,\n\nאבקש לברר מה מצב החבילה שמספרה ' + o.tracking + (sent ? ', שנשלחה ב־' + sent : '') + ' מאופקים' +
      ' אל ' + (o.name || '') + (o.address ? ', ' + o.address : '') + '.\n' +
      'לפי המעקב באתר החבילה לא מתקדמת' + (o.trackEvent ? ' (העדכון האחרון: ' + o.trackEvent + ')' : '') + ', והנמען עדיין לא קיבל אותה.\n' +
      'אודה אם תבדקו היכן החבילה נמצאת ותעדכנו אותי.\n\nבתודה,\nTAKTIKA הוצאה לאור\nת.ד. 712, אופקים';
  }
  window.flowStuck = function (ev, id) {
    ev.stopPropagation();
    var o = ORDERS.find(function (x) { return x.id === id; }); if (!o) return;
    if (!o.stuck) { o.stuck = new Date().toISOString(); api('/api/orders/update', { id: o.id, stuck: o.stuck }); paint(); }
    var t = inquiry(o), ov = document.createElement('div'); ov.id = 'flCam';
    ov.innerHTML = '<div class="flBox"><div class="flWho">פנייה לדואר ישראל · #' + (o.no || '') + ' · ' + esc(o.name) + '</div>' +
      '<textarea id="flInq" style="width:100%;min-height:230px;font:inherit;font-size:14px;padding:10px;border:1px solid #D1D5DB;border-radius:10px">' + esc(t) + '</textarea>' +
      '<div class="flMan" style="margin-top:8px"><button type="button" id="flCopy" style="flex:1">העתקה</button>' +
      '<a target="_blank" rel="noopener" href="https://services.israelpost.co.il/postquestion.nsf/apim?openform" style="flex:1;text-align:center;padding:10px;border-radius:10px;background:#1F2937;color:#fff;text-decoration:none;font-weight:700">לטופס הפניות של הדואר</a></div>' +
      '<button type="button" class="flX" id="flX">סגירה</button></div>';
    document.body.appendChild(ov);
    document.getElementById('flX').onclick = function () { ov.remove(); };
    document.getElementById('flCopy').onclick = function () { var b = this, v = document.getElementById('flInq').value;
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { b.textContent = 'הועתק ✓'; }, function () { document.getElementById('flInq').select(); document.execCommand('copy'); b.textContent = 'הועתק ✓'; }); };
  };
  window.flowUnstuck = function (ev, id) {
    ev.stopPropagation();
    var o = ORDERS.find(function (x) { return x.id === id; }); if (!o) return;
    o.stuck = ''; api('/api/orders/update', { id: o.id, stuck: '' }); paint();
  };

  /* (owner, 29.12.2026) a beep when a sticker is read: high = saved, low = something is wrong (iPhone has no vibration on the web) */
  var actx = null;
  /* iPhone mutes web sounds when the side switch is on silent; "playback" makes the beep sound anyway (Safari 17+) */
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  function beep(ok) {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume && actx.resume();
      var o = actx.createOscillator(), g = actx.createGain(); o.connect(g); g.connect(actx.destination);
      o.frequency.value = ok ? 1760 : 320; g.gain.setValueAtTime(0.7, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + (ok ? 0.18 : 0.4));
      o.start(); o.stop(actx.currentTime + (ok ? 0.18 : 0.4)); } catch (e) {}
  }

  /* ── the camera ── */
  var reader = null;
  function closeCam() { try { reader && reader.reset(); } catch (e) {} reader = null; var ov = document.getElementById('flCam'); if (ov) ov.remove(); }
  window.flowScan = function (ev, id) {
    ev.stopPropagation();
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
    var o = ORDERS.find(function (x) { return x.id === id; }); if (!o) return;
    var ov = document.createElement('div'); ov.id = 'flCam';
    ov.innerHTML = '<div class="flBox"><div class="flWho">#' + (o.no || '') + ' · ' + esc(o.name) + '</div><video id="flVid" playsinline muted></video>' +
      '<div class="flMsg" id="flMsg">כוונו את המצלמה לברקוד של הדואר</div>' +
      '<div class="flMan"><input id="flIn" dir="ltr" placeholder="או הקלדה: RR123456789IL" autocapitalize="characters"><button type="button" id="flOk">שמירה</button></div>' +
      '<button type="button" class="flX" id="flX">סגירה</button></div>';
    document.body.appendChild(ov);
    document.getElementById('flX').onclick = closeCam;
    var save = function (raw) {
      var n = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      var m = document.getElementById('flMsg'); if (!m) return;
      m.className = 'flMsg'; m.textContent = 'שומר ' + n + '…';
      try { reader && reader.reset(); } catch (e) {}
      api('/api/orders/ship', { id: o.id, tracking: n }).then(function (r) {
        if (!r || !r.success) { beep(false); m.className = 'flMsg bad'; m.textContent = (r && r.error) || 'השמירה נכשלה'; startCam(); return; }
        Object.assign(o, r.order); if (navigator.vibrate) navigator.vibrate(60); beep(true);
        m.className = 'flMsg ok'; m.textContent = '✓ ' + n + (r.tracked ? ' נשמר · ההזמנה סומנה כנארזה, ותעבור ל"נשלחה" לבד כשהדואר יקלוט את החבילה' : ' נשמר · ההזמנה סומנה כנשלחה') + (r.messaged ? ' · הלקוח קיבל וואטסאפ' : '');
        setTimeout(function () { closeCam(); paint(); }, 1300);
      }).catch(function () { m.className = 'flMsg bad'; m.textContent = 'אין חיבור. נסו שוב.'; });
    };
    document.getElementById('flOk').onclick = function () { save(document.getElementById('flIn').value); };
    document.getElementById('flIn').onkeydown = function (e) { if (e.key === 'Enter') save(e.target.value); };
    function startCam() {
      if (!window.ZXing) { document.getElementById('flMsg').textContent = 'הסורק לא נטען. אפשר להקליד את המספר.'; return; }
      var hints = new Map(); hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.CODE_128, ZXing.BarcodeFormat.CODE_39]);
      reader = new ZXing.BrowserMultiFormatReader(hints);
      reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, 'flVid', function (res) {
        if (!res) return; var t = String(res.getText()).toUpperCase().replace(/\s/g, '');
        if (/^([A-Z]{2}\d{9}[A-Z]{2}|\d{11}IL|\d{13})$/.test(t)) save(t);
      }).catch(function () { var m = document.getElementById('flMsg'); if (m) m.textContent = 'אין גישה למצלמה. אפשר להקליד את המספר.'; });
    }
    startCam();
  };

  /* ── the automatic messages panel ── */
  function panel() {
    var box = document.getElementById('flPanel');
    if (!box) { box = document.createElement('details'); box.id = 'flPanel';
      var anchor = document.querySelector('.order') ; var host = anchor ? anchor.parentNode : document.body; host.insertBefore(box, host.firstChild); }
    var on = KEYS.filter(function (k) { return FLOW.auto[k[0]]; }).length;
    box.innerHTML = '<summary>📨 הודעות אוטומטיות ללקוח · ' + (on ? on + ' מתוך ' + KEYS.length + ' פעילות' : 'כולן כבויות') + (FLOW.tracker ? '' : ' · מעקב הדואר עוד לא מחובר') + '</summary>' +
      '<p class="flNote">כל הודעה נשלחת פעם אחת בלבד, בימי עסקים בסביבות 10:00 בבוקר, ולא לחבילה שחוזרת אלינו.</p>' +
      KEYS.map(function (k) { return '<div class="flK"><label class="flSw"><input type="checkbox" data-k="' + k[0] + '"' + (FLOW.auto[k[0]] ? ' checked' : '') + '><span></span></label>' +
        '<div class="flKt"><b>' + k[1] + '</b> <i>' + k[2] + '</i><pre>' + esc(FLOW.texts[k[0]] || '') + '</pre></div>' +
        '<button type="button" class="flT" data-t="' + k[0] + '">ניסיון אליי</button></div>'; }).join('');
    box.querySelectorAll('input[data-k]').forEach(function (c) { c.onchange = function () {
      var b = {}; b[c.dataset.k] = c.checked; api('/api/orders/flow', b).then(function (r) { if (r && r.auto) { FLOW.auto = r.auto; panel(); document.getElementById('flPanel').open = true; } }); }; });
    box.querySelectorAll('button[data-t]').forEach(function (b) { b.onclick = function () { b.textContent = 'שולח…';
      api('/api/orders/flow/test', { k: b.dataset.t }).then(function (r) { b.textContent = r && r.success ? 'נשלח אליך ✓' : 'נכשל'; }); }; });
  }
  function load() {
    if (typeof TOKEN === 'undefined' || !TOKEN || !document.querySelector('.order')) return setTimeout(load, 800);
    api('/api/orders/flow').then(function (r) { if (r && r.success) { FLOW = r; panel(); } }).catch(function () {});
  }
  var st = document.createElement('style');
  st.textContent = '.flRow{margin:0 0 12px;padding:10px;border-radius:12px;background:#F7F4EE}' +
    '.flScan{display:block;width:100%;font:inherit;font-size:17px;font-weight:800;padding:14px;border:0;border-radius:12px;background:#1F2937;color:#fff;cursor:pointer}' +
    '.flLine{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px;font-size:13px}.flSt{display:flex;flex-direction:column;padding:4px 10px;border-radius:999px;background:#fff;color:#9CA3AF;border:1px solid #E5E7EB}' +
    '.flSt.on{color:#065F46;border-color:#A7F3D0;background:#ECFDF5}' +
    '.flSt.on.c0{--c:#B8862B}.flSt.on.c1{--c:#16A34A}.flSt.on.c2{--c:#7C3AED}.flSt.on.c3{--c:#065F46}' +
    '.flSt.on{color:var(--c);border-color:color-mix(in srgb,var(--c) 35%,#fff);background:color-mix(in srgb,var(--c) 7%,#fff)}' +
    '.flSt.on.cur{color:#fff;background:var(--c);border-color:var(--c)}.flSt.on.cur .flWa{color:#fff}.flSt i{font-style:normal;font-size:11px}.flSt .flWa{color:#15803D}.flAr{color:#C4C4C4}' +
    '.flStuck{margin-top:8px;font-weight:800;color:#B91C1C}.flBtns{display:flex;gap:8px;margin-top:8px}.flStk{font:inherit;font-size:13.5px;font-weight:700;padding:8px 12px;border-radius:999px;border:1px solid #FCA5A5;background:#FEF2F2;color:#B91C1C;cursor:pointer}.flStk.off{border-color:#D1D5DB;background:#fff;color:#374151}' +
    '.flEv{font-size:12.5px;color:#6B7280;margin-top:6px}.flLink{display:inline-block;margin-top:6px;font-size:13px}' +
    '#flCam{position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:9999;display:flex;align-items:center;justify-content:center;padding:14px}' +
    '.flBox{background:#fff;border-radius:16px;padding:14px;width:100%;max-width:440px}.flWho{font-weight:800;margin-bottom:8px}' +
    '#flVid{width:100%;border-radius:12px;background:#000;aspect-ratio:4/3;object-fit:cover}.flMsg{margin:10px 0;font-weight:700}.flMsg.ok{color:#15803D}.flMsg.bad{color:#B91C1C}' +
    '.flMan{display:flex;gap:8px}.flMan input{flex:1;font:inherit;font-size:16px;padding:10px;border:1px solid #D1D5DB;border-radius:10px}.flMan button,.flX{font:inherit;padding:10px 14px;border-radius:10px;border:1px solid #D1D5DB;background:#fff;cursor:pointer}.flX{width:100%;margin-top:10px}' +
    '#flPanel{margin:0 0 14px;background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:10px 14px}#flPanel summary{cursor:pointer;font-weight:800}' +
    '.flNote{font-size:13px;color:#6B7280}.flK{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #F1F1F1}.flKt{flex:1;min-width:0}.flKt i{font-style:normal;color:#6B7280;font-size:12.5px}' +
    '.flKt pre{white-space:pre-wrap;font:inherit;font-size:13px;background:#F9FAFB;border-radius:8px;padding:8px;margin:6px 0 0}.flT{font:inherit;font-size:12.5px;padding:6px 10px;border-radius:999px;border:1px solid #D1D5DB;background:#fff;cursor:pointer;white-space:nowrap}' +
    '.flSw{position:relative;flex:none;width:44px;height:26px;margin-top:2px}.flSw input{opacity:0;width:0;height:0}.flSw span{position:absolute;inset:0;border-radius:13px;background:#9CA3AF;transition:.2s;cursor:pointer}' +
    '.flSw span:before{content:"";position:absolute;top:3px;inset-inline-start:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:.2s}.flSw input:checked+span{background:#16A34A}.flSw input:checked+span:before{inset-inline-start:21px}';
  document.head.appendChild(st);
  load();
})();
