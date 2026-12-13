(() => {
  const ASSETS = 'https://discordlite.local/';
  const q = (sel, root = document) => root.querySelector(sel);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const label = (e) => (e.getAttribute('aria-label') || e.textContent || '').trim();
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  const LS = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  let boost = 1;
  try { boost = Math.min(4, Math.max(0, parseFloat(LS.getItem('dl-boost')) || 1)); } catch (e) { }
  let actx = null;
  const gains = new Set();
  const getCtx = () => {
    if (!actx) actx = new AudioContext({ latencyHint: 'interactive' });
    if (actx.state === 'suspended') actx.resume().catch(() => { });
    return actx;
  };
  document.addEventListener('pointerdown', () => { if (actx && actx.state === 'suspended') actx.resume(); }, true);
  const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');
  if (srcDesc && srcDesc.set) {
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
      configurable: true, enumerable: srcDesc.enumerable,
      get() { return this.__dlOrig !== undefined ? this.__dlOrig : srcDesc.get.call(this); },
      set(v) {
        if (this.__dlKeep) { try { srcDesc.set.call(this.__dlKeep, null); } catch (e) { } this.__dlKeep = null; }
        if (this.__dlGain) { try { this.__dlGain.disconnect(); } catch (e) { } gains.delete(this.__dlGain); this.__dlGain = null; }
        this.__dlOrig = v;
        try {
          if (v instanceof MediaStream && v.getAudioTracks().length && !(this instanceof HTMLVideoElement)) {
            const c = getCtx();
            const source = c.createMediaStreamSource(v);
            const gain = c.createGain(); gain.gain.value = boost;
            const limiter = c.createDynamicsCompressor();
            limiter.threshold.value = -3; limiter.knee.value = 3; limiter.ratio.value = 20;
            limiter.attack.value = 0.002; limiter.release.value = 0.08;
            const out = c.createMediaStreamDestination();
            source.connect(gain); gain.connect(limiter); limiter.connect(out);
            gains.add(gain); this.__dlGain = gain;
            const keep = new Audio(); keep.muted = true; srcDesc.set.call(keep, v); keep.play().catch(() => { });
            this.__dlKeep = keep;
            srcDesc.set.call(this, out.stream);
            return;
          }
        } catch (e) { }
        srcDesc.set.call(this, v);
      }
    });
  }
  function setBoost(v) {
    boost = Math.min(4, Math.max(0, v));
    try { LS.setItem('dl-boost', String(boost)); } catch (e) { }
    if (actx) gains.forEach(g => g.gain.setTargetAtTime(boost, actx.currentTime, 0.02));
  }

  let hang = null;
  function tickHangup() {
    if (!hang) {
      hang = document.createElement('button');
      hang.id = 'dl-hangup'; hang.title = 'Hang up'; hang.hidden = true;
      hang.onclick = () => { const d = q('[aria-label="Disconnect"]'); if (d) d.click(); };
      const img = new Image();
      img.onerror = () => { hang.textContent = 'Hang up'; hang.classList.add('no-icon'); };
      img.src = ASSETS + 'hangup.png';
      document.body.appendChild(hang);
    }
    hang.hidden = !q('[aria-label="Disconnect"]');
  }

  const CAM = /^turn (on|off) camera$/i;
  const SHARE = /^(share your screen|stop (streaming|sharing)|stop sharing your screen)$/i;
  const findBtn = (re) => qa('button[aria-label], [role="button"][aria-label]').find(b => re.test(b.getAttribute('aria-label')));
  const ICON_CAM = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M4 6h11a2 2 0 0 1 2 2v1.5l4-2.5v10l-4-2.5V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/></svg>';
  const ICON_SHARE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm9 3-4 4h3v3h2v-3h3l-4-4z"/></svg>';
  const ICON_VOL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
  let bar = null;
  function tickCallBar() {
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'dl-callbar'; bar.hidden = true;
      bar.innerHTML = `<button class="dl-cam" title="Camera">${ICON_CAM}</button><button class="dl-share" title="Share screen">${ICON_SHARE}</button>` +
        `<button class="dl-vol" title="Call volume">${ICON_VOL}</button>` +
        `<div class="dl-volpop" hidden><span class="dl-volval"></span><input type="range" min="0" max="400" step="5"><span class="dl-volhint">call volume</span></div>`;
      bar.querySelector('.dl-cam').onclick = () => { const b = findBtn(CAM); if (b) b.click(); };
      bar.querySelector('.dl-share').onclick = () => { const b = findBtn(SHARE); if (b) b.click(); };
      const pop = bar.querySelector('.dl-volpop'), range = pop.querySelector('input'), val = pop.querySelector('.dl-volval');
      const show = () => { range.value = Math.round(boost * 100); val.textContent = range.value + '%'; };
      bar.querySelector('.dl-vol').onclick = () => { pop.hidden = !pop.hidden; show(); };
      range.oninput = () => { setBoost(range.value / 100); val.textContent = range.value + '%'; };
      range.ondblclick = () => { setBoost(1); show(); };
      document.addEventListener('pointerdown', (e) => { if (!bar.contains(e.target)) pop.hidden = true; }, true);
      document.body.appendChild(bar);
    }
    const inCall = !!q('[aria-label="Disconnect"]');
    document.body.classList.toggle('dl-in-call', inCall);
    bar.hidden = !inCall;
    if (!inCall) return;
    const cam = findBtn(CAM), share = findBtn(SHARE);
    const camOn = !!cam && /off/i.test(cam.getAttribute('aria-label'));
    const sharing = !!share && /^stop/i.test(share.getAttribute('aria-label'));
    const c = bar.querySelector('.dl-cam'), s = bar.querySelector('.dl-share');
    c.classList.toggle('on', camOn); c.title = camOn ? 'Turn camera off' : 'Turn camera on'; c.disabled = !cam;
    s.classList.toggle('on', sharing); s.title = sharing ? 'Stop sharing' : 'Share your screen'; s.disabled = !share;
  }

  const ACCEPT = /^(join call|accept|accept call|answer|answer call|join voice call|join)$/i;
  const DECLINE = /^(decline|decline call|dismiss|ignore|reject|hang up)$/i;
  const RING_CONTAINER = '[class*="incomingCall"], [class*="IncomingCall"], [class*="ringing"], [class*="callRinging"]';

  function findRinging() {
    if (q('[aria-label="Disconnect"]')) return null;
    for (const box of qa(RING_CONTAINER)) {
      if (!visible(box) && !box.closest('[class*="callContainer_"]')) continue;
      const scope = box.closest('[class*="incomingCall"], [class*="callContainer_"]') || box;
      const buttons = qa('button, [role="button"]', scope);
      const accept = buttons.find(b => ACCEPT.test(label(b)) && !/video/i.test(label(b)));
      if (accept) return { accept, decline: buttons.find(b => DECLINE.test(label(b))), container: scope };
    }
    return null;
  }

  let pop = null, lastRinging = null;
  function tickIncoming() {
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'dl-incoming'; pop.hidden = true;
      pop.innerHTML = '<button class="dl-pickup" title="Pick up"></button><button class="dl-decline" title="Decline">✕</button>';
      pop.querySelector('.dl-pickup').style.backgroundImage = `url("${ASSETS}pickup.png")`;
      pop.querySelector('.dl-pickup').onclick = () => { if (lastRinging) lastRinging.accept.click(); pop.hidden = true; };
      pop.querySelector('.dl-decline').onclick = () => {
        if (lastRinging && lastRinging.decline) lastRinging.decline.click();
        pop.hidden = true; pop.dataset.dismissed = '1';
      };
      document.body.appendChild(pop);
    }
    lastRinging = findRinging();
    if (!lastRinging) { pop.hidden = true; delete pop.dataset.dismissed; return; }
    if (!pop.dataset.dismissed) pop.hidden = false;
  }

  const wait = (fn, ms = 6000) => new Promise((res) => {
    const t0 = Date.now();
    const id = setInterval(() => { const v = fn(); if (v || Date.now() - t0 > ms) { clearInterval(id); res(v || null); } }, 150);
  });
  const byText = (sel, re, root = document) => qa(sel, root).find(e => re.test((e.textContent || '').trim()));

  async function logOut() {
    if (!confirm('Log out of Discord?')) return;
    try {
      const settings = q('[aria-label="User Settings"]');
      if (settings) {
        settings.click();
        const item = await wait(() => byText('[role="tab"], [class*="item_"], div', /^log ?out$/i));
        if (item) {
          item.click();
          const ok = await wait(() => byText('[role="dialog"] button, [class*="modal"] button', /^log ?out$/i));
          if (ok) { ok.click(); return; }
        }
      }
    } catch (e) { }
    if (window.chrome && chrome.webview) chrome.webview.postMessage('dl-logout');
  }

  document.addEventListener('mouseover', (e) => {
    const t = e.target;
    const open = !!(t && t.closest && (t.closest('#dl-logout') ||
      t.closest('div[class^="sidebar_"]:has(nav[aria-label="Private channels"])')));
    if (document.body) document.body.classList.toggle('dl-menu-open', open);
  }, true);

  let logout = null;
  function tickLogout() {
    const loggedIn = !!q('nav[aria-label="Private channels"]');
    if (!logout) {
      logout = document.createElement('button');
      logout.id = 'dl-logout'; logout.textContent = 'LOG OUT';
      logout.onclick = logOut;
      document.body.appendChild(logout);
    }
    logout.style.visibility = loggedIn ? '' : 'hidden';
  }

  function tickLogin() {
    const email = q('form[class*="authBox_"] input[name="email"]');
    if (email && email.placeholder !== 'EMAIL OR PHONE') email.placeholder = 'EMAIL OR PHONE';
    const pw = q('form[class*="authBox_"] input[name="password"]');
    if (pw && pw.placeholder !== 'PASSWORD') pw.placeholder = 'PASSWORD';
  }

  setInterval(() => {
    if (!document.body) return;
    try { tickHangup(); } catch (e) { }
    try { tickCallBar(); } catch (e) { }
    try { tickIncoming(); } catch (e) { }
    try { tickLogout(); } catch (e) { }
    try { tickLogin(); } catch (e) { }
  }, 700);
})();
