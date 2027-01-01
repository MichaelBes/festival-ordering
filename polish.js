/* ==========================================================================
   polish.js — small UI helpers shared by every page. Exposes window.Polish.
   No dependencies, no network calls, never touches orders/payments/data.
   Every helper fails safe: if anything here throws, the page's own logic
   still works (pages call helpers as `window.Polish && Polish.x(...)`).
   ========================================================================== */
(function () {
  'use strict';

  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  document.documentElement.classList.add('pl-js');

  /* ---------- tiny helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  /* Flash a class for `ms`, restartable. Every call bumps a per-node version; a timer only removes
     the class if it is still the newest call, so a fast second tap is never cut short by the first
     tap's timer. Reflow between remove and add makes even a same-class re-add restart cleanly. */
  function flashClass(node, add, all, ms) {
    var toks = node.__plTok || (node.__plTok = {});
    var key = all.join(' ');
    var v = toks[key] = (toks[key] || 0) + 1;
    for (var i = 0; i < all.length; i++) node.classList.remove(all[i]);
    void node.offsetWidth; // force reflow so the animation restarts
    node.classList.add(add);
    setTimeout(function () {
      if (toks[key] !== v) return; // a newer call owns the class now
      for (var j = 0; j < all.length; j++) node.classList.remove(all[j]);
    }, ms);
  }

  /* ---------- 7. Toasts (replace alert()) ---------- */
  var toastHost = null;
  var MAX_TOASTS = 3;
  function toast(message, opts) {
    opts = opts || {};
    if (!toastHost) {
      toastHost = el('div', 'pl-toasts');
      toastHost.setAttribute('role', 'status');
      toastHost.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastHost);
    }
    var kind = opts.kind || 'info'; // info | error | success
    var t = el('div', 'pl-toast' + (kind === 'error' ? ' pl-error' : kind === 'success' ? ' pl-success' : ''));
    t.innerHTML = '<span class="pl-toast-dot"></span><span class="pl-toast-msg">' + esc(message) + '</span>';
    if (opts.action) {
      var ab = el('button', 'pl-toast-action'); ab.type = 'button'; ab.textContent = opts.action.label || 'Undo';
      ab.addEventListener('click', function (ev) { ev.stopPropagation(); dismissMe(); try { opts.action.onClick(); } catch (e) {} });
      t.appendChild(ab);
    }
    toastHost.insertBefore(t, toastHost.firstChild); // newest on top
    while (toastHost.children.length > MAX_TOASTS) dismiss(toastHost.lastChild, true);

    var timer = null;
    function dismissMe() { clearTimeout(timer); dismiss(t); }
    if (opts.action) t.classList.add('pl-has-action');
    t.addEventListener('click', dismissMe);
    // Errors that a volunteer must act on stay until tapped (ms: 0 = sticky).
    var ms = opts.ms != null ? opts.ms : (kind === 'error' ? 6000 : 2600);
    if (ms > 0) timer = setTimeout(dismissMe, ms);
    if (kind === 'error') buzz(40);
    return { dismiss: dismissMe };
  }
  function dismiss(t, instant) {
    if (!t || !t.parentNode) return;
    if (instant || reduced) { t.parentNode.removeChild(t); return; }
    t.classList.add('pl-leaving');
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 230);
  }

  /* ---------- 2. Pulse + odometer ---------- */
  function pulse(node) {
    if (!node || reduced) return;
    flashClass(node, 'pl-pulse', ['pl-pulse'], 600);
  }

  function num(s) {
    var n = parseFloat(String(s).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  // Sets el's text to `next`. Only changed DIGITS roll (clipped slot-machine). Everything else is plain
  // text, and the new characters are in normal flow, so the box is already its final width on frame 1.
  // textContent always reads as exactly the new text.
  function odometer(node, next) {
    if (!node) return;
    next = String(next);
    var prev = node.getAttribute('data-pl-v');
    if (prev === next) return;
    node.setAttribute('data-pl-v', next);
    cancelAnimationFrame(node.__plCount || 0);
    if (reduced || prev == null) { node.textContent = next; return; }
    // Counter: the VALUE counts through every step between old and new (cents first,
    // then dimes, dollars, tens... carries propagate naturally), instead of each
    // digit rolling straight to its final value simultaneously.
    var re = /^([^\d-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/;
    var pm = prev.match(re), nm = next.match(re);
    if (!pm || !nm || pm[1] !== nm[1] || pm[3] !== nm[3]) { node.textContent = next; return; }
    var from = parseFloat(pm[2].replace(/,/g, '')), to = parseFloat(nm[2].replace(/,/g, ''));
    if (!isFinite(from) || !isFinite(to) || from === to) { node.textContent = next; return; }
    var dec = (nm[2].split('.')[1] || '').length;
    var comma = nm[2].indexOf(',') >= 0;
    var fmt = function (v) {
      var s = Math.abs(v).toFixed(dec);
      if (comma) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return nm[1] + (v < 0 ? '-' : '') + s + nm[3];
    };
    var t0 = null, DUR = 900;
    var step = function (t) {
      if (node.getAttribute('data-pl-v') !== next) return; // superseded by a newer count
      if (t0 == null) t0 = t;
      var p = Math.min(1, (t - t0) / DUR);
      var e = 1 - Math.pow(1 - p, 3); // ease-out: fast cents, gentle landing
      node.textContent = p >= 1 ? next : fmt(from + (to - from) * e);
      if (p < 1) node.__plCount = requestAnimationFrame(step);
    };
    node.__plCount = requestAnimationFrame(step);
  }

  /* ---------- 8. Collapse-then-remove ---------- */
  function collapseThen(node, fn) {
    if (!node || reduced) { fn(); return; }
    var h = node.offsetHeight;
    node.style.height = h + 'px';
    node.style.minHeight = '0';
    void node.offsetWidth;
    node.classList.add('pl-collapse');
    node.style.height = '0px';
    node.style.paddingTop = '0px';
    node.style.paddingBottom = '0px';
    node.style.borderWidth = '0px';
    var done = false;
    function finish() { if (done) return; done = true; fn(); }
    node.addEventListener('transitionend', function (e) { if (e.propertyName === 'height') finish(); });
    setTimeout(finish, 320); // safety net if transitionend never fires
  }

  /* ---------- 4. Expand the same element (origin-aware modal) ---------- */
  // Call right AFTER the modal backdrop is displayed. `from` is a DOMRect
  // (captured BEFORE anything was hidden) or an element.
  function expandFrom(backdrop, from) {
    if (reduced || !backdrop || !from || !backdrop.animate) return;
    var modal = backdrop.querySelector('.modal');
    if (!modal) return;
    // 1. Stop the CSS pop before anything is measured or painted (it started when display:flex was set).
    modal.style.animation = 'none';
    var a = from.getBoundingClientRect ? from.getBoundingClientRect() : from;
    var b = modal.getBoundingClientRect();              // true final rect: no animation transform in it now
    if (!a.width || !b.width) { modal.style.animation = ''; return; }
    var scale = Math.max(0.94, Math.min(1, a.width / b.width)); // gentle: a big scale jump reads as flicker/distortion
    var dx = ((a.left + a.width / 2) - (b.left + b.width / 2)) * 0.5;
    var dy = ((a.top + a.height / 2) - (b.top + b.height / 2)) * 0.35;
    var start = 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')';
    // 2. Collapsed state goes in as inline style NOW, in this same synchronous block.
    modal.style.transform = start; modal.style.opacity = '1'; // opaque from the first frame: a translucent modal ghosts the menu through it
    // 3. fill:'both' keeps the first keyframe applied until the animation actually starts.
    var anim = modal.animate([
      { transform: start, opacity: 1 },
      { transform: 'none', opacity: 1 }
    ], { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
    var reset = function () {
      modal.style.animation = 'none'; modal.style.transform = ''; modal.style.opacity = ''; // keep 'none': clearing it replays the CSS pl-pop fade = ghost flash
      try { anim.cancel(); } catch (e) {}
    };
    anim.onfinish = reset; anim.oncancel = function () { modal.style.animation = 'none'; modal.style.transform = ''; modal.style.opacity = ''; };
  }
  function rectOf(node) { return node && node.getBoundingClientRect ? node.getBoundingClientRect() : null; }

  /* ---------- 6. Hold to confirm ---------- */
  var lastHint = 0;
  function hint(msg) {
    var now = Date.now();
    if (now - lastHint < 1800) return;
    lastHint = now;
    toast(msg || 'Press and hold to confirm', { ms: 1600 });
  }
  function ensureFill(btn) {
    if (btn.querySelector('.pl-hold-fill')) return;
    var fill = el('span', 'pl-hold-fill');
    btn.insertBefore(fill, btn.firstChild);
  }

  // Delegated: works for buttons that get re-rendered via innerHTML.
  //   holdDelegate(container, '.undo-pickup-btn', function (btn, data) {...}, { ms: 900, hint: '...' })
  // opts.shouldHold(btn) -> false means "no confirmation needed, a tap is enough".
  function holdDelegate(root, selector, onConfirm, opts) {
    opts = opts || {};
    var ms = opts.ms || 900;
    var state = null;

    function start(btn) {
      if (state || btn.disabled) return;
      if (opts.shouldHold && !opts.shouldHold(btn)) return;
      ensureFill(btn);
      btn.classList.add('pl-holding');
      btn.style.setProperty('--hold-ms', ms + 'ms');
      var data = {}; for (var k in btn.dataset) data[k] = btn.dataset[k];
      state = { btn: btn, data: data, done: false };
      state.timer = setTimeout(function () {
        if (!state) return;
        state.done = true;
        btn.classList.remove('pl-holding');
        btn.classList.add('pl-hold-done');
        buzz(25);
        var s = state;
        setTimeout(function () { s.btn.classList.remove('pl-hold-done'); }, 400);
        onConfirm(s.btn, s.data);
      }, ms);
    }
    function cancel() {
      if (!state) return;
      clearTimeout(state.timer);
      state.btn.classList.remove('pl-holding');
      var wasDone = state.done;
      // keep `state` briefly so the trailing click can be recognised as
      // "the end of a completed hold" and swallowed silently
      var s = state; state = null;
      s.finished = wasDone;
      lastEnd = s;
      setTimeout(function () { if (lastEnd === s) lastEnd = null; }, 600);
    }
    var lastEnd = null;

    root.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button > 0) return;
      var btn = e.target.closest(selector);
      if (btn && root.contains(btn)) start(btn);
    });
    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    root.addEventListener('contextmenu', function (e) { if (e.target.closest(selector)) e.preventDefault(); });
    root.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        var btn = e.target.closest(selector);
        if (btn) { e.preventDefault(); start(btn); }
      }
    });
    root.addEventListener('keyup', function (e) { if (e.key === 'Enter' || e.key === ' ') cancel(); });

    // Capture phase: no page-level click handler ever sees these taps.
    root.addEventListener('click', function (e) {
      var btn = e.target.closest(selector);
      if (!btn || !root.contains(btn)) return;
      e.stopPropagation();
      e.preventDefault();
      if (opts.shouldHold && !opts.shouldHold(btn)) {
        var data = {}; for (var k in btn.dataset) data[k] = btn.dataset[k];
        onConfirm(btn, data);
        return;
      }
      if (lastEnd && lastEnd.finished) return; // trailing click after a successful hold
      hint(opts.hint);
    }, true);
  }

  // Single static button convenience.
  function hold(btn, onConfirm, opts) {
    if (!btn) return;
    if (!btn.id) btn.id = 'pl-hold-' + Math.random().toString(36).slice(2, 8);
    var parent = btn.parentNode;
    holdDelegate(parent, '#' + btn.id, onConfirm, opts);
  }

  // Modal version: resolves true only if the person holds the red button.
  function confirmHold(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var back = el('div', 'modal-backdrop');
      back.style.zIndex = '90';
      back.innerHTML =
        '<div class="modal" style="max-width:420px;">' +
        '<h2>' + esc(o.title || 'Are you sure?') + '</h2>' +
        (o.body ? '<p>' + esc(o.body) + '</p>' : '') +
        '<button type="button" class="pl-confirm-hold-btn" data-pl-go="1"><span class="pl-hold-label">' + esc(o.confirmLabel || 'Hold to confirm') + '</span></button>' +
        '<div class="pl-confirm-hint">Press and hold the button</div>' +
        '<div class="cancel-link" data-pl-cancel="1">' + esc(o.cancelLabel || 'Cancel') + '</div>' +
        '</div>';
      document.body.appendChild(back);
      function close(v) {
        if (back.parentNode) back.parentNode.removeChild(back);
        resolve(v);
      }
      holdDelegate(back, '[data-pl-go]', function () { close(true); }, { ms: o.ms || 800 });
      back.querySelector('[data-pl-cancel]').addEventListener('click', function () { close(false); });
      back.addEventListener('click', function (e) { if (e.target === back) close(false); });
    });
  }

  /* ---------- 1. Button → progress → checkmark ---------- */
  var CHECK = '<svg class="pl-check-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function setBtnState(btn, state, label) {
    if (!btn) return;
    if (btn.getAttribute('data-pl-label') == null) btn.setAttribute('data-pl-label', btn.textContent);
    btn.classList.remove('pl-loading', 'pl-success');
    if (state === 'loading') {
      btn.classList.add('pl-loading');
      btn.textContent = label || 'Processing...';
    } else if (state === 'success') {
      btn.classList.add('pl-success');
      btn.innerHTML = CHECK + esc(label || 'Done');
    } else {
      btn.textContent = label || btn.getAttribute('data-pl-label');
      btn.removeAttribute('data-pl-label');
    }
  }
  function flashSuccess(btn, label, ms) {
    setBtnState(btn, 'success', label);
    return new Promise(function (r) { setTimeout(r, reduced ? 0 : (ms || 650)); });
  }
  // Big animated check for confirmation screens.
  function bigCheckHtml() {
    return '<svg class="pl-big-check" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30"/><path d="M22 37l10 10 19-21"/></svg>';
  }

  /* ---------- 5. Category nav with a gliding pill ---------- */
  // opts: { nav, scroller, labelSelector }
  // `nav` is an empty element; labels are read live from the scroller so
  // it survives the page re-rendering its menu.
  function categoryNav(o) {
    var nav = o.nav, scroller = o.scroller, labelSel = o.labelSelector || '.category-label';
    var built = false, track, glide, ghostRow, pills = [], active = -1, lock = false, lockTimer = null;

    function labels() { return Array.prototype.slice.call(scroller.querySelectorAll(labelSel)); }

    function build() {
      var ls = labels();
      if (!ls.length) return false;
      nav.innerHTML = '';
      track = el('div', 'pl-cat-track');
      glide = el('div', 'pl-cat-glide');
      ghostRow = el('div', 'pl-cat-ghost'); // white copies of the labels, clipped to the red pill
      glide.appendChild(ghostRow);
      track.appendChild(glide);
      pills = ls.map(function (l, i) {
        var b = el('button', 'pl-cat-pill');
        b.type = 'button';
        b.textContent = l.textContent.trim();
        var g = el('span', 'pl-cat-ghost-pill');
        g.textContent = b.textContent;
        ghostRow.appendChild(g);
        b.addEventListener('click', function () { goTo(i); });
        track.appendChild(b);
        return b;
      });
      nav.appendChild(track);
      built = true;
      return true;
    }

    function setActive(i, instant) {
      if (i === active || !pills[i]) return;
      active = i;
      pills.forEach(function (p, j) { p.classList.toggle('active', j === i); });
      var p = pills[i];
      if (instant || reduced) { glide.style.transition = 'none'; ghostRow.style.transition = 'none'; }
      glide.style.width = p.offsetWidth + 'px';
      glide.style.transform = 'translateX(' + p.offsetLeft + 'px)';
      ghostRow.style.transform = 'translateX(' + (-p.offsetLeft) + 'px)'; // cancels the glide's move: labels stay put
      if (instant) { void glide.offsetWidth; glide.style.transition = ''; ghostRow.style.transition = ''; }
      // keep the active pill in view inside the horizontally-scrolling nav
      var left = p.offsetLeft - 16, right = p.offsetLeft + p.offsetWidth + 16;
      if (left < nav.scrollLeft) nav.scrollTo ? nav.scrollTo({ left: left, behavior: reduced ? 'auto' : 'smooth' }) : (nav.scrollLeft = left);
      else if (right > nav.scrollLeft + nav.clientWidth) nav.scrollTo ? nav.scrollTo({ left: right - nav.clientWidth, behavior: reduced ? 'auto' : 'smooth' }) : (nav.scrollLeft = right - nav.clientWidth);
    }

    function goTo(i) {
      var ls = labels(); if (!ls[i]) return;
      lock = true; clearTimeout(lockTimer);
      setActive(i);
      var top = ls[i].getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - nav.offsetHeight - 8;
      if (scroller.scrollTo) scroller.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
      else scroller.scrollTop = Math.max(0, top);
      lockTimer = setTimeout(function () { lock = false; }, 700); // don't fight the smooth scroll
    }

    function spy() {
      if (lock) return;
      if (!built && !build()) return;
      var ls = labels(), line = scroller.getBoundingClientRect().top + nav.offsetHeight + 24, cur = 0;
      for (var i = 0; i < ls.length; i++) { if (ls[i].getBoundingClientRect().top <= line) cur = i; }
      // at the very bottom, the last category should win
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) cur = ls.length - 1;
      setActive(cur);
    }

    // Web fonts change pill widths a moment after load — re-measure once they're in.
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { if (built) { var a = active; active = -1; setActive(a < 0 ? 0 : a, true); } });
    }
    scroller.addEventListener('scroll', spy, { passive: true });
    window.addEventListener('resize', function () { var a = active; active = -1; setActive(a < 0 ? 0 : a, true); });
    return {
      refresh: function () { if (!built) { if (build()) { active = -1; setActive(0, true); spy(); } } },
      loading: function (on) { nav.classList.toggle('pl-loading', !!on); }
    };
  }

  /* ---------- Stepper icon morph: the +/- glyph briefly shrinks toward a dot, then returns ---------- */
  function morph(btn) {
    if (!btn || reduced) return;
    flashClass(btn, 'pl-morph', ['pl-morph'], 320);
  }

  /* ---------- US phone field: forgiving input, tidy format, inline validity ---------- */
  var phone = {
    // digits only; a leading 1 (country code, also "+1") is dropped because US area codes never start with 1
    digits: function (v) {
      var d = String(v || '').replace(/\D/g, '');
      if (d.charAt(0) === '1') d = d.slice(1);
      return d.slice(0, 10);
    },
    format: function (d) {
      if (!d) return '';
      if (d.length <= 3) return '(' + d;
      if (d.length <= 6) return '(' + d.slice(0, 3) + ') ' + d.slice(3);
      return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
    },
    valid: function (v) {
      var d = phone.digits(v);
      return d.length === 10 && /^[2-9]\d{2}[2-9]\d{6}$/.test(d) && !/^(\d)\1{9}$/.test(d);
    },
    ok: function (v, optional) { return (optional && !phone.digits(v)) || phone.valid(v); }
  };
  function shake(node) { if (node && !reduced) flashClass(node, 'pl-shake', ['pl-shake'], 360); }
  var PHONE_MSG = 'Enter a 10-digit US phone number';
  function phoneUi(input, hint) {
    if (!input) return;
    var prev = '';
    function setHint(msg) { if (hint) hint.textContent = msg || ''; }
    function paint() {
      var has = !!phone.digits(input.value), ok = phone.valid(input.value);
      input.classList.toggle('pl-valid', ok);
      if (ok || !has) { input.classList.remove('pl-invalid'); input.removeAttribute('aria-invalid'); setHint(''); }
    }
    input.addEventListener('input', function (e) {
      var raw = input.value, caret = input.selectionStart == null ? raw.length : input.selectionStart;
      var n = phone.digits(raw.slice(0, caret)).length;           // digits before the caret
      var d = phone.digits(raw);
      if (e && e.inputType && e.inputType.indexOf('delete') === 0 && d === prev && n > 0) {
        d = d.slice(0, n - 1) + d.slice(n); n -= 1;               // backspace over a separator removes the digit before it
      }
      var f = phone.format(d);
      if (f !== raw) {
        input.value = f;
        var pos = 0, seen = 0;
        while (pos < f.length && seen < n) { if (/\d/.test(f.charAt(pos))) seen++; pos++; }
        try { input.setSelectionRange(pos, pos); } catch (err) {}
      }
      prev = d; paint();
    });
    input.addEventListener('blur', function () {
      if (phone.digits(input.value) && !phone.valid(input.value)) {
        input.classList.add('pl-invalid'); input.setAttribute('aria-invalid', 'true'); setHint(PHONE_MSG); shake(input);
      }
    });
    prev = phone.digits(input.value); paint();
  }

  /* ---------- Checkout step direction: forward slides in from the right, back from the left ---------- */
  function stepIn(backdrop, dir) {
    if (!backdrop || reduced) return;
    flashClass(backdrop, dir === 'back' ? 'pl-step-back' : 'pl-step-fwd', ['pl-step-fwd', 'pl-step-back'], 420);
  }

  /* ---------- 9. Pop a freshly-selected button ---------- */
  function pop(node) {
    if (!node || reduced) return;
    flashClass(node, 'pl-pop', ['pl-pop'], 500);
  }

  /* ---------- 3. Menu photos: shimmer until the image has loaded ---------- */
  // Blur-up: lqip.js holds a ~24px pre-blurred copy of each photo. It is painted as the image's own
  // background (same box, so nothing shifts); the real photo sharpens in over it when loaded.
  function applyLqip(root) {
    var map = window.PL_LQIP; if (!map) return;
    var imgs = (root || document).querySelectorAll('img.item-image:not([data-pl-lq])');
    for (var i = 0; i < imgs.length; i++) {
      var key = (imgs[i].getAttribute('src') || '').split('/').pop().split('?')[0];
      if (map[key]) { imgs[i].style.setProperty('--pl-lq', 'url("' + map[key] + '")'); imgs[i].setAttribute('data-pl-lq', '1'); }
    }
  }
  function markLoadedImages(root) {
    applyLqip(root);
    var imgs = (root || document).querySelectorAll('img.item-image:not(.pl-loaded)');
    for (var i = 0; i < imgs.length; i++) if (imgs[i].complete) imgs[i].classList.add('pl-loaded');
  }
  function onImgDone(e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('item-image')) t.classList.add('pl-loaded');
  }
  document.addEventListener('load', onImgDone, true);
  document.addEventListener('error', onImgDone, true); // a broken photo must not stay invisible
  if (window.MutationObserver) {
    var mo = new MutationObserver(function () { markLoadedImages(); });
    var startObs = function () { mo.observe(document.body, { childList: true, subtree: true }); markLoadedImages(); };
    if (document.body) startObs(); else document.addEventListener('DOMContentLoaded', startObs);
  }
  // Belt and braces: if any photo somehow never reports, show it after 6s.
  setTimeout(function () {
    var imgs = document.querySelectorAll('img.item-image:not(.pl-loaded)');
    for (var i = 0; i < imgs.length; i++) imgs[i].classList.add('pl-loaded');
  }, 6000);

  /* ---------- 11. Collapsible notes field ---------- */
  // Wraps an existing .order-notes-field so it starts as one link.
  function collapsibleNotes(field, label) {
    if (!field || field.getAttribute('data-pl-notes')) return null;
    field.setAttribute('data-pl-notes', '1');
    var ta = field.querySelector('textarea');
    var lab = field.querySelector('label');
    var wrap = el('div', 'pl-note-wrap');
    while (field.firstChild) wrap.appendChild(field.firstChild);
    var toggle = el('button', 'pl-note-toggle');
    toggle.type = 'button';
    toggle.textContent = '+ ' + (label || 'Add a note (allergies, requests)');
    field.appendChild(toggle);
    field.appendChild(wrap);
    function open(on) {
      wrap.classList.toggle('pl-open', on);
      toggle.style.display = on ? 'none' : '';
      if (on && ta) setTimeout(function () { ta.focus(); }, 60);
    }
    toggle.addEventListener('click', function () { open(true); });
    return {
      sync: function () { if (ta && ta.value.trim()) open(true); },
      reset: function () { wrap.classList.remove('pl-open'); toggle.style.display = ''; }
    };
  }

  /* ---------- R3-2. Skeleton handoff ---------- */
  // Hosts declare data-pl-skel="order" | "row". We draw shaped placeholders the same size as the
  // real cards, and when the page renders its first real content they fade in over them.
  function skelMarkup(kind) {
    var one = kind === 'row'
      ? '<div class="pickup-row pl-skel" aria-hidden="true"><div class="pl-skel-bar pl-w-55 pl-h-lg"></div><div class="pl-skel-bar pl-w-20 pl-h-md"></div></div>'
      : '<div class="order-card pl-skel" aria-hidden="true">' +
          '<div class="pl-skel-top"><div class="pl-skel-bar pl-w-45 pl-h-md"></div><div class="pl-skel-bar pl-w-15 pl-h-sm"></div></div>' +
          '<div class="pl-skel-bar pl-w-80 pl-h-lg"></div>' +
          '<div class="pl-skel-bar pl-w-100 pl-h-btn" style="margin-top:auto"></div></div>';
    return one + one + one;
  }
  function setupSkeletons() {
    var hosts = document.querySelectorAll('[data-pl-skel]');
    Array.prototype.forEach.call(hosts, function (host) {
      if (host.children.length) return;
      host.innerHTML = skelMarkup(host.getAttribute('data-pl-skel'));
      host.setAttribute('aria-busy', 'true');
      var heldH = host.offsetHeight;
      var stall = setTimeout(function () {
        if (host.querySelector('.pl-skel')) host.classList.add('pl-skel-stalled');
      }, 12000);
      if (!window.MutationObserver) return;
      var mo = new MutationObserver(function () {
        if (host.querySelector('.pl-skel')) return;          // still just placeholders
        mo.disconnect(); clearTimeout(stall);
        host.removeAttribute('aria-busy'); host.classList.remove('pl-skel-stalled');
        if (reduced) return;
        // Hold the placeholder height while the cards fade in, then ease to the natural height.
        host.style.minHeight = heldH + 'px';
        Array.prototype.slice.call(host.children, 0, 10).forEach(function (c, i) {
          c.style.setProperty('--pl-i', Math.min(i, 3));          // stagger capped: nothing waits > 90 ms
          c.classList.add('pl-handoff-in');
          setTimeout(function () { c.classList.remove('pl-handoff-in'); }, 500);
        });
        setTimeout(function () {
          host.style.transition = 'min-height 0.25s var(--pl-ease-out)';
          host.style.minHeight = '0px';
          setTimeout(function () { host.style.transition = ''; host.style.minHeight = ''; }, 300);
        }, 330);
      });
      mo.observe(host, { childList: true });
    });
  }
  // Menu cards: collapse the "checking availability" bars once status is known.
  function skelDone(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('.pl-status-skel'), function (n) {
      if (reduced) { n.remove(); return; }
      n.style.height = n.offsetHeight + 'px';
      void n.offsetWidth;
      n.classList.add('pl-skel-gone');
      n.style.height = '0px';
      setTimeout(function () { if (n.parentNode) n.remove(); }, 300);
    });
  }
  setupSkeletons();

  /* Scroll-edge fade: cart list fades at whichever edge has more items beyond it. */
  (function () {
    var wireNav = function (nav) {
      if (nav.__plFade) return; nav.__plFade = true;
      var wrap = document.createElement('div'); wrap.className = 'pl-cat-wrap';
      nav.parentNode.insertBefore(wrap, nav); wrap.appendChild(nav); nav.__plWrap = wrap;
      var upd = function () {
        var more = nav.scrollWidth - nav.clientWidth;
        nav.__plWrap.classList.toggle('pl-fade-left', nav.scrollLeft > 4);
        nav.__plWrap.classList.toggle('pl-fade-right', more > 4 && nav.scrollLeft < more - 4);
      };
      nav.addEventListener('scroll', upd, { passive: true });
      window.addEventListener('resize', upd);
      upd(); setTimeout(upd, 500);
    };
    document.querySelectorAll('.pl-cat-nav').forEach(wireNav);
    new MutationObserver(function () { document.querySelectorAll('.pl-cat-nav').forEach(wireNav); })
      .observe(document.body, { childList: true, subtree: true });
    var list = document.getElementById('cartLines');
    if (!list) return;
    var hint = document.createElement('div');
    hint.className = 'pl-scroll-hint'; hint.textContent = '↓ more items';
    if (list.parentNode) { list.parentNode.style.position = 'relative'; list.parentNode.appendChild(hint); }
    var update = function () {
      var empty = !!list.querySelector('.cart-empty-state');
      if (list.parentNode) list.parentNode.classList.toggle('pl-cart-empty', empty);
      var more = list.scrollHeight - list.clientHeight;
      var below = !empty && more > 4 && list.scrollTop < more - 4;
      list.classList.toggle('pl-fade-top', !empty && list.scrollTop > 4);
      list.classList.toggle('pl-fade-bottom', below);
      hint.classList.toggle('on', below);
      if (below) hint.style.top = (list.offsetTop + list.clientHeight - 34) + 'px';
    };
    list.addEventListener('scroll', update, { passive: true });
    new MutationObserver(update).observe(list, { childList: true });
    window.addEventListener('resize', update);
    document.addEventListener('click', function () { setTimeout(update, 60); setTimeout(update, 420); }, true);
    update();
  })();

  window.Polish = {
    skelDone: skelDone,
    reduced: reduced,
    toast: toast,
    pulse: pulse,
    odometer: odometer,
    collapseThen: collapseThen,
    expandFrom: expandFrom,
    rectOf: rectOf,
    hold: hold,
    holdDelegate: holdDelegate,
    confirmHold: confirmHold,
    setBtnState: setBtnState,
    flashSuccess: flashSuccess,
    bigCheckHtml: bigCheckHtml,
    categoryNav: categoryNav,
    pop: pop,
    stepIn: stepIn,
    phone: phone,
    phoneUi: phoneUi,
    shake: shake,
    morph: morph,
    markLoadedImages: markLoadedImages,
    collapsibleNotes: collapsibleNotes
  };
})();
