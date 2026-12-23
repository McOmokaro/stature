/* Stature — desktop UI controller (vanilla, CSP-safe: no inline script, no eval).
 * Screens: capture -> card (fit | basic).
 * Exposes window.StatureUI for the Electron renderer to drive from the SDK.
 * Fires CustomEvents so the bundle can hook capture/share/export actions:
 *   stature:capture   {side:'front'|'side'}
 *   stature:showcard  {}
 *   stature:share     {}
 *   stature:export    {type:'pdf'|'json'}
 *   stature:newscan   {}
 */
(function () {
  'use strict';

  var body = document.body;
  var state = {
    screen: 'capture',
    variant: 'basic',
    step: 'front',
    sideCaptured: false,
    mode: 'live'
  };

  function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  /* ---------------- screen ---------------- */
  function show(name, updateHash) {
    state.screen = name === 'card' ? 'card' : 'capture';
    body.dataset.screen = state.screen;
    if (updateHash !== false) {
      var h = state.screen === 'card' ? 'card-' + state.variant : 'capture';
      if (location.hash.replace('#', '') !== h) location.hash = h;
    }
  }

  /* ---------------- variant ---------------- */
  var CTA = {
    fit: { label: 'Share with tailor', note: 'Ranges, not fake precision. Not a medical device.' },
    basic: { label: 'Share BodyCard', note: 'Basic fit reference only. Not a medical device.' }
  };
  function setVariant(v, updateHash) {
    state.variant = v === 'fit' ? 'fit' : 'basic';
    body.dataset.variant = state.variant;
    var copy = CTA[state.variant];
    var labels = document.querySelectorAll('.cta-label');
    for (var i = 0; i < labels.length; i++) labels[i].textContent = copy.label;
    var fn = document.getElementById('footnote');
    if (fn) fn.textContent = copy.note;
    if (updateHash !== false && state.screen === 'card') location.hash = 'card-' + state.variant;
    emit('stature:variant', { variant: state.variant });
  }

  /* ---------------- capture step ---------------- */
  var COPY = {
    front: {
      no: '1', name: 'Front',
      title: 'Stand 2 m back.<br>Arms slightly out.',
      lead: 'Feet together, full body in frame. Put an A4 sheet flat on the floor between your feet so we can scale the photo.',
      cta: 'Start 3-second capture'
    },
    side: {
      no: '2', name: 'Side',
      title: 'Turn 90°.<br>Same spot.',
      lead: 'Keep the A4 sheet where it is. Face sideways, arms slightly out, feet together. Same distance from the camera.',
      cta: 'Start 3-second capture'
    }
  };
  var BTN_DONE = 'See my BodyCard';

  function paintStep() {
    var c = COPY[state.step];
    document.getElementById('cap-stepno').textContent = c.no;
    document.getElementById('cap-sidename').textContent = c.name;
    document.getElementById('cap-title').innerHTML = c.title;
    document.getElementById('cap-lead').textContent = c.lead;
    document.getElementById('pill-front').classList.toggle('on', state.step === 'front');
    document.getElementById('pill-side').classList.toggle('on', state.step === 'side');
    var btn = document.getElementById('btn-capture');
    btn.textContent = state.sideCaptured && state.step === 'side' ? BTN_DONE : c.cta;
  }

  function setStep(step, sideCaptured) {
    state.step = step === 'side' ? 'side' : 'front';
    if (typeof sideCaptured === 'boolean') state.sideCaptured = sideCaptured;
    paintStep();
  }

  function resetCapture() {
    state.step = 'front';
    state.sideCaptured = false;
    paintStep();
  }

  /* ---------------- mode badge ---------------- */
  function setMode(mode) {
    state.mode = mode === 'sim' ? 'sim' : 'live';
    ['cap-mode', 'card-mode'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.className = 'badge ' + state.mode;
      el.textContent = state.mode === 'live' ? 'LIVE' : 'SIM';
    });
  }

  /* ---------------- values ---------------- */
  function setField(field, text) {
    var nodes = document.querySelectorAll('[data-field="' + field + '"]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = text;
  }
  function setChip(selector, kind, text) {
    var el = document.querySelector(selector);
    if (!el) return;
    el.className = 'chip ' + kind + ' sm';
    el.textContent = text;
  }

  /* ---------------- wiring ---------------- */
  function onClick(id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('click', fn);
  }

  var counting = false;
  function startScan() {
    if (state.screen !== 'capture' || counting) return;
    if (state.step === 'side' && state.sideCaptured) {
      emit('stature:showcard', {});
      show('card');
      return;
    }
    counting = true;
    var cd = document.getElementById('countdown');
    var n = 3;
    cd.hidden = false;
    cd.textContent = n;
    var t = setInterval(function () {
      n -= 1;
      if (n > 0) { cd.textContent = n; return; }
      clearInterval(t);
      cd.hidden = true;
      counting = false;
      if (state.step === 'front') {
        emit('stature:capture', { side: 'front' });
        setStep('side');
      } else {
        state.sideCaptured = true;
        emit('stature:capture', { side: 'side' });
        paintStep();
      }
    }, 1000);
  }
  onClick('btn-capture', startScan);
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && state.screen === 'capture') {
      e.preventDefault();
      startScan();
    }
  });

  onClick('btn-share', function () { emit('stature:share', {}); });
  onClick('btn-share-icon', function () { emit('stature:share', {}); });
  onClick('btn-pdf', function () { emit('stature:export', { type: 'pdf' }); });
  onClick('btn-json', function () { emit('stature:export', { type: 'json' }); });
  onClick('btn-newscan', function () { resetCapture(); show('capture'); emit('stature:newscan', {}); });

  function applyHash() {
    var h = (location.hash || '').replace('#', '');
    if (h === 'capture') { show('capture', false); return; }
    if (h.indexOf('card') === 0) {
      var v = h.split('-')[1];
      if (v === 'fit' || v === 'basic') setVariant(v, false);
      show('card', false);
    }
  }
  window.addEventListener('hashchange', applyHash);

  /* ---------------- public API ---------------- */
  window.StatureUI = {
    show: show,
    setVariant: setVariant,
    setStep: setStep,
    setMode: setMode,
    setField: setField,
    setChip: setChip,
    resetCapture: resetCapture,
    get state() { return {
      screen: state.screen, variant: state.variant, step: state.step,
      sideCaptured: state.sideCaptured, mode: state.mode
    }; }
  };

  /* ---------------- boot ---------------- */
  resetCapture();
  setVariant(state.variant, false);
  applyHash();
})();
