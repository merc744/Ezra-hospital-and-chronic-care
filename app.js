/* Ezra app logic. All data is stored in localStorage on this device. */
(function () {
  'use strict';

  var KEY_USERS = 'ezra.users';
  var KEY_SESSION = 'ezra.session';
  var KEY_DATA_PREFIX = 'ezra.data.';
  var KEY_SPLASH_SEEN = 'ezra.splashSeen';
  var KEY_LAST_VIEW = 'ezra.lastView';
  var KEY_THEME = 'ezra.theme';

  var MGDL_PER_MMOL = 18.0182;
  var TRIGGERS = ['Pollen', 'Exercise', 'Cold air', 'Smoke', 'Dust', 'Pets', 'Cold or flu', 'Stress', 'Strong smells'];
  var signupPicker = null, profilePicker = null;
  var pendingAuth = null, otpCooldownTimer = null, otpVerifyCooldownTimer = null;
  var otpCooldownUntil = 0, otpVerifyCooldownUntil = 0, otpBusy = false;
  var bpRestTimer = null, bpRestEndsAt = 0, bpRestRemaining = 60;
  var tapTimes = [];
  var tapEstimate = null;

  var state = {
    user: null,   // profile record
    data: null,   // per-user data object
    view: 'today',
    mod: null,
    alertFor: null,
    dir: { need: 'mine', own: 'any', cost: 0, query: '', type: 'any' }
  };

  /* ---------- Helpers ---------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      toast('Could not save. Your browser storage may be full or blocked.');
      return false;
    }
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseKey(key) {
    var p = key.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function addDays(d, n) {
    var c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    c.setDate(c.getDate() + n);
    return c;
  }
  function daysBetween(a, b) {
    var ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    var ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((ub - ua) / 86400000);
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
  function fmtTime(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  function fmtDate(key) {
    return parseKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function csvCell(v) {
    var str = String(v == null ? '' : v).replace(/"/g, '""');
    return '"' + str + '"';
  }
  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }

  function setFieldError(input, errEl, msg) {
    if (errEl) errEl.textContent = msg || '';
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  /* ---------- Confirm dialog (in-page, works where native dialogs are blocked) ---------- */

  var confirmCb = null;
  function askConfirm(message, okLabel, onYes) {
    var box = $('#confirm');
    $('#confirm-msg').textContent = message;
    $('#confirm-ok').textContent = okLabel || 'Delete';
    confirmCb = onYes;
    box.hidden = false;
    $('#confirm-cancel').focus();
  }
  function closeConfirm(yes) {
    $('#confirm').hidden = true;
    var cb = confirmCb;
    confirmCb = null;
    if (yes && cb) cb();
  }
  function bindConfirm() {
    $('#confirm-ok').addEventListener('click', function () { closeConfirm(true); });
    $('#confirm-cancel').addEventListener('click', function () { closeConfirm(false); });
    $('#confirm').addEventListener('click', function (e) { if (e.target.id === 'confirm') closeConfirm(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#confirm').hidden) closeConfirm(false);
    });
  }

  /* ---------- Password hashing ---------- */

  function toHex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }
  function randomSalt() {
    var arr = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
    else for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return toHex(arr.buffer);
  }
  function fallbackHash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var round = 0; round < 1000; round++) {
      for (var i = 0; i < str.length; i++) {
        var ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    }
    return 'f' + (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  function hashPassword(password, salt) {
    var input = salt + ':' + password;
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
        .then(toHex)
        .catch(function () { return fallbackHash(input); });
    }
    return Promise.resolve(fallbackHash(input));
  }

  /* ---------- Data model ---------- */

  function defaultData(conditions, loc, custom) {
    loc = loc || {};
    return {
      settings: {
        conditions: conditions,
        custom: custom || [],
        state: loc.state || '',
        area: loc.area || '',
        glucoseUnit: 'mgdl',
        stepsGoal: 8000,
        waterGoal: 2000,
        sleepGoal: 8,
        weightKg: null,
        peakBest: null,
        cycleLength: 28,
        lastPeriodStart: null
      },
      days: {},
      glucose: [],
      bpm: [],
      stars: [],
      asthma: [],
      period: [],
      contacts: [],
      logs: [],
      bpReadings: [],
      bpCheckins: [],
      meds: []
    };
  }
  function loadData(email) {
    var d = readJSON(KEY_DATA_PREFIX + email, null);
    if (!d) d = defaultData(['wellness']);
    var base = defaultData([]);
    d.settings = Object.assign(base.settings, d.settings || {});
    if (!Array.isArray(d.settings.custom)) d.settings.custom = [];
    ['days'].forEach(function (k) { if (!d[k] || typeof d[k] !== 'object') d[k] = {}; });
    ['glucose', 'bpm', 'stars', 'asthma', 'period', 'contacts', 'logs', 'bpReadings', 'bpCheckins', 'meds'].forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; });
    return d;
  }
  function save() {
    return !!(state.user && writeJSON(KEY_DATA_PREFIX + state.user.email, state.data));
  }
  function today() {
    var k = dateKey();
    if (!state.data.days[k]) state.data.days[k] = {};
    return state.data.days[k];
  }
  function hasCond(c) {
    if (c === 'wellness') return state.data.settings.conditions.indexOf('wellness') !== -1;
    return selectedConds().some(function (d) { return d.id === c || d.module === c; });
  }

  /* ---------- Splash ---------- */

  function runSplash(done) {
    var splash = $('#splash');
    var skip = $('#splash-skip');
    var seen = false;
    try { seen = sessionStorage.getItem(KEY_SPLASH_SEEN) === '1'; } catch (e) { seen = false; }

    function hideSplashOverlay() {
      splash.classList.add('is-done');
      splash.hidden = true;
    }

    if (seen) {
      hideSplashOverlay();
      done();
      return;
    }

    var timers = [];
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      try { sessionStorage.setItem(KEY_SPLASH_SEEN, '1'); } catch (e) { /* ignore */ }
      hideSplashOverlay();
      done();
    }

    skip.hidden = false;
    skip.addEventListener('click', finish);

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      splash.classList.add('stage-b', 'stage-c');
      timers.push(setTimeout(finish, 1200));
      return;
    }
    timers.push(setTimeout(function () { splash.classList.add('stage-b'); }, 1400));
    timers.push(setTimeout(function () { splash.classList.add('stage-c'); }, 3400));
    timers.push(setTimeout(finish, 5000));
  }

  /* ---------- Auth ---------- */

  function showAuth() {
    $('#app').hidden = true;
    $('#auth').hidden = false;
    $('#otp-step').hidden = true;
    $('#panel-reset').hidden = true;
    $('#panel-reset-password').hidden = true;
    $('.tabs').hidden = false;
    switchAuthTab('login');
  }

  function switchAuthTab(which) {
    var isLogin = which === 'login';
    var tl = $('#tab-login'), ts = $('#tab-signup');
    tl.classList.toggle('is-active', isLogin);
    ts.classList.toggle('is-active', !isLogin);
    tl.setAttribute('aria-selected', String(isLogin));
    ts.setAttribute('aria-selected', String(!isLogin));
    tl.tabIndex = isLogin ? 0 : -1;
    ts.tabIndex = isLogin ? -1 : 0;
    $('#panel-login').hidden = !isLogin;
    $('#panel-signup').hidden = isLogin;
    $('#panel-reset').hidden = true;
    $('#panel-reset-password').hidden = true;
  }

  function showResetEmailForm(email) {
    $('#auth').hidden = false;
    $('.tabs').hidden = true;
    $('#panel-login').hidden = true;
    $('#panel-signup').hidden = true;
    $('#otp-step').hidden = true;
    $('#panel-reset-password').hidden = true;
    $('#panel-reset').hidden = false;
    $('#reset-email').value = email || '';
    $('#reset-email-error').textContent = '';
    $('#reset-error').textContent = '';
    $('#reset-email').focus();
  }

  function updateOtpResendButton() {
    var button = $('#otp-resend');
    var remaining = Math.max(0, Math.ceil((otpCooldownUntil - Date.now()) / 1000));
    button.disabled = otpBusy || remaining > 0;
    $('#otp-cancel').disabled = otpBusy;
    button.textContent = remaining ? 'Resend code (' + remaining + 's)' : 'Resend code';
    if (!remaining && otpCooldownTimer) {
      clearInterval(otpCooldownTimer);
      otpCooldownTimer = null;
    }
    updateOtpSubmitButton();
  }

  function updateOtpSubmitButton() {
    var remaining = Math.max(0, Math.ceil((otpVerifyCooldownUntil - Date.now()) / 1000));
    $('#otp-submit').disabled = otpBusy || $('#otp-code').value.trim().length !== 6 || remaining > 0;
    if (remaining > 0) {
      $('#otp-status').textContent = 'Too many attempts. Wait ' + remaining + ' seconds before trying another code.';
    } else if (otpVerifyCooldownTimer) {
      clearInterval(otpVerifyCooldownTimer);
      otpVerifyCooldownTimer = null;
    }
  }

  function setOtpCooldown(seconds) {
    otpCooldownUntil = Date.now() + Math.max(0, seconds) * 1000;
    if (otpCooldownTimer) clearInterval(otpCooldownTimer);
    otpCooldownTimer = null;
    updateOtpResendButton();
    if (seconds > 0) otpCooldownTimer = setInterval(updateOtpResendButton, 250);
  }

  function setOtpVerifyCooldown(seconds) {
    otpVerifyCooldownUntil = Date.now() + Math.max(0, seconds) * 1000;
    if (otpVerifyCooldownTimer) clearInterval(otpVerifyCooldownTimer);
    otpVerifyCooldownTimer = null;
    updateOtpSubmitButton();
    if (seconds > 0) otpVerifyCooldownTimer = setInterval(updateOtpSubmitButton, 250);
  }

  function readApiPayload(response) {
    return response.json().catch(function () { return null; }).then(function (payload) {
      if (!response.ok) {
        var err = new Error(payload && typeof payload.message === 'string'
          ? payload.message : 'The verification service could not complete this request.');
        err.status = response.status;
        err.retryAfter = Number(payload && payload.retryAfter) || 0;
        throw err;
      }
      if (!payload || payload.ok !== true) throw new Error('The verification service returned an invalid response.');
      return payload;
    });
  }

  function otpRequestError(err) {
    if (err.status === 400) return 'That code is invalid. Check it and try again.';
    if (err.status === 410) return 'That code has expired. Request a new one.';
    if (err.status === 429) return err.message || 'Too many attempts. Wait before trying again.';
    if (err.status === 503) return err.message || 'Email verification is not configured yet.';
    if (err.status === 404) return 'The email-verification API is not available at this address. Deploy Ezra with Cloudflare Pages Functions configured.';
    if (err.status) return err.message;
    return 'Could not reach the email verification service. Check your connection and retry.';
  }

  function requestOtpCode() {
    if (!pendingAuth || otpBusy) return;
    if (location.protocol === 'file:') {
      $('#otp-status').textContent = '';
      $('#otp-error').textContent = 'This local file cannot send email codes. Open the deployed Cloudflare Pages URL after its OTP service is configured.';
      return;
    }
    otpBusy = true;
    $('#otp-code').value = '';
    $('#otp-error').textContent = '';
    $('#otp-status').textContent = 'Sending a new verification code…';
    $('#otp-submit').disabled = true;
    updateOtpResendButton();
    fetch('/api/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingAuth.email })
    }).then(readApiPayload).then(function (payload) {
      $('#otp-status').textContent = 'Code sent. It expires in 5 minutes.';
      setOtpCooldown(Number(payload.retryAfter) || 60);
    }).catch(function (err) {
      $('#otp-status').textContent = '';
      $('#otp-error').textContent = otpRequestError(err);
      if (err.retryAfter) setOtpCooldown(err.retryAfter);
      else setOtpCooldown(0);
    }).then(function () {
      otpBusy = false;
      updateOtpResendButton();
      updateOtpSubmitButton();
    });
  }

  function beginOtp(type, details) {
    pendingAuth = Object.assign({ type: type }, details);
    $('.tabs').hidden = true;
    $('#panel-login').hidden = true;
    $('#panel-signup').hidden = true;
    $('#panel-reset').hidden = true;
    $('#panel-reset-password').hidden = true;
    $('#otp-step').hidden = false;
    $('#otp-email').textContent = pendingAuth.email;
    $('#otp-code').value = '';
    $('#otp-error').textContent = '';
    $('#otp-status').textContent = '';
    $('#otp-submit').disabled = true;
    $('#otp-title').textContent = type === 'reset' ? 'Verify your email to reset password' : 'Verify your email';
    setOtpCooldown(0);
    setOtpVerifyCooldown(0);
    $('#otp-code').focus();
    requestOtpCode();
  }

  function cancelOtp() {
    var type = pendingAuth ? pendingAuth.type : 'login';
    var email = pendingAuth ? pendingAuth.email : '';
    pendingAuth = null;
    otpBusy = false;
    setOtpCooldown(0);
    setOtpVerifyCooldown(0);
    $('#otp-code').value = '';
    $('#otp-error').textContent = '';
    $('#otp-status').textContent = '';
    $('#otp-step').hidden = true;
    if (type === 'reset') {
      showResetEmailForm(email);
    } else {
      $('.tabs').hidden = false;
      switchAuthTab(type === 'signup' ? 'signup' : 'login');
    }
  }

  function completeOtp(payload) {
    var verifiedAt = Number(payload.verifiedAt);
    if (!pendingAuth || !verifiedAt || !isFinite(verifiedAt)) {
      $('#otp-error').textContent = 'The verification response was incomplete. Request a new code and try again.';
      return;
    }
    var auth = pendingAuth;
    if (auth.type === 'reset') {
      var resetUsers = readJSON(KEY_USERS, {});
      if (!resetUsers[auth.email]) {
        pendingAuth = null;
        otpBusy = false;
        setOtpCooldown(0);
        setOtpVerifyCooldown(0);
        showResetEmailForm(auth.email);
        $('#reset-error').textContent = 'This account is no longer saved on this device. Check the email address and try again.';
        return;
      }
      otpBusy = false;
      setOtpCooldown(0);
      setOtpVerifyCooldown(0);
      $('#otp-step').hidden = true;
      $('#panel-reset-password').hidden = false;
      $('#reset-password-error').textContent = '';
      $('#reset-new-password').value = '';
      $('#reset-confirm-password').value = '';
      $('#reset-new-password').focus();
      return;
    }
    if (auth.type === 'signup') {
      var users = readJSON(KEY_USERS, {});
      if (users[auth.email]) {
        $('#otp-step').hidden = true;
        $('.tabs').hidden = false;
        switchAuthTab('signup');
        setFieldError($('#signup-email'), $('#signup-email-error'), 'An account with this email already exists on this device. Log in instead.');
        pendingAuth = null;
        return;
      }
      if (!writeJSON(KEY_DATA_PREFIX + auth.email, defaultData(auth.conditions, auth.loc, auth.custom))) {
        $('#otp-status').textContent = '';
        $('#otp-error').textContent = 'The code was verified, but this browser could not save your account. Free up browser storage, then request a new code and try again.';
        return;
      }
      users[auth.email] = auth.user;
      if (!writeJSON(KEY_USERS, users)) {
        try { localStorage.removeItem(KEY_DATA_PREFIX + auth.email); } catch (e) { /* storage cleanup is best effort */ }
        $('#otp-status').textContent = '';
        $('#otp-error').textContent = 'The code was verified, but this browser could not save your account. Free up browser storage, then request a new code and try again.';
        return;
      }
      $('#panel-signup').reset();
      signupPicker.set([], []);
    }
    pendingAuth = null;
    otpBusy = false;
    setOtpCooldown(0);
    setOtpVerifyCooldown(0);
    $('#otp-step').hidden = true;
    $('.tabs').hidden = false;
    $('#otp-code').value = '';
    startSession(auth.email, verifiedAt);
    if (auth.type === 'signup' && state.user) toast('Email verified. Account created.');
  }

  function bindAuth() {
    fillStateSelect($('#signup-state'), '', 'Choose state');
    signupPicker = makePicker('signup-picker');
    $('#tab-login').addEventListener('click', function () { switchAuthTab('login'); });
    $('#tab-signup').addEventListener('click', function () { switchAuthTab('signup'); });
    $('.tabs').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        var toSignup = $('#tab-login').classList.contains('is-active');
        switchAuthTab(toSignup ? 'signup' : 'login');
        (toSignup ? $('#tab-signup') : $('#tab-login')).focus();
        e.preventDefault();
      }
    });
    $all('[data-goto-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        switchAuthTab(b.getAttribute('data-goto-tab'));
        $('#signup-name').focus();
      });
    });
    $('#forgot-password').addEventListener('click', function () {
      $('#login-error').textContent = '';
      $('#login-success').textContent = '';
      showResetEmailForm($('#login-email').value.trim());
    });
    $('#reset-back-login').addEventListener('click', function () {
      $('#reset-error').textContent = '';
      $('.tabs').hidden = false;
      switchAuthTab('login');
    });

    $('#panel-reset').addEventListener('submit', function (e) {
      e.preventDefault();
      var emailEl = $('#reset-email');
      var email = normEmail(emailEl.value);
      $('#reset-error').textContent = '';
      if (!validEmail(email)) {
        setFieldError(emailEl, $('#reset-email-error'), 'Enter a valid email address.');
        return;
      }
      setFieldError(emailEl, $('#reset-email-error'), '');
      var users = readJSON(KEY_USERS, {});
      if (!users[email]) {
        $('#reset-error').textContent = 'No account on this device uses that email. Check the spelling or sign up.';
        return;
      }
      beginOtp('reset', { email: email });
    });

    $('#panel-reset-password').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!pendingAuth || pendingAuth.type !== 'reset') return;
      var passwordEl = $('#reset-new-password');
      var confirmEl = $('#reset-confirm-password');
      var password = passwordEl.value;
      var confirmation = confirmEl.value;
      var valid = true;
      $('#reset-password-error').textContent = '';
      if (password.length < 8) {
        setFieldError(passwordEl, $('#reset-new-password-error'), 'Use at least 8 characters.');
        valid = false;
      } else {
        setFieldError(passwordEl, $('#reset-new-password-error'), '');
      }
      if (confirmation !== password || !confirmation) {
        setFieldError(confirmEl, $('#reset-confirm-password-error'), 'Enter the same password in both fields.');
        valid = false;
      } else {
        setFieldError(confirmEl, $('#reset-confirm-password-error'), '');
      }
      if (!valid) return;

      var email = pendingAuth.email;
      var users = readJSON(KEY_USERS, {});
      if (!users[email]) {
        $('#reset-password-error').textContent = 'This account is no longer saved on this device. Start the reset again.';
        return;
      }
      var salt = randomSalt();
      hashPassword(password, salt).then(function (hash) {
        users[email].salt = salt;
        users[email].hash = hash;
        if (!writeJSON(KEY_USERS, users)) return;
        pendingAuth = null;
        passwordEl.value = '';
        confirmEl.value = '';
        $('#panel-reset-password').hidden = true;
        $('.tabs').hidden = false;
        switchAuthTab('login');
        $('#login-email').value = email;
        $('#login-password').value = '';
        $('#login-error').textContent = '';
        $('#login-success').textContent = 'Your password has been reset. Log in with your new password.';
      });
    });

    $('#panel-login').addEventListener('submit', function (e) {
      e.preventDefault();
      var emailEl = $('#login-email'), pwEl = $('#login-password');
      var email = normEmail(emailEl.value), pw = pwEl.value;
      var ok = true;
      $('#login-error').textContent = '';
      $('#login-success').textContent = '';
      if (!validEmail(email)) { setFieldError(emailEl, $('#login-email-error'), 'Enter a valid email address.'); ok = false; }
      else setFieldError(emailEl, $('#login-email-error'), '');
      if (!pw) { setFieldError(pwEl, $('#login-password-error'), 'Enter your password.'); ok = false; }
      else setFieldError(pwEl, $('#login-password-error'), '');
      if (!ok) return;

      var users = readJSON(KEY_USERS, {});
      var user = users[email];
      if (!user) {
        $('#login-error').textContent = 'No account on this device uses that email. Check the spelling or sign up.';
        return;
      }
      hashPassword(pw, user.salt).then(function (h) {
        if (h !== user.hash) {
          $('#login-error').textContent = 'That password is not correct.';
          setFieldError(pwEl, null, 'x');
          return;
        }
        pwEl.value = '';
        beginOtp('login', { email: email });
      });
    });

    $('#panel-signup').addEventListener('submit', function (e) {
      e.preventDefault();
      var nameEl = $('#signup-name'), emailEl = $('#signup-email'), pwEl = $('#signup-password');
      var name = nameEl.value.trim(), email = normEmail(emailEl.value), pw = pwEl.value;
      var picked = signupPicker.get();
      var conditions = $all('#panel-signup input[name="conditions"]:checked').map(function (c) { return c.value; }).concat(picked.ids);
      var stateEl = $('#signup-state');
      var loc = { state: stateEl.value, area: $('#signup-area').value.trim().slice(0, 60) };
      var ok = true;
      $('#signup-error').textContent = '';

      if (name.length < 2) { setFieldError(nameEl, $('#signup-name-error'), 'Enter your full name.'); ok = false; }
      else setFieldError(nameEl, $('#signup-name-error'), '');
      if (!validEmail(email)) { setFieldError(emailEl, $('#signup-email-error'), 'Enter a valid email address.'); ok = false; }
      else setFieldError(emailEl, $('#signup-email-error'), '');
      if (pw.length < 8) { setFieldError(pwEl, $('#signup-password-error'), 'Use at least 8 characters.'); ok = false; }
      else setFieldError(pwEl, $('#signup-password-error'), '');
      if (!loc.state) { setFieldError(stateEl, $('#signup-state-error'), 'Choose your state.'); ok = false; }
      else setFieldError(stateEl, $('#signup-state-error'), '');
      if (conditions.length === 0) { $('#signup-error').textContent = 'Choose at least one thing to track: daily wellness or a condition.'; ok = false; }
      if (!ok) return;

      var users = readJSON(KEY_USERS, {});
      if (users[email]) {
        setFieldError(emailEl, $('#signup-email-error'), 'An account with this email already exists on this device. Log in instead.');
        return;
      }
      var salt = randomSalt();
      hashPassword(pw, salt).then(function (h) {
        pwEl.value = '';
        beginOtp('signup', {
          email: email,
          user: { name: name, email: email, salt: salt, hash: h, created: Date.now() },
          conditions: conditions,
          loc: loc,
          custom: picked.customs
        });
      });
    });

    $('#otp-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!pendingAuth || otpBusy || Date.now() < otpVerifyCooldownUntil) return;
      var code = $('#otp-code').value.trim();
      $('#otp-error').textContent = '';
      if (!/^\d{6}$/.test(code)) {
        $('#otp-error').textContent = 'Enter the 6-digit code from your email.';
        return;
      }
      otpBusy = true;
      $('#otp-submit').disabled = true;
      $('#otp-resend').disabled = true;
      $('#otp-cancel').disabled = true;
      $('#otp-status').textContent = 'Verifying code…';
      fetch('/api/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pendingAuth.email, code: code })
      }).then(readApiPayload).then(function (payload) {
        $('#otp-status').textContent = '';
        completeOtp(payload);
      }).catch(function (err) {
        $('#otp-status').textContent = '';
        $('#otp-error').textContent = otpRequestError(err);
        if (err.status === 410) setOtpCooldown(0);
        if (err.status === 429) setOtpVerifyCooldown(err.retryAfter || 60);
      }).then(function () {
        otpBusy = false;
        updateOtpResendButton();
        if (!$('#otp-step').hidden) updateOtpSubmitButton();
      });
    });
    $('#otp-code').addEventListener('input', function () {
      updateOtpSubmitButton();
      $('#otp-error').textContent = '';
    });
    $('#otp-resend').addEventListener('click', requestOtpCode);
    $('#otp-cancel').addEventListener('click', cancelOtp);
  }

  function startSession(email, verifiedAt) {
    var users = readJSON(KEY_USERS, {});
    if (!users[email] || typeof verifiedAt !== 'number' || verifiedAt <= 0) { showAuth(); return; }
    if (!writeJSON(KEY_SESSION, { email: email, since: Date.now(), otpVerified: true, verifiedAt: verifiedAt })) {
      showAuth();
      $('#login-error').textContent = 'Email was verified, but this browser could not save your session. Check browser storage and try signing in again.';
      return;
    }
    state.user = users[email];
    state.data = loadData(email);
    migrateBpReadings();
    save();
    $('#auth').hidden = true;
    $('#app').hidden = false;
    var last = null;
    try { last = sessionStorage.getItem(KEY_LAST_VIEW); } catch (e) { last = null; }
    renderAll();
    navigate(last || 'today');
  }

  function logout() {
    cancelBpRest();
    pendingAuth = null;
    otpBusy = false;
    setOtpCooldown(0);
    setOtpVerifyCooldown(0);
    try { localStorage.removeItem(KEY_SESSION); } catch (e) { /* ignore */ }
    try { sessionStorage.removeItem(KEY_LAST_VIEW); } catch (e) { /* ignore */ }
    state.user = null;
    state.data = null;
    showAuth();
    window.scrollTo(0, 0);
  }

  /* ---------- Navigation ---------- */

  function navigate(view) {
    if (['today', 'track', 'help', 'profile'].indexOf(view) === -1) view = 'today';
    state.view = view;
    try { sessionStorage.setItem(KEY_LAST_VIEW, view); } catch (e) { /* ignore */ }
    $all('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + view; });
    $all('.nav-item').forEach(function (n) {
      var on = n.getAttribute('data-nav') === view;
      n.classList.toggle('is-active', on);
      if (on) n.setAttribute('aria-current', 'page');
      else n.removeAttribute('aria-current');
    });
    $all('.top-nav-link').forEach(function (n) {
      var on = n.getAttribute('data-nav') === view;
      n.classList.toggle('is-active', on);
      if (on) n.setAttribute('aria-current', 'page');
      else n.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  function quickRoute(query) {
    var value = String(query || '').trim().toLowerCase();
    var destination = null, target = null, label = '';
    if (/\b(map|location|hospital|clinic|nearby|area)\b/.test(value)) {
      destination = 'help'; target = '#dir-search'; label = 'Hospitals and location';
    } else if (/\b(history|readings|logs)\b/.test(value)) {
      destination = 'track'; target = '#bp-history'; label = 'Blood pressure reading history';
    } else if (/\b(bp|blood pressure|systolic|diastolic|pressure)\b/.test(value)) {
      destination = 'track'; target = '#bp-form'; label = 'Blood pressure check';
    } else if (/\b(profile|settings|account)\b/.test(value)) {
      destination = 'profile'; target = '#profile-name'; label = 'Profile';
    } else if (/\b(condition|conditions|glucose|diabetes)\b/.test(value)) {
      destination = 'track'; target = '#mod-switch'; label = 'Conditions';
    } else if (/\b(today|dashboard|home)\b/.test(value)) {
      destination = 'today'; target = '#today-title'; label = 'Today';
    }
    if (!destination) {
      $('#quick-nav-status').textContent = 'I could not match that request. Try BP check, reading history, map, conditions, or profile.';
      return;
    }
    $('#quick-nav-status').textContent = 'Opening ' + label + '.';
    navigate(destination);
    window.setTimeout(function () {
      var element = $(target);
      if (element) element.scrollIntoView({ behavior: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      if (target === '#bp-form') $('#bp-systolic').focus({ preventScroll: true });
      if (target === '#dir-search') $('#dir-search').focus({ preventScroll: true });
    }, 0);
  }

  function bindQuickNavigation() {
    $('#quick-nav-form').addEventListener('submit', function (e) {
      e.preventDefault();
      quickRoute($('#quick-nav-input').value);
    });
    $('#quick-nav-input').addEventListener('input', function () {
      $('#quick-nav-status').textContent = this.value.trim()
        ? 'Press Go or Enter to open the matching section.'
        : '';
    });
    $all('[data-quick-route]').forEach(function (button) {
      button.addEventListener('click', function () {
        quickRoute(button.getAttribute('data-quick-route'));
      });
    });
  }

  /* ---------- Conditions catalog helpers ---------- */

  var CAT = window.EZRA_CONDITIONS || { list: [], groups: [], custom: function () { return null; } };
  var CAT_BY_ID = {};
  CAT.list.forEach(function (c) { CAT_BY_ID[c.id] = c; });
  var MODULE_LABELS = { diabetes: 'Diabetes', asthma: 'Asthma', period: 'Period' };

  function condDef(id) {
    if (CAT_BY_ID[id]) return CAT_BY_ID[id];
    var c = (state.data && state.data.settings.custom || []).filter(function (x) { return x.id === id; })[0];
    return c ? CAT.custom(c.id, c.name) : null;
  }
  function selectedConds() {
    return state.data.settings.conditions
      .filter(function (id) { return id !== 'wellness'; })
      .map(condDef).filter(Boolean);
  }
  function shortName(name) { return name.replace(/\s*\(.*?\)\s*/g, ' ').trim(); }
  function migrateBpReadings() {
    var readings = state.data.bpReadings;
    state.data.logs.forEach(function (log) {
      var value = log.v && log.v.bp;
      if (!value || readings.some(function (reading) { return reading.sourceLogId === log.id; })) return;
      readings.push({
        id: 'migrated-' + log.id,
        sourceLogId: log.id,
        cond: log.cond,
        ts: log.ts,
        systolic: value.s,
        diastolic: value.d
      });
    });
  }

  function makePicker(rootId) {
    var root = $('#' + rootId);
    var input = $('#' + rootId + '-input');
    var list = $('#' + rootId + '-list');
    var chips = $('#' + rootId + '-chips');
    var sel = [];
    var customs = [];
    var active = -1;
    var opts = [];

    function nameOf(id) {
      if (CAT_BY_ID[id]) return CAT_BY_ID[id].name;
      var c = customs.filter(function (x) { return x.id === id; })[0];
      return c ? c.name : id;
    }
    function renderChips() {
      chips.innerHTML = sel.map(function (id) {
        return '<li><span>' + esc(shortName(nameOf(id))) + '</span><button type="button" data-remove="' + esc(id) + '" aria-label="Remove ' + esc(nameOf(id)) + '">' +
          '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></li>';
      }).join('');
      chips.hidden = sel.length === 0;
    }
    function matches(c, q) {
      if (!q) return true;
      var hay = (c.name + ' ' + (c.aka || '') + ' ' + c.group).toLowerCase();
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    }
    function renderList() {
      var q = input.value.trim().toLowerCase();
      var html = '';
      opts = [];
      CAT.groups.forEach(function (g) {
        var items = CAT.list.filter(function (c) { return c.group === g && matches(c, q); });
        if (!items.length) return;
        html += '<li class="picker-group" role="presentation">' + esc(g) + '</li>';
        items.forEach(function (c) {
          var i = opts.length;
          opts.push({ id: c.id });
          var on = sel.indexOf(c.id) !== -1;
          html += '<li role="option" id="' + rootId + '-opt-' + i + '" data-idx="' + i + '" aria-selected="' + on + '" class="picker-opt' + (on ? ' is-sel' : '') + '">' +
            '<span class="po-check" aria-hidden="true"></span><span>' + esc(c.name) + '</span></li>';
        });
      });
      var exact = CAT.list.some(function (c) { return c.name.toLowerCase() === q; }) ||
        customs.some(function (c) { return c.name.toLowerCase() === q; });
      if (q && !exact) {
        var i2 = opts.length;
        opts.push({ custom: input.value.trim().slice(0, 50) });
        html += '<li class="picker-group" role="presentation">Not on the list?</li>' +
          '<li role="option" id="' + rootId + '-opt-' + i2 + '" data-idx="' + i2 + '" aria-selected="false" class="picker-opt picker-add">' +
          '<span class="po-plus" aria-hidden="true">+</span><span>Add “' + esc(input.value.trim().slice(0, 50)) + '” as my own condition</span></li>';
      }
      if (!opts.length) html = '<li class="picker-none" role="presentation">No match.</li>';
      list.innerHTML = html;
      if (active >= opts.length) active = opts.length - 1;
      highlight();
    }
    function highlight() {
      $all('.picker-opt', list).forEach(function (li) {
        li.classList.toggle('is-active', Number(li.getAttribute('data-idx')) === active);
      });
      if (active >= 0) {
        input.setAttribute('aria-activedescendant', rootId + '-opt-' + active);
        var el = $('#' + rootId + '-opt-' + active);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    }
    function open() {
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      root.classList.add('is-open');
      renderList();
    }
    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      root.classList.remove('is-open');
      active = -1;
    }
    function choose(idx) {
      var o = opts[idx];
      if (!o) return;
      if (o.custom) {
        var name = o.custom;
        var id = 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Date.now().toString(36).slice(-4);
        customs.push({ id: id, name: name });
        sel.push(id);
        input.value = '';
      } else {
        var at = sel.indexOf(o.id);
        if (at === -1) sel.push(o.id); else sel.splice(at, 1);
      }
      renderChips();
      renderList();
      input.focus();
    }

    input.addEventListener('focus', open);
    input.addEventListener('input', function () { active = 0; open(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) open(); active = Math.min(opts.length - 1, active + 1); highlight(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); highlight(); }
      else if (e.key === 'Enter') { if (!list.hidden && active >= 0) { e.preventDefault(); choose(active); } else if (!list.hidden) e.preventDefault(); }
      else if (e.key === 'Escape') { close(); }
      else if (e.key === 'Backspace' && !input.value && sel.length) { sel.pop(); renderChips(); renderList(); }
    });
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest('.picker-opt');
      if (li) choose(Number(li.getAttribute('data-idx')));
    });
    $('.picker-toggle', root).addEventListener('click', function () {
      if (list.hidden) { input.focus(); open(); } else close();
    });
    chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-remove]');
      if (!b) return;
      var id = b.getAttribute('data-remove');
      sel = sel.filter(function (x) { return x !== id; });
      renderChips();
      if (!list.hidden) renderList();
    });
    document.addEventListener('click', function (e) { if (!root.contains(e.target)) close(); });

    renderChips();
    return {
      get: function () {
        return { ids: sel.slice(), customs: customs.filter(function (c) { return sel.indexOf(c.id) !== -1; }) };
      },
      set: function (ids, cust) {
        sel = ids.slice();
        customs = (cust || []).slice();
        input.value = '';
        renderChips();
        close();
      }
    };
  }

  /* ---------- Classifying readings for any condition ---------- */

  var STATUS_RANK = { urgent: 5, high: 4, low: 4, mid: 3, neutral: 1, ok: 0 };

  function classify(m, v, condId, ts) {
    if (v == null || v === '') return null;
    if (m.type === 'bp') {
      var s = v.s, d = v.d;
      if (s >= 180 || d >= 120) return { key: 'urgent', label: 'Very high', msg: m.urgent, urgent: true };
      if (s >= 140 || d >= 90) return { key: 'high', label: 'High' };
      if (s < 90 || d < 60) return { key: 'low', label: 'Low' };
      return { key: 'ok', label: 'In range' };
    }
    if (m.type === 'scale') {
      if (v >= 7) return { key: 'high', label: 'Severe' };
      if (v >= 4) return { key: 'mid', label: 'Moderate' };
      return { key: 'ok', label: 'Mild' };
    }
    if (m.type === 'mood') {
      return [null, { key: 'high', label: 'Very low' }, { key: 'mid', label: 'Low' }, { key: 'neutral', label: 'OK' }, { key: 'ok', label: 'Good' }, { key: 'ok', label: 'Very good' }][v] || null;
    }
    if (m.type === 'yesno') return v === 'yes' ? { key: 'mid', label: 'Yes' } : { key: 'ok', label: 'No' };
    if (m.vl) {
      if (v > 1000) return { key: 'high', label: 'Unsuppressed' };
      if (v > 50) return { key: 'mid', label: 'Suppressed' };
      return { key: 'ok', label: 'Very low' };
    }
    if (m.lowU != null && v < m.lowU) return { key: 'urgent', label: 'Very low', msg: m.urgent, urgent: true };
    if (m.highU != null && v >= m.highU) return { key: 'urgent', label: m.high != null ? 'Very high' : 'Too long', msg: m.urgent, urgent: true };
    if (m.trend) {
      var since = (ts || Date.now()) - m.trend.days * 86400000;
      var prev = state.data.logs.filter(function (l) {
        return l.cond === condId && l.ts >= since && l.ts < (ts || Date.now()) && l.v[m.id] != null;
      }).map(function (l) { return l.v[m.id]; });
      if (prev.length) {
        var gain = v - Math.min.apply(null, prev);
        if (gain >= m.trend.kg) {
          return { key: 'high', label: 'Up ' + gain.toFixed(1) + ' kg',
            msg: 'Your weight is up ' + gain.toFixed(1) + ' kg in ' + m.trend.days + ' days. This can mean fluid build-up. Call your doctor or nurse today.' };
        }
      }
    }
    if (m.low != null && v < m.low) return { key: 'low', label: 'Low' };
    if (m.high != null && v >= m.high) return { key: 'high', label: 'High' };
    if (m.low != null || m.high != null) return { key: 'ok', label: 'In range' };
    return null;
  }

  function fmtVal(m, v) {
    if (v == null || v === '') return '';
    if (m.type === 'bp') return v.s + '/' + v.d + ' mmHg';
    if (m.type === 'scale') return v + '/10';
    if (m.type === 'mood') return ['', 'Very low', 'Low', 'OK', 'Good', 'Very good'][v];
    if (m.type === 'yesno') return v === 'yes' ? 'Yes' : 'No';
    return fmtNum(v) + (m.unit ? ' ' + m.unit : '');
  }
  function tagHtml(st) { return st ? '<span class="tag tag-' + st.key + '">' + esc(st.label) + '</span>' : ''; }
  function symName(s) { return typeof s === 'string' ? s : s.n; }
  function symUrgent(s) { return typeof s !== 'string' && !!s.u; }

  var GROUP_ICONS = {
    'Heart and blood pressure': '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor"/>',
    'Blood': '<path d="M12 3.2c3.2 4.1 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.8-6.9 6-11z" fill="currentColor"/>',
    'Lungs and breathing': '<path d="M12 4v7M12 11c-1.5 0-2-2-4-2-2.5 0-4 4-4 8 0 2 1 3 2.5 3 2.5 0 5.5-2 5.5-6M12 11c1.5 0 2-2 4-2 2.5 0 4 4 4 8 0 2-1 3-2.5 3-2.5 0-5.5-2-5.5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'Brain and nerves': '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    'Mental health': '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 14.5c1 1.2 2.1 1.8 3.5 1.8s2.5-.6 3.5-1.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="9.5" cy="10" r="1.2" fill="currentColor"/><circle cx="14.5" cy="10" r="1.2" fill="currentColor"/>',
    'Joints, bones and muscles': '<path d="M7 4.5a2.5 2.5 0 0 0-2.3 3.4A2.5 2.5 0 0 0 7.6 11L13 16.4a2.5 2.5 0 0 0 3.1 2.9 2.5 2.5 0 0 0 3.4-2.3 2.5 2.5 0 0 0-2.8-2.5L11 8.3A2.5 2.5 0 0 0 8.6 5 2.5 2.5 0 0 0 7 4.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    'Eyes': '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
    'Cancer': '<path d="M9 21l3-7 3 7M12 14C9 10 8 8 8 6.5a4 4 0 0 1 8 0C16 8 15 10 12 14z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
  };
  var DEFAULT_ICON = '<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';

  function metricField(m) {
    var id = 'gen-m-' + m.id;
    if (m.type === 'bp') {
      return '<div class="field"><span class="flabel" id="' + id + '-l">' + esc(m.label) + ' <small>mmHg</small></span>' +
        '<div class="bp-row" role="group" aria-labelledby="' + id + '-l">' +
        '<input id="' + id + '-s" type="number" inputmode="numeric" min="50" max="300" placeholder="Top" aria-label="Systolic (top number)">' +
        '<span aria-hidden="true">/</span>' +
        '<input id="' + id + '-d" type="number" inputmode="numeric" min="30" max="200" placeholder="Bottom" aria-label="Diastolic (bottom number)"></div></div>';
    }
    if (m.type === 'scale') {
      var r = '';
      for (var i = 0; i <= 10; i++) r += '<label class="sc-opt"><input type="radio" name="' + id + '" value="' + i + '"><span>' + i + '</span></label>';
      return '<fieldset class="field"><legend>' + esc(m.label) + ' <small>0 none, 10 worst</small></legend><div class="scale-row">' + r + '</div></fieldset>';
    }
    if (m.type === 'mood') {
      var words = ['Very low', 'Low', 'OK', 'Good', 'Very good'];
      return '<fieldset class="field"><legend>' + esc(m.label) + '</legend><div class="seg-group">' + words.map(function (w, i) {
        return '<label class="seg-radio"><input type="radio" name="' + id + '" value="' + (i + 1) + '"><span>' + w + '</span></label>';
      }).join('') + '</div></fieldset>';
    }
    if (m.type === 'yesno') {
      return '<fieldset class="field"><legend>' + esc(m.label) + '</legend><div class="seg-group yn">' +
        '<label class="seg-radio"><input type="radio" name="' + id + '" value="no"><span>No</span></label>' +
        '<label class="seg-radio"><input type="radio" name="' + id + '" value="yes"><span>Yes</span></label></div></fieldset>';
    }
    return '<div class="field"><label for="' + id + '">' + esc(m.label) + (m.lab ? ' <small>lab result</small>' : '') + '</label>' +
      '<div class="unit-input"><input id="' + id + '" type="number" inputmode="decimal" step="' + (m.step || 'any') + '"' +
      (m.min != null ? ' min="' + m.min + '"' : '') + (m.max != null ? ' max="' + m.max + '"' : '') + '>' +
      (m.unit ? '<span>' + esc(m.unit) + '</span>' : '') + '</div></div>';
  }

  function readMetric(m) {
    var id = 'gen-m-' + m.id;
    if (m.type === 'bp') {
      var sRaw = $('#' + id + '-s').value, dRaw = $('#' + id + '-d').value;
      if (sRaw === '' && dRaw === '') return { v: null };
      var s = Number(sRaw), d = Number(dRaw);
      if (!Number.isInteger(s) || !Number.isInteger(d) || s < 50 || s > 300 || d < 30 || d > 200 || d >= s) {
        return { err: 'Enter whole blood pressure numbers in range (systolic 50-300, diastolic 30-200 mmHg), with systolic greater than diastolic.' };
      }
      return { v: { s: s, d: d } };
    }
    if (m.type === 'scale' || m.type === 'mood') {
      var r = $('input[name="' + id + '"]:checked');
      return { v: r ? Number(r.value) : null };
    }
    if (m.type === 'yesno') {
      var y = $('input[name="' + id + '"]:checked');
      return { v: y ? y.value : null };
    }
    var raw = $('#' + id).value.trim();
    if (raw === '') return { v: null };
    var n = parseFloat(raw);
    if (isNaN(n) || (m.min != null && n < m.min) || (m.max != null && n > m.max)) {
      return { err: m.label + ' should be between ' + fmtNum(m.min) + ' and ' + fmtNum(m.max) + (m.unit ? ' ' + m.unit : '') + '.' };
    }
    return { v: n };
  }

  function chartMetric(def) {
    return def.metrics.filter(function (m) { return m.type !== 'yesno'; })
      .filter(function (m) { return state.data.logs.some(function (l) { return l.cond === def.id && l.v[m.id] != null; }); })[0] || null;
  }

  function renderGenericChart(def) {
    var el = $('#gen-chart');
    var m = chartMetric(def);
    if (!m) { el.innerHTML = ''; el.hidden = true; return; }
    var pts = state.data.logs.filter(function (l) { return l.cond === def.id && l.v[m.id] != null; })
      .sort(function (a, b) { return a.ts - b.ts; }).slice(-12);
    var val = function (p) { var x = p.v[m.id]; return m.type === 'bp' ? x.s : x; };
    var top, band = null;
    if (m.type === 'bp') { top = Math.max(200, Math.max.apply(null, pts.map(val))); band = [90, 140]; }
    else if (m.type === 'scale') { top = 10; band = [0, 3.5]; }
    else if (m.type === 'mood') { top = 5; band = [3.5, 5]; }
    else {
      top = Math.max.apply(null, pts.map(val)) * 1.15 || 1;
      if (m.low != null || m.high != null) {
        band = [m.low != null ? m.low : 0, m.high != null ? m.high : top];
        top = Math.max(top, band[1] * 1.1);
      }
    }
    var html = '<div class="bc-plot">';
    if (band) {
      var lo = band[0] / top * 100, hi = Math.min(100, band[1] / top * 100);
      html += '<span class="bc-band" style="bottom:' + lo.toFixed(1) + '%;height:' + (hi - lo).toFixed(1) + '%"></span>';
      if (m.type !== 'scale' && m.type !== 'mood') {
        if (band[1] < top) html += '<span class="bc-tick" style="bottom:' + hi.toFixed(1) + '%">' + band[1] + '</span>';
        if (band[0] > 0) html += '<span class="bc-tick" style="bottom:' + lo.toFixed(1) + '%">' + band[0] + '</span>';
      }
    }
    html += pts.map(function (p) {
      var st = classify(m, p.v[m.id], def.id, p.ts) || { key: 'neutral' };
      return '<span class="bc-col" title="' + esc(fmtVal(m, p.v[m.id]) + ', ' + fmtTime(p.ts)) + '"><span class="bc-bar s-' + st.key + '" style="height:' +
        Math.max(3, val(p) / top * 100).toFixed(1) + '%"></span></span>';
    }).join('') + '</div>';
    var cap = m.label + (m.type === 'bp' ? ' (top number)' : '') + ', last ' + pts.length + ' entr' + (pts.length === 1 ? 'y' : 'ies') + '.';
    if (band && m.type === 'bp') cap += ' Shaded: 90 to 140.';
    html += '<p class="bc-caption">' + esc(cap) + '</p>';
    el.innerHTML = html;
    el.hidden = false;
  }

  function logSummary(def, l) {
    var parts = [], worst = null;
    def.metrics.forEach(function (m) {
      var v = l.v[m.id];
      if (v == null) return;
      parts.push((def.metrics.length > 1 ? m.label + ' ' : '') + fmtVal(m, v));
      var st = classify(m, v, def.id, l.ts);
      if (st && (!worst || STATUS_RANK[st.key] > STATUS_RANK[worst.key])) worst = st;
    });
    if (l.sym && l.sym.some(function (s) { return def.symptoms.some(function (d) { return symName(d) === s && symUrgent(d); }); })) {
      worst = { key: 'urgent', label: 'Warning sign' };
    }
    return { text: parts.join(' · ') || (l.sym && l.sym.length ? 'Symptoms only' : 'Note'), worst: worst };
  }

  function showAlert(urgentMsgs, attnMsgs) {
    var box = $('#gen-alert');
    if (!urgentMsgs.length && !attnMsgs.length) { box.hidden = true; box.innerHTML = ''; return; }
    var urgent = urgentMsgs.length > 0;
    box.className = 'alert ' + (urgent ? 'alert-urgent' : 'alert-attn');
    box.innerHTML = '<p class="alert-title">' + (urgent ? 'This needs attention now' : 'Worth acting on today') + '</p>' +
      '<ul>' + urgentMsgs.concat(attnMsgs).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' +
      (urgent ? '<div class="alert-actions"><a class="btn btn-onurgent" href="tel:112">Call 112</a><button type="button" class="btn btn-ghost-light" data-nav="help">Nearby hospitals</button></div>' : '');
    box.hidden = false;
  }

  function renderGeneric(def, rebuildForm) {
    $('#gen-icon').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GROUP_ICONS[def.group] || DEFAULT_ICON) + '</svg>';
    $('#gen-title').textContent = def.name;
    $('#gen-group').textContent = def.group;
    $('#gen-help-list').innerHTML = def.help.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('');

    if (rebuildForm || $('#gen-form').getAttribute('data-cond') !== def.id) {
      $('#gen-fields').innerHTML = def.metrics.map(metricField).join('');
      $('#gen-symptoms').innerHTML = def.symptoms.map(function (s, i) {
        return '<label class="chip' + (symUrgent(s) ? ' chip-urgent' : '') + '"><input type="checkbox" name="gen-sym" value="' + esc(symName(s)) + '" id="gen-sym-' + i + '"><span>' + esc(symName(s)) + '</span></label>';
      }).join('');
      $('#gen-sym-wrap').hidden = def.symptoms.length === 0;
      $('#gen-notes').value = '';
      $('#gen-error').textContent = '';
      $('#gen-form').setAttribute('data-cond', def.id);
      if (state.alertFor !== def.id) showAlert([], []);
    }
    $('#gen-fine').textContent = def.custom
      ? 'You added this condition yourself, so Ezra does not mark any reading as high or low. Your doctor can tell you what to watch for.'
      : 'Ranges are general references. Your care team may set different targets for you.';

    var logs = state.data.logs.filter(function (l) { return l.cond === def.id; }).sort(function (a, b) { return b.ts - a.ts; });
    var lat = $('#gen-latest');
    if (logs.length) {
      var l = logs[0];
      lat.innerHTML = '<div class="latest-grid">' + def.metrics.filter(function (m) { return l.v[m.id] != null; }).map(function (m) {
        return '<div class="lg-item"><span class="lg-lab">' + esc(m.label) + '</span><span class="lg-val">' + esc(fmtVal(m, l.v[m.id])) + '</span>' + tagHtml(classify(m, l.v[m.id], def.id, l.ts)) + '</div>';
      }).join('') + '</div><p class="latest-meta">Latest entry: ' + esc(fmtTime(l.ts)) + '</p>';
    } else {
      lat.innerHTML = '<p class="latest-empty">No entries yet. Log your first one below.</p>';
    }
    renderGenericChart(def);

    $('#gen-list').innerHTML = logs.length ? logs.slice(0, 12).map(function (l2) {
      var sm = logSummary(def, l2);
      var meta = [fmtTime(l2.ts)];
      if (l2.sym && l2.sym.length) meta.push(l2.sym.join(', '));
      if (l2.notes) meta.push(l2.notes);
      return '<li><span class="log-main">' + esc(sm.text) + ' ' + tagHtml(sm.worst) + '</span>' +
        '<span class="log-meta">' + esc(meta.join(' · ')) + '</span>' +
        '<button type="button" class="log-del" data-del="logs" data-id="' + esc(l2.id) + '">Delete</button></li>';
    }).join('') : '<li class="log-empty">Nothing logged yet.</li>';
  }

  function saveGeneric(def) {
    var err = $('#gen-error');
    err.textContent = '';
    var values = {}, any = false;
    for (var i = 0; i < def.metrics.length; i++) {
      var r = readMetric(def.metrics[i]);
      if (r.err) { err.textContent = r.err; return; }
      if (r.v != null) { values[def.metrics[i].id] = r.v; any = true; }
    }
    var sym = $all('#gen-symptoms input:checked').map(function (c) { return c.value; });
    var notes = $('#gen-notes').value.trim().slice(0, 200);
    if (!any && !sym.length && !notes) { err.textContent = 'Fill in at least one reading, symptom or note.'; return; }

    var now = Date.now();
    var urgentMsgs = [], attnMsgs = [];
    def.metrics.forEach(function (m) {
      if (values[m.id] == null) return;
      var st = classify(m, values[m.id], def.id, now);
      if (!st || !st.msg) return;
      (st.urgent ? urgentMsgs : attnMsgs).push(st.msg);
    });
    var flagged = sym.filter(function (s) { return def.symptoms.some(function (d) { return symName(d) === s && symUrgent(d); }); });
    if (flagged.length) urgentMsgs.push('You noted: ' + flagged.join(', ') + '. This can be a warning sign. Call 112 or go to the nearest hospital now.');

    var logId = uid();
    state.data.logs.push({ id: logId, cond: def.id, ts: now, v: values, sym: sym, notes: notes });
    def.metrics.forEach(function (metric) {
      var value = values[metric.id];
      if (metric.type === 'bp' && value) {
        state.data.bpReadings.push({
          id: uid(), sourceLogId: logId, cond: def.id, ts: now,
          systolic: value.s, diastolic: value.d, source: 'condition'
        });
      }
    });
    save();
    state.alertFor = def.id;
    renderGeneric(def, true);
    showAlert(urgentMsgs, attnMsgs);
    renderToday();
    renderBp();
    toast(urgentMsgs.length ? 'Saved. Please read the warning.' : 'Entry saved.');
    if (urgentMsgs.length || attnMsgs.length) $('#gen-alert').scrollIntoView({ block: 'center' });
  }

  /* ---------- Medicines ---------- */

  function medTaken(dayKey, medId) {
    var d = state.data.days[dayKey];
    return d && d.meds && d.meds[medId] ? d.meds[medId] : 0;
  }
  function medAdherence(med) {
    var taken = 0, due = 0;
    for (var i = 0; i < 7; i++) {
      var d = addDays(new Date(), -i);
      if (d.getTime() < new Date(med.created).setHours(0, 0, 0, 0)) break;
      due += med.times;
      taken += Math.min(med.times, medTaken(dateKey(d), med.id));
    }
    return due ? Math.round(taken / due * 100) : null;
  }
  function renderMeds() {
    var meds = state.data.meds;
    var k = dateKey();
    var dueAll = 0, takenAll = 0;
    $('#med-list').innerHTML = meds.length ? meds.map(function (m) {
      var t = medTaken(k, m.id);
      dueAll += m.times; takenAll += Math.min(t, m.times);
      var cd = condDef(m.cond);
      var doses = '';
      for (var i = 0; i < m.times; i++) {
        var on = i < t;
        doses += '<button type="button" class="dose' + (on ? ' on' : '') + '" data-med="' + esc(m.id) + '" data-dose="' + i + '" aria-pressed="' + on + '" aria-label="' + esc(m.name) + ' dose ' + (i + 1) + (on ? ', taken' : ', not taken') + '">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '<span>' + (m.times === 1 ? 'Taken' : 'Dose ' + (i + 1)) + '</span></button>';
      }
      var adh = medAdherence(m);
      return '<li class="med"><div class="med-top"><div><p class="med-name">' + esc(m.name) + (m.dose ? ' <span>' + esc(m.dose) + '</span>' : '') + '</p>' +
        '<p class="med-sub">' + esc(cd ? shortName(cd.name) : 'General') + (adh != null ? ' · ' + adh + '% of doses this week' : '') + '</p></div>' +
        '<button type="button" class="log-del" data-del="meds" data-id="' + esc(m.id) + '">Remove</button></div>' +
        '<div class="doses">' + doses + '</div></li>';
    }).join('') : '<li class="log-empty">Add the medicines you take, then tick each dose here every day.</li>';
    $('#meds-meta').textContent = meds.length ? takenAll + ' of ' + dueAll + ' doses' : '';
    var opts = '<option value="">General</option>' + selectedConds().map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(shortName(c.name)) + '</option>';
    }).join('');
    var sel = $('#m-cond');
    var keep = sel.value;
    sel.innerHTML = opts;
    sel.value = keep;
  }

  /* ---------- Doctor summary ---------- */

  function stats(nums) {
    if (!nums.length) return null;
    var sum = nums.reduce(function (a, b) { return a + b; }, 0);
    return { n: nums.length, avg: sum / nums.length, min: Math.min.apply(null, nums), max: Math.max.apply(null, nums) };
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function buildSummary() {
    var u = state.user, s = state.data.settings;
    var since = Date.now() - 30 * 86400000;
    var L = [];
    var fmtD = function (d) { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
    L.push('EZRA HEALTH SUMMARY');
    L.push('Name: ' + u.name);
    L.push('Period: ' + fmtD(new Date(since)) + ' to ' + fmtD(new Date()));
    if (s.state) L.push('Location: ' + (s.area ? s.area + ', ' : '') + s.state);
    var conds = selectedConds();
    L.push('Conditions: ' + (conds.length ? conds.map(function (c) { return shortName(c.name); }).join(', ') : 'none listed'));
    L.push('');

    var bpReadings = state.data.bpReadings.filter(function (reading) { return reading.ts >= since; })
      .sort(function (a, b) { return b.ts - a.ts; });
    var bpCheckins = state.data.bpCheckins.filter(function (checkin) { return checkin.ts >= since; })
      .sort(function (a, b) { return b.ts - a.ts; });
    L.push('BLOOD PRESSURE (mmHg)');
    if (bpReadings.length) {
      var sysStats = stats(bpReadings.map(function (reading) { return reading.systolic; }));
      var diaStats = stats(bpReadings.map(function (reading) { return reading.diastolic; }));
      var highCount = bpReadings.filter(function (reading) {
        var status = bpStatusOf(reading);
        return status && (status.key === 'high' || status.key === 'urgent');
      }).length;
      L.push('- ' + bpReadings.length + ' monitor readings. Average ' + Math.round(sysStats.avg) + '/' + Math.round(diaStats.avg) +
        ', highest ' + sysStats.max + '/' + diaStats.max + '. ' + highCount + ' high or very high.');
      L.push('- Latest: ' + bpReadings[0].systolic + '/' + bpReadings[0].diastolic + ' mmHg, ' +
        bpStatusOf(bpReadings[0]).label + ', ' + fmtD(new Date(bpReadings[0].ts)) + '.');
      L.push('- Recent entries: ' + bpReadings.slice(0, 10).map(function (reading) {
        return reading.systolic + '/' + reading.diastolic + ' mmHg (' + bpStatusOf(reading).label + ', ' +
          fmtD(new Date(reading.ts)) + ')';
      }).join('; ') + '.');
    } else L.push('- No monitor readings in this period.');
    if (bpCheckins.length) {
      L.push('- Guided check-ins: ' + bpCheckins.length + '. These record rest, readiness, or symptoms only; they do not measure blood pressure.');
    }
    L.push('');

    if (hasCond('diabetes')) {
      var g = state.data.glucose.filter(function (x) { return x.ts >= since; });
      L.push('BLOOD GLUCOSE (mg/dL)');
      if (g.length) {
        var gs = stats(g.map(function (x) { return x.value; }));
        var lows = g.filter(function (x) { return glucoseStatus(x.value, x.tag).key === 'low'; }).length;
        var highs = g.filter(function (x) { return glucoseStatus(x.value, x.tag).key === 'high'; }).length;
        var recentGlucose = g.slice().sort(function (a, b) { return b.ts - a.ts; });
        L.push('- ' + gs.n + ' readings. Average ' + Math.round(gs.avg) + ', lowest ' + Math.round(gs.min) + ', highest ' + Math.round(gs.max) + '.');
        L.push('- Latest: ' + Math.round(recentGlucose[0].value) + ' mg/dL, ' + recentGlucose[0].tag + ', ' + fmtD(new Date(recentGlucose[0].ts)) + '.');
        L.push('- Low (below 70): ' + lows + '. High for meal tag: ' + highs + '.');
        L.push('- Recent entries: ' + recentGlucose.slice(0, 10).map(function (x) {
          return Math.round(x.value) + ' mg/dL (' + x.tag + ', ' + glucoseStatus(x.value, x.tag).label + ', ' + fmtD(new Date(x.ts)) + ')';
        }).join('; ') + '.');
      } else L.push('- No readings in this period.');
      L.push('');
    }
    if (hasCond('asthma')) {
      var a = state.data.asthma.filter(function (x) { return x.ts >= since; });
      var puffs = 0, ctrlDays = 0, ctrlTaken = 0;
      for (var i = 0; i < 30; i++) {
        var dd = state.data.days[dateKey(addDays(new Date(), -i))];
        if (dd) { puffs += dd.rescue || 0; if (dd.controller) { ctrlDays++; if (dd.controller === 'taken') ctrlTaken++; } }
      }
      L.push('ASTHMA');
      if (a.length) {
        var as = stats(a.map(function (x) { return x.peak; }));
        var zones = { green: 0, yellow: 0, red: 0 };
        a.forEach(function (x) { if (x.zone) zones[x.zone]++; });
        L.push('- Peak flow: ' + as.n + ' readings, average ' + Math.round(as.avg) + ' L/min, lowest ' + as.min + '.' + (s.peakBest ? ' Personal best ' + s.peakBest + '.' : ''));
        L.push('- Zones: green ' + zones.green + ', yellow ' + zones.yellow + ', red ' + zones.red + '.');
      } else L.push('- No peak flow readings in this period.');
      L.push('- Rescue inhaler puffs: ' + puffs + ' in 30 days.');
      if (ctrlDays) L.push('- Controller inhaler marked taken on ' + ctrlTaken + ' of ' + ctrlDays + ' days recorded.');
      L.push('');
    }
    if (hasCond('period')) {
      L.push('PERIOD');
      L.push('- Last period started: ' + (s.lastPeriodStart ? fmtDate(s.lastPeriodStart) : 'not recorded') + '. Cycle length set to ' + s.cycleLength + ' days.');
      var pe = state.data.period.filter(function (x) { return parseKey(x.date).getTime() >= since; });
      if (pe.length) L.push('- Flow logged on ' + pe.length + ' days: ' + pe.map(function (x) { return x.flow; }).join(', ') + '.');
      L.push('');
    }
    conds.filter(function (c) { return !c.module; }).forEach(function (c) {
      var logs = state.data.logs.filter(function (l) { return l.cond === c.id && l.ts >= since; });
      L.push(shortName(c.name).toUpperCase());
      if (!logs.length) { L.push('- No entries in this period.'); L.push(''); return; }
      L.push('- ' + logs.length + (logs.length === 1 ? ' entry.' : ' entries.'));
      c.metrics.forEach(function (m) {
        if (m.type === 'bp') return;
        if (m.type === 'yesno') {
          var vals = logs.filter(function (l) { return l.v[m.id] != null; });
          if (vals.length) L.push('- ' + m.label + ': yes on ' + vals.filter(function (l) { return l.v[m.id] === 'yes'; }).length + ' of ' + vals.length + ' entries.');
        } else if (m.type === 'mood') {
          var mvals = logs.filter(function (l) { return l.v[m.id] != null; });
          var ms = stats(mvals.map(function (l) { return l.v[m.id]; }));
          if (ms) L.push('- Mood (1 very low to 5 very good): average ' + r1(ms.avg) + ', lowest ' + ms.min + '.');
        } else {
          var nvals = logs.filter(function (l) { return l.v[m.id] != null; });
          var ns = stats(nvals.map(function (l) { return l.v[m.id]; }));
          if (ns) {
            var last = nvals.sort(function (x, y) { return y.ts - x.ts; })[0];
            L.push('- ' + m.label + ': latest ' + fmtVal(m, last.v[m.id]) + ' (' + fmtD(new Date(last.ts)) + ')' +
              (ns.n > 1 ? ', average ' + r1(ns.avg) + ', range ' + r1(ns.min) + ' to ' + r1(ns.max) : '') + (m.unit && m.type !== 'scale' && ns.n > 1 ? ' ' + m.unit : '') + '.');
          }
        }
      });
      var counts = {};
      logs.forEach(function (l) { (l.sym || []).forEach(function (x) { counts[x] = (counts[x] || 0) + 1; }); });
      var top = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x]; }).slice(0, 6);
      if (top.length) L.push('- Symptoms noted: ' + top.map(function (x) { return x + ' (' + counts[x] + ')'; }).join(', ') + '.');
      L.push('');
    });
    if (state.data.meds.length) {
      L.push('MEDICINES');
      state.data.meds.forEach(function (m) {
        var due = 0, tk = 0;
        for (var i = 0; i < 30; i++) {
          var d = addDays(new Date(), -i);
          if (d.getTime() < new Date(m.created).setHours(0, 0, 0, 0)) break;
          due += m.times; tk += Math.min(m.times, medTaken(dateKey(d), m.id));
        }
        L.push('- ' + m.name + (m.dose ? ' ' + m.dose : '') + ', ' + m.times + ' time' + (m.times > 1 ? 's' : '') + ' a day. Doses ticked: ' + tk + ' of ' + due + (due ? ' (' + Math.round(tk / due * 100) + '%)' : '') + '.');
      });
      L.push('');
    }
    if (hasCond('wellness')) {
      var st2 = [], sl = [];
      for (var j = 0; j < 30; j++) {
        var dw = state.data.days[dateKey(addDays(new Date(), -j))];
        if (dw && dw.steps) st2.push(dw.steps);
        if (dw && dw.sleep != null) sl.push(dw.sleep);
      }
      L.push('DAILY WELLNESS');
      var a1 = stats(st2), a2 = stats(sl);
      L.push('- Steps: ' + (a1 ? 'average ' + fmtNum(Math.round(a1.avg)) + ' on ' + a1.n + ' days logged' : 'not logged') + '.');
      L.push('- Sleep: ' + (a2 ? 'average ' + r1(a2.avg) + ' hours on ' + a2.n + ' nights logged' : 'not logged') + '.');
      L.push('');
    }
    L.push('Recorded by the patient in Ezra. Not a clinical record.');
    return L.join('\n');
  }

  function exportBpCsv() {
    if (!state.data) return;
    var rows = [['Date/Time', 'Type', 'Systolic (mmHg)', 'Diastolic (mmHg)', 'Status', 'Details']];
    state.data.bpReadings.slice().sort(function (a, b) { return b.ts - a.ts; }).forEach(function (r) {
      var st = bpStatusOf(r);
      rows.push([
        new Date(r.ts).toISOString(),
        'Monitor Reading',
        r.systolic,
        r.diastolic,
        st ? st.label : '',
        r.source === 'condition' ? 'Logged from condition tracker' : 'Manual entry'
      ]);
    });
    state.data.bpCheckins.slice().sort(function (a, b) { return b.ts - a.ts; }).forEach(function (c) {
      rows.push([
        new Date(c.ts).toISOString(),
        'Guided Check-In (No BP measured)',
        '',
        '',
        'Guided check-in',
        'Ready: ' + ((c.readiness && c.readiness.join('; ')) || 'None') +
        ' | Symptoms: ' + ((c.symptoms && c.symptoms.join('; ')) || 'None')
      ]);
    });
    if (rows.length === 1) {
      toast('No BP readings or check-ins to export yet.');
      return;
    }
    var csv = rows.map(function (row) { return row.map(csvCell).join(','); }).join('\n');
    if (!window.URL || typeof window.URL.createObjectURL !== 'function') {
      toast('CSV download is not supported in this browser.');
      return;
    }
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = window.URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'ezra-bp-history-' + dateKey() + '.csv';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 0);
    toast('BP CSV exported.');
  }

  /* ---------- Rendering ---------- */

  var NG = window.EZRA_NG || { states: {}, zones: {}, hospitals: [], updated: '' };
  var STATE_NAMES = Object.keys(NG.states).sort();
  var NEED_LABELS = { emergency: '24/7 A&E', diabetes: 'Diabetes', asthma: 'Asthma and lungs', obgyn: 'OB-GYN', specialist: 'specialist', general: 'General' };
  var COST_LABELS = { 1: 'Lower cost', 2: 'Moderate cost', 3: 'Higher cost' };

  function fillStateSelect(sel, value, placeholder) {
    var html = placeholder ? '<option value="">' + esc(placeholder) + '</option>' : '';
    html += STATE_NAMES.map(function (n) {
      return '<option value="' + esc(n) + '"' + (n === value ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
    sel.innerHTML = html;
    if (value) sel.value = value;
  }

  function renderAll() {
    var s = state.data.settings;
    $('#topbar-loc-text').textContent = s.state ? (s.area ? s.area + ', ' : '') + s.state : 'Set location';
    renderToday();
    renderTrack();
    renderBp();
    renderDirectory();
    renderProfile();
  }

  function dayHasActivity(key) {
    var d = state.data.days[key];
    if (d) {
      if ((d.steps || 0) > 0 || (d.water || 0) > 0 || d.sleep != null || d.controller || (d.rescue || 0) > 0) return true;
      if (d.meds && Object.keys(d.meds).some(function (m) { return d.meds[m] > 0; })) return true;
    }
    var match = function (arr) {
      return arr.some(function (x) { return x.ts ? dateKey(new Date(x.ts)) === key : x.date === key; });
    };
    return match(state.data.glucose) || match(state.data.asthma) || match(state.data.period) ||
      match(state.data.logs) || match(state.data.bpReadings) || match(state.data.bpCheckins);
  }

  function stepGoalMet(key) {
    var d = state.data.days[key];
    return !!d && (d.steps || 0) >= state.data.settings.stepsGoal;
  }
  function computeStreak() {
    var d = new Date();
    if (!stepGoalMet(dateKey(d))) d = addDays(d, -1);
    var count = 0;
    while (stepGoalMet(dateKey(d)) && count < 3660) {
      count++;
      d = addDays(d, -1);
    }
    return count;
  }
  function updateStepRewards(streak) {
    var stars = state.data.stars;
    var newStars = 0;
    function award(key, label) {
      if (stars.some(function (star) { return star.key === key; })) return;
      stars.push({ key: key, label: label, ts: Date.now() });
      newStars++;
    }
    if (stepGoalMet(dateKey())) award('goal-' + dateKey(), 'Daily step goal');
    [3, 7, 14, 30].forEach(function (milestone) {
      if (streak >= milestone) award('streak-' + milestone, milestone + '-day streak');
    });
    if (newStars) {
      save();
      toast('Golden Star unlocked.');
    }
  }
  function nextStarMilestone(streak) {
    var milestones = [3, 7, 14, 30];
    for (var i = 0; i < milestones.length; i++) if (streak < milestones[i]) return milestones[i];
    return (Math.floor(streak / 30) + 1) * 30;
  }

  function setMeter(id, value, goal) {
    var pct = goal > 0 ? Math.min(100, Math.round((value / goal) * 100)) : 0;
    var el = $(id);
    el.setAttribute('aria-valuenow', String(pct));
    el.setAttribute('aria-valuetext', pct + '% of goal');
    el.querySelector('span').style.width = pct + '%';
    el.classList.toggle('is-full', pct >= 100);
    return pct;
  }

  function weekBars(el, field, goal, fmt) {
    var max = goal;
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var d = addDays(new Date(), -i);
      var rec = state.data.days[dateKey(d)] || {};
      var v = rec[field] || 0;
      if (v > max) max = v;
      days.push({ v: v, lab: d.toLocaleDateString('en-US', { weekday: 'narrow' }), full: d.toLocaleDateString('en-US', { weekday: 'long' }), today: i === 0 });
    }
    var goalPct = max > 0 ? (goal / max) * 100 : 0;
    el.innerHTML = '<div class="mc-plot"><span class="mc-goal" style="bottom:' + goalPct.toFixed(1) + '%"><em>Goal</em></span>' +
      days.map(function (d) {
        var h = max > 0 ? Math.max(d.v > 0 ? 4 : 0, (d.v / max) * 100) : 0;
        var cls = 'mc-bar' + (d.v >= goal ? ' met' : '') + (d.today ? ' today' : '');
        return '<span class="mc-col" title="' + esc(d.full + ': ' + fmt(d.v)) + '"><span class="' + cls + '" style="height:' + h.toFixed(1) + '%"></span></span>';
      }).join('') + '</div><div class="mc-axis">' +
      days.map(function (d) { return '<span' + (d.today ? ' class="today"' : '') + '>' + esc(d.lab) + '</span>'; }).join('') + '</div>';
  }

  function renderToday() {
    var s = state.data.settings;
    var t = state.data.days[dateKey()] || {};
    var first = state.user.name.split(/\s+/)[0];
    var h = new Date().getHours();
    var part = h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');
    $('#greeting').textContent = part + ', ' + first + '.';
    $('#today-label').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

    $('#v-steps').textContent = fmtNum(t.steps || 0);
    $('#v-water').textContent = fmtNum(t.water || 0);
    $('#v-sleep').textContent = t.sleep != null ? String(t.sleep) : '0';
    $('#vitals').hidden = !hasCond('wellness');

    var streak = computeStreak();
    updateStepRewards(streak);
    $('#streak-count').textContent = String(streak);
    var html = '';
    for (var i = 6; i >= 0; i--) {
      var d = addDays(new Date(), -i);
      var k = dateKey(d);
      var on = dayHasActivity(k);
      var full = d.toLocaleDateString('en-US', { weekday: 'long' }) + (on ? ': logged' : ': nothing logged');
      html += '<span class="wk' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '" title="' + esc(full) + '"><i></i><b aria-hidden="true">' +
        esc(d.toLocaleDateString('en-US', { weekday: 'narrow' })) + '</b><span class="sr-only">' + esc(full) + '</span></span>';
    }
    $('#streak-week').innerHTML = html;

    renderMeds();
    renderBpm();
    var wellOn = hasCond('wellness');
    $('#wellness-block').hidden = !wellOn;
    $('#wellness-off').hidden = wellOn;
    if (!wellOn) return;

    $('#steps-total').textContent = fmtNum(t.steps || 0);
    $('#steps-goal').textContent = fmtNum(s.stepsGoal);
    $('#steps-pct').textContent = setMeter('#steps-meter', t.steps || 0, s.stepsGoal) + '% of goal';
    weekBars($('#steps-chart'), 'steps', s.stepsGoal, function (v) { return fmtNum(v) + ' steps'; });
    var nextMilestone = nextStarMilestone(streak);
    var previousMilestone = nextMilestone > 30 ? Math.floor(streak / 30) * 30 :
      ([3, 7, 14, 30].filter(function (n) { return n <= streak; }).pop() || 0);
    var milestoneProgress = Math.min(100, Math.round((streak - previousMilestone) / Math.max(1, nextMilestone - previousMilestone) * 100));
    $('#star-progress').innerHTML = '<div class="star-line"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L2.9 9.4l6.3-.9z"/></svg><strong>' +
      state.data.stars.length + '</strong> Golden Stars unlocked</div><p>' + (stepGoalMet(dateKey()) ? 'Daily step goal reached today.' : fmtNum(t.steps || 0) + ' of ' + fmtNum(s.stepsGoal) + ' steps today.') +
      ' Progress to a ' + nextMilestone + '-day streak star: ' + milestoneProgress + '%.</p><div class="meter" role="progressbar" aria-label="Progress to next streak star" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + milestoneProgress + '"><span style="width:' + milestoneProgress + '%"></span></div>';

    $('#water-total').textContent = fmtNum(t.water || 0);
    $('#water-goal').textContent = fmtNum(s.waterGoal);
    var water = t.water || 0;
    var waterPct = s.waterGoal > 0 ? Math.min(100, Math.round(water / s.waterGoal * 100)) : 0;
    $('#water-pct').textContent = waterPct + '% of goal';
    setMeter('#water-meter', water, s.waterGoal);
    $('#water-status').textContent = water >= s.waterGoal ? 'Daily target complete.' : fmtNum(Math.max(0, s.waterGoal - water)) + ' ml to daily target.';
    var cells = Math.min(16, Math.max(1, Math.round(s.waterGoal / 250)));
    var filled = Math.min(cells, Math.floor(water / 250));
    var g = '';
    for (var c = 0; c < cells; c++) g += '<span class="glass' + (c < filled ? ' full' : '') + '"></span>';
    var gl = $('#water-glasses');
    gl.innerHTML = g;
    gl.setAttribute('aria-label', filled + ' of ' + cells + ' glasses of 250 ml');

    $('#sleep-total').textContent = t.sleep != null ? String(t.sleep) : '0';
    $('#sleep-goal').textContent = String(s.sleepGoal);
    weekBars($('#sleep-chart'), 'sleep', s.sleepGoal, function (v) { return v + ' h'; });
  }

  function bpmStatus(value) {
    if (value < 60) return { key: 'low', label: 'Low' };
    if (value <= 100) return { key: 'ok', label: 'Normal' };
    if (value <= 120) return { key: 'elevated', label: 'Elevated' };
    return { key: 'high', label: 'High' };
  }
  function renderBpm() {
    var sorted = state.data.bpm.slice().sort(function (a, b) { return b.ts - a.ts; });
    var latest = sorted[0];
    var entered = parseInt($('#bpm-input').value, 10);
    var live = tapEstimate || (entered >= 25 && entered <= 250 ? entered : (latest ? latest.value : null));
    var wave = $('#heartbeat-wave');
    var path = '';
    for (var i = 0; i < 10; i++) {
      var x = i * 90;
      path += 'M' + x + ' 40h18l7-1 6-4 5 10 7-30 8 42 7-16 7-1h25';
    }
    wave.setAttribute('d', path);
    wave.style.animationDuration = live ? (60 / live).toFixed(2) + 's' : '1s';
    var number = $('#bpm-latest');
    var status = $('#bpm-status');
    if (live) {
      number.textContent = String(Math.round(live));
      var classification = bpmStatus(live);
      status.textContent = tapEstimate ? 'Tap estimate: ' + classification.label : classification.label;
      status.className = 'head-meta bpm-' + classification.key;
    } else {
      number.textContent = '--';
      status.textContent = 'No reading';
      status.className = 'head-meta';
    }
    var lastWeek = sorted.filter(function (r) { return r.ts >= Date.now() - 7 * 86400000; });
    var average = lastWeek.length ? Math.round(lastWeek.reduce(function (sum, r) { return sum + r.value; }, 0) / lastWeek.length) : null;
    $('#bpm-trend').textContent = average ? '7-day average ' + average + ' bpm (' + lastWeek.length + ' logged)' : '';
    var list = sorted.slice(0, 8);
    $('#bpm-list').innerHTML = list.length ? list.map(function (r) {
      var c = bpmStatus(r.value);
      return '<li><span class="log-main">' + r.value + ' bpm <span class="tag tag-' + c.key + '">' + c.label + '</span></span>' +
        '<span class="log-meta">' + esc(r.source === 'tap' ? 'Tap estimate' : 'Manual') + ' · ' + esc(fmtTime(r.ts)) + '</span>' +
        '<button type="button" class="log-del" data-del="bpm" data-id="' + esc(r.id) + '">Delete</button></li>';
    }).join('') : '<li class="log-empty">No BPM readings logged.</li>';
    if (latest && !tapEstimate && document.activeElement !== $('#bpm-input')) $('#bpm-input').value = String(latest.value);
  }

  function bpMetricDefinition() {
    var def = CAT_BY_ID.hypertension;
    return def ? def.metrics.filter(function (metric) { return metric.type === 'bp'; })[0] : null;
  }
  function bpStatusOf(reading) {
    var metric = bpMetricDefinition();
    return metric ? classify(metric, { s: reading.systolic, d: reading.diastolic }, 'hypertension', reading.ts) : null;
  }
  function addBpSummaryItem(root, label, value, status) {
    var item = document.createElement('div');
    item.className = 'bp-summary-item';
    var title = document.createElement('span');
    title.textContent = label;
    var content = document.createElement('strong');
    content.textContent = value;
    item.appendChild(title);
    item.appendChild(content);
    if (status) {
      var tag = document.createElement('span');
      tag.className = 'tag tag-' + status.key;
      tag.textContent = status.label;
      item.appendChild(tag);
    }
    root.appendChild(item);
  }

  function renderBpTrendCanvas(readings) {
    var canvas = $('#bp-trend-canvas');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    var padX = 36, padY = 24;
    ctx.clearRect(0, 0, w, h);

    var pts = readings.slice().sort(function (a, b) { return a.ts - b.ts; }).slice(-10);
    if (pts.length < 2) {
      canvas.hidden = true;
      return;
    }
    canvas.hidden = false;

    var minY = 40, maxY = 200;
    var plotW = w - padX * 2;
    var plotH = h - padY * 2;
    var xAt = function (idx) { return padX + (idx / (pts.length - 1)) * plotW; };
    var yAt = function (val) {
      var clamped = Math.max(minY, Math.min(maxY, Number(val)));
      return padY + plotH - ((clamped - minY) / (maxY - minY)) * plotH;
    };

    ctx.strokeStyle = 'rgba(128, 128, 128, 0.22)';
    ctx.lineWidth = 1;
    [60, 90, 120, 140, 180].forEach(function (level) {
      var y = yAt(level);
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(w - padX, y);
      ctx.stroke();
    });

    function drawSeries(key, stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      pts.forEach(function (pt, idx) {
        var x = xAt(idx), y = yAt(pt[key]);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      pts.forEach(function (pt, idx) {
        var x = xAt(idx), y = yAt(pt[key]);
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    drawSeries('systolic', '#991B1B');
    drawSeries('diastolic', '#0F6CBD');

    ctx.fillStyle = '#6B7280';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Systolic (top) & Diastolic (bottom) - last ' + pts.length + ' readings', padX, 14);
  }

  function renderBp() {
    if (!state.data) return;
    var readings = state.data.bpReadings.slice().sort(function (a, b) { return b.ts - a.ts; });
    var checkins = state.data.bpCheckins.slice().sort(function (a, b) { return b.ts - a.ts; });
    var systolic = stats(readings.map(function (reading) { return Number(reading.systolic); }));
    var diastolic = stats(readings.map(function (reading) { return Number(reading.diastolic); }));
    var summary = $('#bp-summary');
    summary.textContent = '';
    var latest = readings[0];
    addBpSummaryItem(summary, 'Latest reading', latest ? latest.systolic + '/' + latest.diastolic + ' mmHg' : 'No reading yet', latest ? bpStatusOf(latest) : null);
    addBpSummaryItem(summary, 'Average', systolic && diastolic
      ? Math.round(systolic.avg) + '/' + Math.round(diastolic.avg) + ' mmHg'
      : 'No average yet');
    addBpSummaryItem(summary, 'Guided check-ins', String(checkins.length));

    renderBpTrendCanvas(readings);

    var alert = $('#bp-alert');
    var latestStatus = latest ? bpStatusOf(latest) : null;
    if (latestStatus && latestStatus.key === 'urgent') {
      alert.textContent = latestStatus.msg;
      alert.hidden = false;
    } else if (latestStatus && latestStatus.key === 'high') {
      alert.textContent = 'This reading is high. Sit quietly for 5 minutes, repeat it using your monitor instructions, and contact your care team if it remains high.';
      alert.hidden = false;
    } else if (latestStatus && latestStatus.key === 'low') {
      alert.textContent = 'This reading is low. If you feel faint, confused, weak, or unwell, seek urgent medical advice.';
      alert.hidden = false;
    } else {
      alert.textContent = '';
      alert.hidden = true;
    }

    var entries = readings.map(function (reading) {
      return { kind: 'reading', value: reading, ts: reading.ts, status: bpStatusOf(reading) };
    }).concat(checkins.map(function (checkin) {
      return { kind: 'checkin', value: checkin, ts: checkin.ts, status: { key: 'checkin', label: 'Guided check-in' } };
    })).sort(function (a, b) { return b.ts - a.ts; });
    var filter = $('#bp-filter-status').value;
    if (filter !== 'all') entries = entries.filter(function (entry) {
      return filter === 'checkin' ? entry.kind === 'checkin' : entry.kind === 'reading' && entry.status && entry.status.key === filter;
    });

    var list = $('#bp-history-list');
    list.textContent = '';
    if (!entries.length) {
      var empty = document.createElement('li');
      empty.className = 'log-empty';
      empty.textContent = filter === 'all' ? 'No BP readings or guided check-ins yet.' : 'No matching history entries.';
      list.appendChild(empty);
      return;
    }
    entries.forEach(function (entry) {
      var li = document.createElement('li');
      var main = document.createElement('span');
      main.className = 'log-main';
      if (entry.kind === 'reading') {
        main.appendChild(document.createTextNode(entry.value.systolic + '/' + entry.value.diastolic + ' mmHg '));
      } else {
        main.textContent = 'Guided check-in ';
      }
      var tag = document.createElement('span');
      tag.className = 'tag tag-' + entry.status.key;
      tag.textContent = entry.status.label;
      main.appendChild(tag);
      var meta = document.createElement('span');
      meta.className = 'log-meta';
      if (entry.kind === 'reading') {
        meta.textContent = fmtTime(entry.ts) + (entry.value.source === 'condition' ? ' · Condition tracker' : '');
      } else {
        var details = ['60-second rest completed'];
        if (entry.value.readiness && entry.value.readiness.length) details.push('Ready: ' + entry.value.readiness.join(', '));
        if (entry.value.symptoms && entry.value.symptoms.length) details.push('Symptoms: ' + entry.value.symptoms.join(', '));
        else details.push('No listed symptoms');
        meta.textContent = fmtTime(entry.ts) + ' · ' + details.join(' · ') + ' · No BP measured';
      }
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'log-del';
      remove.setAttribute('data-del', entry.kind === 'reading' ? 'bpReadings' : 'bpCheckins');
      remove.setAttribute('data-id', entry.value.id);
      remove.textContent = 'Delete';
      li.appendChild(main);
      li.appendChild(meta);
      li.appendChild(remove);
      list.appendChild(li);
    });
  }

  function updateBpPreview() {
    var systolic = $('#bp-systolic').value;
    var diastolic = $('#bp-diastolic').value;
    var preview = $('#bp-preview');
    if (systolic === '' || diastolic === '') { preview.textContent = ''; return; }
    var reading = { systolic: Number(systolic), diastolic: Number(diastolic), ts: Date.now() };
    if (!isFinite(reading.systolic) || !isFinite(reading.diastolic) || reading.systolic <= reading.diastolic) {
      preview.textContent = 'Enter a valid systolic value greater than the diastolic value.';
      return;
    }
    var status = bpStatusOf(reading);
    preview.textContent = 'Status for ' + reading.systolic + '/' + reading.diastolic + ' mmHg: ' + (status ? status.label : 'Not classified') + '.';
  }
  function startBpRest() {
    if (bpRestTimer) clearInterval(bpRestTimer);
    $('#bp-checkin-form').hidden = true;
    $('#bp-checkin-form').reset();
    $('#bp-checkin-alert').hidden = true;
    $('#bp-checkin-alert').textContent = '';
    bpRestEndsAt = Date.now() + 60000;
    bpRestRemaining = 60;
    $('#bp-rest-start').disabled = true;
    $('#bp-rest-cancel').hidden = false;
    $('#bp-rest-timer').textContent = 'Rest quietly. 60 seconds remaining.';
    bpRestTimer = setInterval(function () {
      var remaining = Math.max(0, Math.ceil((bpRestEndsAt - Date.now()) / 1000));
      if (remaining !== bpRestRemaining) {
        bpRestRemaining = remaining;
        $('#bp-rest-timer').textContent = remaining
          ? 'Rest quietly. ' + remaining + ' seconds remaining.'
          : 'Rest complete. Review the checklist below; this does not measure blood pressure.';
      }
      if (remaining === 0) {
        clearInterval(bpRestTimer);
        bpRestTimer = null;
        $('#bp-rest-start').disabled = false;
        $('#bp-rest-cancel').hidden = true;
        $('#bp-checkin-form').hidden = false;
      }
    }, 250);
  }
  function cancelBpRest() {
    if (bpRestTimer) clearInterval(bpRestTimer);
    bpRestTimer = null;
    bpRestRemaining = 60;
    $('#bp-rest-start').disabled = false;
    $('#bp-rest-cancel').hidden = true;
    $('#bp-checkin-form').hidden = true;
    $('#bp-rest-timer').textContent = 'Rest stopped. Start again when you are ready.';
  }
  function updateBpCheckinAlert() {
    var severe = $all('#bp-checkin-form input[name="bp-symptom"]:checked').some(function (input) {
      return input.value !== 'Dizziness';
    });
    var alert = $('#bp-checkin-alert');
    alert.textContent = severe
      ? 'These symptoms may need emergency care. Call 112 now or go to the nearest hospital.'
      : '';
    alert.hidden = !severe;
  }
  function bindBloodPressure() {
    $('#bp-systolic').addEventListener('input', updateBpPreview);
    $('#bp-diastolic').addEventListener('input', updateBpPreview);
    $('#bp-filter-status').addEventListener('change', renderBp);
    var exportBtn = $('#bp-export-csv');
    if (exportBtn) exportBtn.addEventListener('click', exportBpCsv);
    $('#bp-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var systolicInput = $('#bp-systolic'), diastolicInput = $('#bp-diastolic');
      var systolic = Number(systolicInput.value), diastolic = Number(diastolicInput.value);
      var error = $('#bp-error');
      if (!Number.isInteger(systolic) || systolic < 50 || systolic > 300 ||
          !Number.isInteger(diastolic) || diastolic < 30 || diastolic > 200 || systolic <= diastolic) {
        var message = 'Enter whole numbers in range (systolic 50-300, diastolic 30-200 mmHg), with systolic greater than diastolic.';
        setFieldError(systolicInput, error, message);
        setFieldError(diastolicInput, error, message);
        return;
      }
      setFieldError(systolicInput, error, '');
      setFieldError(diastolicInput, error, '');
      state.data.bpReadings.push({ id: uid(), ts: Date.now(), systolic: systolic, diastolic: diastolic, source: 'manual' });
      if (!save()) {
        state.data.bpReadings.pop();
        return;
      }
      $('#bp-form').reset();
      $('#bp-preview').textContent = '';
      renderBp();
      toast('BP reading saved.');
    });
    $('#bp-rest-start').addEventListener('click', startBpRest);
    $('#bp-rest-cancel').addEventListener('click', cancelBpRest);
    $('#bp-checkin-form').addEventListener('change', updateBpCheckinAlert);
    $('#bp-checkin-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var readiness = $all('#bp-checkin-form input[name="bp-ready"]:checked').map(function (input) { return input.value; });
      var symptoms = $all('#bp-checkin-form input[name="bp-symptom"]:checked').map(function (input) { return input.value; });
      state.data.bpCheckins.push({ id: uid(), ts: Date.now(), readiness: readiness, symptoms: symptoms, restSeconds: 60 });
      if (!save()) {
        state.data.bpCheckins.pop();
        return;
      }
      $('#bp-checkin-form').reset();
      $('#bp-checkin-form').hidden = true;
      $('#bp-checkin-alert').hidden = true;
      $('#bp-rest-timer').textContent = 'Check-in saved. No BP value was measured.';
      renderBp();
      toast('Guided check-in saved.');
      if (symptoms.some(function (symptom) { return symptom !== 'Dizziness'; })) {
        var alert = $('#bp-alert');
        alert.textContent = 'You recorded a severe symptom in your guided check-in. If it is happening now, call 112 or go to the nearest hospital.';
        alert.hidden = false;
      }
    });
  }

  /* Glucose */
  function toDisplay(mgdl, unit) {
    return unit === 'mmol' ? (mgdl / MGDL_PER_MMOL).toFixed(1) : String(Math.round(mgdl));
  }
  function unitLabel() { return state.data.settings.glucoseUnit === 'mmol' ? 'mmol/L' : 'mg/dL'; }
  function glucoseStatus(mgdl, tag) {
    if (mgdl < 70) return { key: 'low', label: 'Low' };
    var limit = (tag === 'Fasting' || tag === 'Pre-Meal') ? 130 : 180;
    if (mgdl <= limit + 0.5) return { key: 'ok', label: 'Target/Normal' };
    var highLimit = (tag === 'Fasting' || tag === 'Pre-Meal') ? 180 : 250;
    if (mgdl <= highLimit + 0.5) return { key: 'elevated', label: 'Elevated' };
    return { key: 'high', label: 'High' };
  }
  function currentMeal() {
    var r = $('#meal-tags input:checked');
    return r ? r.value : 'Fasting';
  }
  function readGlucoseInput() {
    var raw = parseFloat($('#glucose-input').value);
    if (isNaN(raw)) return null;
    return state.data.settings.glucoseUnit === 'mmol' ? raw * MGDL_PER_MMOL : raw;
  }
  function updateGlucosePreview() {
    var mg = readGlucoseInput();
    var el = $('#glucose-preview');
    if (mg == null || mg <= 0) { el.innerHTML = ''; return; }
    var st = glucoseStatus(mg, currentMeal());
    el.innerHTML = 'This reading would be <span class="tag tag-' + st.key + '">' + st.label + '</span>';
  }

  function renderGlucose() {
    var unit = state.data.settings.glucoseUnit;
    $all('[data-unit]').forEach(function (b) {
      var on = b.getAttribute('data-unit') === unit;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $all('.unit-label').forEach(function (l) { l.textContent = unitLabel(); });
    var inp = $('#glucose-input');
    inp.step = unit === 'mmol' ? '0.1' : '1';
    inp.max = unit === 'mmol' ? '40' : '700';

    var sorted = state.data.glucose.slice().sort(function (a, b) { return b.ts - a.ts; });
    var latest = sorted[0];
    var lat = $('#glucose-latest');
    if (latest) {
      var st = glucoseStatus(latest.value, latest.tag);
      lat.innerHTML = '<p class="big-figure"><strong>' + toDisplay(latest.value, unit) + '</strong><span>' + unitLabel() + '</span>' +
        '<span class="tag tag-' + st.key + '">' + st.label + '</span></p><p class="latest-meta">Latest: ' + esc(latest.tag) + ', ' + esc(fmtTime(latest.ts)) + '</p>';
    } else {
      lat.innerHTML = '<p class="latest-empty">No readings yet. Your last 12 readings will chart here.</p>';
    }

    var chart = $('#glucose-chart');
    var pts = sorted.slice(0, 12).reverse();
    if (pts.length) {
      var top = Math.max(250, pts.reduce(function (m, p) { return Math.max(m, p.value); }, 0));
      var bandLo = (70 / top) * 100, bandHi = (180 / top) * 100;
      chart.innerHTML = '<div class="bc-plot"><span class="bc-band" style="bottom:' + bandLo.toFixed(1) + '%;height:' + (bandHi - bandLo).toFixed(1) + '%"></span>' +
        '<span class="bc-tick" style="bottom:' + bandHi.toFixed(1) + '%">' + toDisplay(180, unit) + '</span>' +
        '<span class="bc-tick" style="bottom:' + bandLo.toFixed(1) + '%">' + toDisplay(70, unit) + '</span>' +
        pts.map(function (p) {
          var s2 = glucoseStatus(p.value, p.tag);
          return '<span class="bc-col" title="' + esc(toDisplay(p.value, unit) + ' ' + unitLabel() + ', ' + p.tag + ', ' + fmtTime(p.ts)) + '"><span class="bc-bar s-' + s2.key + '" style="height:' + Math.max(3, (p.value / top) * 100).toFixed(1) + '%"></span></span>';
        }).join('') + '</div><p class="bc-caption">Shaded band: 70 to 180 mg/dL. Last ' + pts.length + ' reading' + (pts.length === 1 ? '' : 's') + '.</p>';
      chart.hidden = false;
    } else {
      chart.innerHTML = '';
      chart.hidden = true;
    }

    var ul = $('#glucose-list');
    var average = sorted.length ? sorted.reduce(function (sum, reading) { return sum + reading.value; }, 0) / sorted.length : null;
    $('#glucose-summary').innerHTML = '<div><span>Average (' + sorted.length + ' readings)</span><strong>' +
      (average == null ? '--' : toDisplay(average, unit) + ' ' + unitLabel()) + '</strong></div><div><span>Latest</span><strong>' +
      (latest ? toDisplay(latest.value, unit) + ' ' + unitLabel() : '--') + '</strong></div>';
    var mealFilter = $('#glucose-filter-meal').value;
    var statusFilter = $('#glucose-filter-status').value;
    var list = sorted.filter(function (g) {
      return (mealFilter === 'all' || g.tag === mealFilter) &&
        (statusFilter === 'all' || glucoseStatus(g.value, g.tag).key === statusFilter);
    }).slice(0, 30);
    if (!list.length) { ul.innerHTML = '<li class="log-empty">Nothing logged yet.</li>'; }
    else {
      ul.innerHTML = list.map(function (g) {
        var s3 = glucoseStatus(g.value, g.tag);
        return '<li><span class="log-main">' + toDisplay(g.value, unit) + ' ' + unitLabel() +
          ' <span class="tag tag-' + s3.key + '">' + s3.label + '</span></span>' +
          '<span class="log-meta">' + esc(g.tag) + ' · ' + esc(fmtTime(g.ts)) + '</span>' +
          '<button type="button" class="log-del" data-del="glucose" data-id="' + esc(g.id) + '">Delete</button></li>';
      }).join('');
    }
    updateGlucosePreview();
  }

  /* Asthma */
  function peakZone(value, best) {
    if (!best || !value) return null;
    var pct = (value / best) * 100;
    if (pct >= 80) return { key: 'green', label: 'Green zone', pct: Math.round(pct) };
    if (pct >= 50) return { key: 'yellow', label: 'Yellow zone', pct: Math.round(pct) };
    return { key: 'red', label: 'Red zone', pct: Math.round(pct) };
  }
  function placeMarker(pct) {
    var m = $('#zg-marker');
    if (pct == null) { m.hidden = true; return; }
    m.hidden = false;
    m.style.left = (Math.min(110, Math.max(0, pct)) / 110 * 100).toFixed(1) + '%';
    m.setAttribute('data-pct', pct + '%');
  }
  function updatePeakPreview() {
    var v = parseFloat($('#peak-input').value);
    var b = parseFloat($('#peak-best').value);
    var el = $('#peak-preview');
    if (isNaN(v) || v <= 0) { el.innerHTML = ''; renderGaugeFromLatest(); return; }
    if (isNaN(b) || b <= 0) { el.innerHTML = '<span class="tag tag-neutral">No zone</span> Enter your personal best to see your zone.'; placeMarker(null); return; }
    var z = peakZone(v, b);
    var advice = z.key === 'red' ? ' Use your rescue inhaler and get medical help now.' :
      (z.key === 'yellow' ? ' Follow the yellow zone steps in your action plan.' : '');
    el.innerHTML = '<span class="tag tag-' + z.key + '">' + z.label + '</span> ' + z.pct + '% of personal best.' + esc(advice);
    placeMarker(z.pct);
  }
  function renderGaugeFromLatest() {
    var best = state.data.settings.peakBest;
    var last = state.data.asthma.slice().sort(function (a, b) { return b.ts - a.ts; })[0];
    if (last && best) placeMarker(Math.round(last.peak / best * 100));
    else placeMarker(null);
  }

  function renderAsthma() {
    var t = state.data.days[dateKey()] || {};
    $all('[data-controller]').forEach(function (b) {
      var on = t.controller === b.getAttribute('data-controller');
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    var puffs = t.rescue || 0;
    $('#rescue-count').textContent = String(puffs);
    $('#rescue-note').textContent = puffs >= 8
      ? 'You have used your rescue inhaler often today. Contact your doctor, or call 112 if breathing is hard.'
      : '';
    var best = state.data.settings.peakBest;
    if (document.activeElement !== $('#peak-best')) $('#peak-best').value = best ? String(best) : '';

    var grid = $('#trigger-list');
    if (!grid.children.length) {
      grid.innerHTML = TRIGGERS.map(function (tr, i) {
        return '<label class="chip"><input type="checkbox" name="trigger" value="' + esc(tr) + '" id="trig-' + i + '"><span>' + esc(tr) + '</span></label>';
      }).join('');
    }
    renderGaugeFromLatest();

    var list = state.data.asthma.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 10);
    var ul = $('#peak-list');
    if (!list.length) { ul.innerHTML = '<li class="log-empty">Nothing logged yet.</li>'; return; }
    ul.innerHTML = list.map(function (r) {
      var z = r.zone ? '<span class="tag tag-' + r.zone + '">' + r.zone.charAt(0).toUpperCase() + r.zone.slice(1) + '</span>' : '<span class="tag tag-neutral">No zone</span>';
      var meta = [fmtTime(r.ts)];
      if (r.triggers && r.triggers.length) meta.push('Triggers: ' + r.triggers.join(', '));
      if (r.notes) meta.push(r.notes);
      return '<li><span class="log-main">' + fmtNum(r.peak) + ' L/min ' + z + '</span>' +
        '<span class="log-meta">' + esc(meta.join(' · ')) + '</span>' +
        '<button type="button" class="log-del" data-del="asthma" data-id="' + esc(r.id) + '">Delete</button></li>';
    }).join('');
  }

  /* Period */
  function renderPeriod() {
    var s = state.data.settings;
    var startEl = $('#period-start'), lenEl = $('#cycle-length');
    startEl.max = dateKey();
    if (document.activeElement !== startEl) startEl.value = s.lastPeriodStart || '';
    if (document.activeElement !== lenEl) lenEl.value = String(s.cycleLength);

    var dayEl = $('#cycle-day'), nextEl = $('#cycle-next'), nextLabel = $('#cycle-next-label');
    var strip = $('#cycle-strip');
    if (s.lastPeriodStart) {
      var start = parseKey(s.lastPeriodStart);
      var now = new Date();
      var day = daysBetween(start, now) + 1;
      var next = addDays(start, s.cycleLength);
      var diff = daysBetween(now, next);
      dayEl.textContent = String(day);
      if (diff > 0) {
        nextEl.textContent = String(diff);
        nextLabel.textContent = 'Days to next period (est. ' + next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ')';
      } else if (diff === 0) {
        nextEl.textContent = '0';
        nextLabel.textContent = 'Next period expected today';
      } else {
        nextEl.textContent = String(-diff);
        nextLabel.textContent = 'Days late against estimate';
      }
      var flows = {};
      state.data.period.forEach(function (p) { flows[p.date] = p.flow; });
      var len = s.cycleLength, cellsHtml = '';
      for (var i = 0; i < len; i++) {
        var dk = dateKey(addDays(start, i));
        var f = flows[dk];
        var cls = 'cs-day' + (f ? ' f-' + f.toLowerCase() : '') + (i + 1 === day ? ' is-today' : '');
        cellsHtml += '<span class="' + cls + '" title="Day ' + (i + 1) + (f ? ': ' + f : '') + '"></span>';
      }
      cellsHtml += '<span class="cs-day cs-next" title="Expected start"></span>';
      strip.innerHTML = '<div class="cs-cells" style="--n:' + (len + 1) + '">' + cellsHtml + '</div>' +
        '<div class="cs-axis"><span>Day 1</span><span>Day ' + Math.round(len / 2) + '</span><span>Next</span></div>';
      strip.hidden = false;
      $('.cycle-key').hidden = false;
    } else {
      dayEl.textContent = '--';
      nextEl.textContent = '--';
      nextLabel.textContent = 'Set your last start date';
      strip.innerHTML = '';
      strip.hidden = true;
      $('.cycle-key').hidden = true;
    }

    var list = state.data.period.slice().sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : b.ts - a.ts); }).slice(0, 10);
    var ul = $('#period-list');
    if (!list.length) { ul.innerHTML = '<li class="log-empty">Nothing logged yet.</li>'; return; }
    ul.innerHTML = list.map(function (p) {
      var meta = fmtDate(p.date) + (p.notes ? ' · ' + p.notes : '');
      return '<li><span class="log-main">' + esc(p.flow) + '</span>' +
        '<span class="log-meta">' + esc(meta) + '</span>' +
        '<button type="button" class="log-del" data-del="period" data-id="' + esc(p.id) + '">Delete</button></li>';
    }).join('');
  }

  var MOD_EL = { diabetes: '#mod-diabetes', asthma: '#mod-asthma', period: '#mod-period' };
  function trackTabs() {
    var tabs = [], seen = {};
    selectedConds().forEach(function (d) {
      var key = d.module || d.id;
      if (seen[key]) return;
      seen[key] = true;
      tabs.push({ key: key, label: d.module ? MODULE_LABELS[d.module] : shortName(d.name), def: d });
    });
    return tabs;
  }
  function renderTrack() {
    var tabs = trackTabs();
    if (!tabs.some(function (t) { return t.key === state.mod; })) state.mod = tabs.length ? tabs[0].key : null;
    var sw = $('#mod-switch');
    sw.hidden = tabs.length < 2;
    sw.innerHTML = tabs.map(function (t) {
      var on = t.key === state.mod;
      return '<button type="button" role="tab" class="mod-tab' + (on ? ' is-on' : '') + '" aria-selected="' + on + '" data-mod="' + esc(t.key) + '">' + esc(t.label) + '</button>';
    }).join('');
    var cur = sw.querySelector('.is-on');
    if (cur && sw.scrollWidth > sw.clientWidth) sw.scrollLeft = Math.max(0, cur.offsetLeft - 24);
    Object.keys(MOD_EL).forEach(function (k) { $(MOD_EL[k]).hidden = k !== state.mod; });
    var tab = tabs.filter(function (t) { return t.key === state.mod; })[0];
    var generic = tab && !tab.def.module;
    $('#mod-generic').hidden = !generic;
    $('#track-empty').hidden = tabs.length > 0;
    $('#summary-btn').hidden = tabs.length === 0 && !state.data.meds.length;
    if (state.mod === 'diabetes') renderGlucose();
    if (state.mod === 'asthma') renderAsthma();
    if (state.mod === 'period') renderPeriod();
    if (generic) renderGeneric(tab.def, false);
  }

  /* Directory */
  function telHref(phone) {
    var p = String(phone).replace(/[^\d+]/g, '');
    if (/^0\d{9,10}$/.test(p)) p = '+234' + p.slice(1);
    return 'tel:' + p;
  }
  function fmtLine(n) {
    if (/^0\d{10}$/.test(n)) return n.slice(0, 4) + ' ' + n.slice(4, 7) + ' ' + n.slice(7);
    return n;
  }
  function mapsHref(h) {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(h.name + ', ' + h.address + (h.state ? ', ' + h.state : '') + ', Nigeria');
  }
  function myNeeds() {
    var m = [];
    selectedConds().forEach(function (d) { if (d.care && m.indexOf(d.care) === -1) m.push(d.care); });
    return m.sort(function (a, b) { return (a === 'specialist') - (b === 'specialist'); });
  }
  function matchesFilters(h) {
    var f = state.dir;
    var need = f.need;
    if (need === 'mine') {
      var m = myNeeds();
      if (m.length && !m.some(function (x) { return h.services.indexOf(x) !== -1; })) return false;
    } else if (need !== 'all' && h.services.indexOf(need) === -1) return false;
    if (f.own !== 'any' && h.own !== f.own) return false;
    if (f.cost && h.cost !== f.cost) return false;
    var query = (f.query || '').trim().toLowerCase();
    if (query && (h.name + ' ' + h.area + ' ' + h.address + ' ' + h.state).toLowerCase().indexOf(query) === -1) return false;
    if (f.type !== 'any') {
      var kind = String(h.kind || '').toLowerCase();
      if (f.type === 'teaching' && kind.indexOf('teaching') === -1) return false;
      if (f.type === 'federal' && kind.indexOf('federal') === -1) return false;
      if (f.type === 'private-hospital' && (h.own !== 'private' || kind.indexOf('hospital') === -1)) return false;
      if (f.type === 'clinic' && kind.indexOf('clinic') === -1) return false;
      if (f.type === 'specialist' && kind.indexOf('specialist') === -1) return false;
    }
    return true;
  }
  function areaScore(h, area) {
    if (!area) return 0;
    var a = area.toLowerCase();
    var hay = (h.area + ' ' + h.address).toLowerCase();
    return hay.indexOf(a) !== -1 ? 1 : 0;
  }
  function sortHospitals(list, area) {
    return list.sort(function (a, b) {
      return (areaScore(b, area) - areaScore(a, area)) ||
        ((b.services.indexOf('emergency') !== -1) - (a.services.indexOf('emergency') !== -1)) ||
        ((b.own === 'public') - (a.own === 'public')) ||
        ((b.phone ? 1 : 0) - (a.phone ? 1 : 0)) ||
        a.name.localeCompare(b.name);
    });
  }
  function hospitalCard(h, area) {
    var tags = h.services.filter(function (x) { return x !== 'general' && x !== 'emergency' && x !== 'specialist'; })
      .map(function (x) { return '<span class="svc">' + esc(NEED_LABELS[x]) + '</span>'; }).join('');
    var near = areaScore(h, area) ? '<span class="badge badge-near">Near ' + esc(area) + '</span>' : '';
    var er = h.services.indexOf('emergency') !== -1 ? '<span class="badge badge-er">24/7 A&amp;E</span>' : '';
    var phone = h.phone
      ? '<p class="h-phone">' + esc(h.phone) + '</p>'
      : '<p class="h-phone none">No verified phone number. In an emergency, call 112.</p>';
    return '<li class="card h-card">' +
      '<div class="h-top"><div><h3>' + esc(h.name) + '</h3><p class="h-kind">' + esc(h.kind) + ' · ' + esc(h.area) + '</p></div>' +
      '<span class="cost" title="' + esc(COST_LABELS[h.cost]) + '" aria-label="' + esc(COST_LABELS[h.cost]) + '">' +
        '<b>' + new Array(h.cost + 1).join('&#8358;') + '</b><i>' + new Array(4 - h.cost).join('&#8358;') + '</i></span></div>' +
      '<div class="h-badges"><span class="badge badge-' + h.own + '">' + (h.own === 'public' ? 'Public' : 'Private') + '</span>' + er + near + '</div>' +
      (tags ? '<div class="h-svcs">' + tags + '</div>' : '') +
      '<address>' + esc(h.address) + '</address>' + phone +
      '<div class="h-actions">' +
        (h.phone ? '<a class="btn btn-primary" href="' + esc(telHref(h.phone)) + '">Call</a>' : '') +
        '<a class="btn btn-secondary" href="' + esc(mapsHref(h)) + '" target="_blank" rel="noopener">Directions</a>' +
      '</div></li>';
  }
  function contactCard(c) {
    return '<li class="card h-card saved">' +
      '<div class="h-top"><div><h3>' + esc(c.name) + '</h3><p class="h-kind">' + esc(c.type) + ' · Saved by you</p></div></div>' +
      '<div class="h-svcs"><span class="svc">' + esc(NEED_LABELS[c.spec] || 'General') + '</span></div>' +
      (c.address ? '<address>' + esc(c.address) + '</address>' : '') +
      '<p class="h-phone">' + esc(c.phone) + '</p>' +
      '<div class="h-actions"><a class="btn btn-primary" href="' + esc(telHref(c.phone)) + '">Call</a>' +
      '<button type="button" class="btn btn-ghost" data-del="contacts" data-id="' + esc(c.id) + '">Remove</button></div></li>';
  }

  function renderDirectory() {
    var s = state.data.settings;
    var st = s.state && NG.states[s.state] ? s.state : null;
    var info = st ? NG.states[st] : { lines: ['112'] };

    $('#sos-kicker').textContent = st ? 'Medical emergency in ' + st : 'Medical emergency in Nigeria';
    var lines = info.lines;
    $('#sos-lines').innerHTML = lines.map(function (n, i) {
      var short = n.length <= 4;
      return '<a class="sos-btn' + (i === 0 ? ' primary' : '') + (short ? '' : ' long') + '" href="' + esc(telHref(n)) + '">' +
        '<span class="sos-num">' + esc(fmtLine(n)) + '</span><span class="sos-sub">' +
        (n === '112' ? 'National, toll-free' : (short ? 'State short code' : 'State ambulance line')) + '</span></a>';
    }).join('');
    $('#sos-note').textContent = (info.note ? info.note + ' ' : '') + 'If a call does not connect from this screen, dial the number shown.';

    $('#loc-value').textContent = st ? (s.area ? s.area + ', ' : '') + st : 'No location set. Add your state to see hospitals near you.';
    if ($('#dir-search').value !== state.dir.query) $('#dir-search').value = state.dir.query;
    if ($('#dir-type').value !== state.dir.type) $('#dir-type').value = state.dir.type;
    var dirState = $('#dir-state');
    if (!dirState.options.length || document.activeElement !== dirState) fillStateSelect(dirState, st || '', 'Choose state');
    if (document.activeElement !== $('#dir-area')) $('#dir-area').value = s.area || '';
    if (!st) $('#loc-form').hidden = false;

    var mineBtn = $('[data-need="mine"]');
    mineBtn.hidden = myNeeds().length === 0;
    if (mineBtn.hidden && state.dir.need === 'mine') state.dir.need = 'all';
    $all('[data-need]').forEach(function (b) {
      var on = b.getAttribute('data-need') === state.dir.need;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $all('[data-own]').forEach(function (b) {
      var on = b.getAttribute('data-own') === state.dir.own;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
    });
    $all('[data-cost]').forEach(function (b) {
      var on = Number(b.getAttribute('data-cost')) === state.dir.cost;
      b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
    });

    var out = '';
    var saved = state.data.contacts.filter(function (c) {
      var n = state.dir.need;
      if (n !== 'all' && n !== 'mine' && c.spec !== n) return false;
      var query = (state.dir.query || '').trim().toLowerCase();
      if (query && (c.name + ' ' + c.type + ' ' + (c.address || '')).toLowerCase().indexOf(query) === -1) return false;
      if (state.dir.type !== 'any') {
        var type = String(c.type || '').toLowerCase();
        if (state.dir.type === 'clinic' && type !== 'clinic') return false;
        if (state.dir.type === 'private-hospital' && type !== 'hospital') return false;
        if ((state.dir.type === 'teaching' || state.dir.type === 'federal' || state.dir.type === 'specialist') && type !== 'hospital') return false;
      }
      return true;
    });
    if (saved.length) {
      out += '<h3 class="dir-h">Your saved contacts</h3><ul class="dir-list">' + saved.map(contactCard).join('') + '</ul>';
    }

    if (st) {
      var inState = sortHospitals(NG.hospitals.filter(function (h) { return h.state === st && matchesFilters(h); }), s.area);
      var zone = info.zone;
      var inZone = sortHospitals(NG.hospitals.filter(function (h) {
        return h.state !== st && NG.states[h.state] && NG.states[h.state].zone === zone && matchesFilters(h);
      }), '');
      var needNote = state.dir.need === 'mine'
        ? ' offering ' + myNeeds().map(function (x) { return NEED_LABELS[x]; }).join(', ').replace(/, ([^,]*)$/, ' or $1') + ' care'
        : (state.dir.need !== 'all' ? ' offering ' + NEED_LABELS[state.dir.need] : '');
      out += '<h3 class="dir-h">In ' + esc(st) + ' <span>' + inState.length + ' place' + (inState.length === 1 ? '' : 's') + esc(needNote) + '</span></h3>';
      out += inState.length
        ? '<ul class="dir-list">' + inState.map(function (h) { return hospitalCard(h, s.area); }).join('') + '</ul>'
        : '<div class="card empty"><p>No listed hospitals in ' + esc(st) + ' match these filters. Try All, or look at nearby states below.</p></div>';
      if (inZone.length) {
        out += '<details class="zone-more"><summary>Elsewhere in the ' + esc(NG.zones[zone]) + ' <span>' + inZone.length + '</span></summary>' +
          '<ul class="dir-list">' + inZone.map(function (h) { return hospitalCard(h, ''); }).join('') + '</ul></details>';
      }
    } else {
      out += '<div class="card empty"><p>Set your state above to see hospitals near you.</p></div>';
    }
    $('#dir-results').innerHTML = out;
    $('#dir-source').textContent = 'Emergency lines: NEMSAS state list and Lagos State (2026). Hospitals: official hospital websites and the UK FCDO list of medical facilities in Nigeria (July 2026). A phone number is shown only where it was published by the hospital or the FCDO. Cost levels are estimates from public or private ownership, not prices. Details checked ' + NG.updated + '. Call ahead when you can.';
  }

  /* Profile */
  function recommendedWater(weight) {
    if (!weight || weight < 20 || weight > 300) return 2000;
    return Math.max(250, Math.min(8000, Math.round((weight * 30) / 250) * 250));
  }
  function updateWaterRecommendation() {
    var weight = parseFloat($('#p-weight').value);
    if (!isNaN(weight) && weight >= 20 && weight <= 300) {
      $('#water-recommendation').textContent = 'General starting point for ' + weight + ' kg: ' +
        fmtNum(recommendedWater(weight)) + ' ml/day (about 30 ml/kg). Not medical advice.';
    } else {
      $('#water-recommendation').textContent = 'General starting point: about 30 ml per kg of body weight. This is not medical advice.';
    }
  }
  function renderProfile() {
    var u = state.user, s = state.data.settings;
    $('#profile-name').textContent = u.name;
    $('#profile-email').textContent = u.email;
    $('#profile-since').textContent = 'Member since ' + new Date(u.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    var initials = u.name.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
    $('#avatar').textContent = initials;
    fillStateSelect($('#p-state'), s.state || '', 'Choose state');
    $('#p-area').value = s.area || '';
    $('#p-name').value = u.name;
    $('#p-weight').value = s.weightKg == null ? '' : String(s.weightKg);
    $all('#settings-form input[name="conditions"]').forEach(function (c) { c.checked = s.conditions.indexOf(c.value) !== -1; });
    profilePicker.set(s.conditions.filter(function (id) { return id !== 'wellness' && condDef(id); }), s.custom);
    $('#goal-steps').value = String(s.stepsGoal);
    $('#goal-water').value = String(s.waterGoal);
    updateWaterRecommendation();
    $('#goal-sleep').value = String(s.sleepGoal);
  }

  /* ---------- Event bindings for the app ---------- */

  function bindApp() {
    document.addEventListener('click', function (e) {
      var nav = e.target.closest('[data-nav]');
      if (nav) { navigate(nav.getAttribute('data-nav')); return; }

      var del = e.target.closest('[data-del]');
      if (del && state.data) {
        var coll = del.getAttribute('data-del'), id = del.getAttribute('data-id');
        askConfirm('Delete this entry?', 'Delete', function () {
          var previousCollection = state.data[coll];
          var previousReadings = state.data.bpReadings;
          var previousLogs = state.data.logs;
          if (coll === 'logs') {
            state.data.bpReadings = state.data.bpReadings.filter(function (reading) { return reading.sourceLogId !== id; });
          } else if (coll === 'bpReadings') {
            var reading = state.data.bpReadings.filter(function (item) { return item.id === id; })[0];
            if (reading && reading.sourceLogId) {
              state.data.logs = state.data.logs.filter(function (log) { return log.id !== reading.sourceLogId; });
            }
          }
          state.data[coll] = state.data[coll].filter(function (x) { return x.id !== id; });
          if (!save()) {
            state.data[coll] = previousCollection;
            state.data.bpReadings = previousReadings;
            state.data.logs = previousLogs;
            return;
          }
          renderAll();
          toast('Deleted.');
        });
      }
    });
    bindQuickNavigation();
    bindBloodPressure();

    $('#theme-toggle').addEventListener('click', function () {
      var dark = document.documentElement.getAttribute('data-theme') !== 'dark';
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      $('#theme-toggle').setAttribute('aria-pressed', String(dark));
      $('#theme-toggle').setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      try { localStorage.setItem(KEY_THEME, dark ? 'dark' : 'light'); }
      catch (err) { toast('Theme changed for this session, but could not be saved.'); }
    });
    var darkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
    $('#theme-toggle').setAttribute('aria-pressed', String(darkTheme));
    $('#theme-toggle').setAttribute('aria-label', darkTheme ? 'Switch to light mode' : 'Switch to dark mode');

    $('#bpm-tap').addEventListener('click', function () {
      var now = Date.now();
      if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2500) tapTimes = [];
      tapTimes.push(now);
      if (tapTimes.length > 11) tapTimes.shift();
      if (tapTimes.length < 4) {
        $('#tap-help').textContent = (4 - tapTimes.length) + ' more tap' + (4 - tapTimes.length === 1 ? '' : 's') + ' needed before BPM can be estimated.';
        return;
      }
      var intervals = [];
      for (var i = 1; i < tapTimes.length; i++) intervals.push(tapTimes[i] - tapTimes[i - 1]);
      var mean = intervals.reduce(function (a, b) { return a + b; }, 0) / intervals.length;
      tapEstimate = Math.round(60000 / mean);
      if (tapEstimate < 25 || tapEstimate > 250) {
        tapEstimate = null;
        $('#tap-help').textContent = 'Tap intervals produced a value outside the supported 25 to 250 bpm range. Reset and try again.';
        renderBpm();
        return;
      }
      $('#bpm-input').value = String(tapEstimate);
      $('#tap-help').textContent = 'Tap estimate: ' + tapEstimate + ' bpm. Log it to add it to your history, or adjust the value first.';
      renderBpm();
    });
    $('#bpm-reset').addEventListener('click', function () {
      tapTimes = [];
      tapEstimate = null;
      $('#tap-help').textContent = 'Tap the button in time with your pulse. At least 4 taps are needed to calculate BPM.';
      if (!state.data.bpm.length) $('#bpm-input').value = '';
      renderBpm();
    });
    $('#bpm-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('#bpm-input'), value = parseInt(input.value, 10);
      if (isNaN(value) || value < 25 || value > 250) {
        setFieldError(input, $('#bpm-error'), 'Enter a BPM reading between 25 and 250.');
        return;
      }
      setFieldError(input, $('#bpm-error'), '');
      state.data.bpm.push({ id: uid(), ts: Date.now(), value: value, source: tapEstimate === value ? 'tap' : 'manual' });
      save();
      tapTimes = [];
      tapEstimate = null;
      $('#tap-help').textContent = 'Reading saved. Tap to measure again, or enter a manual reading.';
      renderBpm();
      toast('BPM reading saved.');
    });
    $('#bpm-input').addEventListener('input', function () {
      tapEstimate = null;
      renderBpm();
    });

    $('#steps-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('#steps-input'), err = $('#steps-error');
      var n = parseInt(inp.value, 10);
      if (isNaN(n) || n <= 0 || n > 100000) { setFieldError(inp, err, 'Enter a number of steps between 1 and 100,000.'); return; }
      setFieldError(inp, err, '');
      var t = today();
      t.steps = Math.min(200000, (t.steps || 0) + n);
      save(); inp.value = ''; renderToday();
      toast(fmtNum(n) + ' steps added.');
    });
    $('#steps-reset').addEventListener('click', function () {
      askConfirm("Reset today's steps to 0?", 'Reset', function () {
        today().steps = 0; save(); renderToday();
      });
    });

    $all('[data-water]').forEach(function (b) {
      b.addEventListener('click', function () {
        var amt = parseInt(b.getAttribute('data-water'), 10);
        var t = today();
        if (!Array.isArray(t.waterEntries)) t.waterEntries = [];
        t.water = Math.max(0, Math.min(20000, (t.water || 0) + amt));
        t.waterEntries.push({ amount: amt, ts: Date.now() });
        save(); renderToday();
      });
    });
    $('#water-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('#water-input'), amount = parseInt(input.value, 10);
      if (isNaN(amount) || amount < 1 || amount > 5000) {
        setFieldError(input, $('#water-error'), 'Enter a custom amount between 1 and 5,000 ml.');
        return;
      }
      setFieldError(input, $('#water-error'), '');
      if (!Array.isArray(today().waterEntries)) today().waterEntries = [];
      today().water = Math.min(20000, (today().water || 0) + amount);
      today().waterEntries.push({ amount: amount, ts: Date.now() });
      save(); input.value = ''; renderToday();
    });
    $('#water-undo').addEventListener('click', function () {
      var t = today();
      if (!t.waterEntries || !t.waterEntries.length) { toast('There is no water entry to undo.'); return; }
      var last = t.waterEntries.pop();
      t.water = Math.max(0, (t.water || 0) - last.amount);
      save(); renderToday();
      toast('Last water entry undone.');
    });
    $('#water-reset').addEventListener('click', function () {
      var t = today();
      t.water = 0;
      t.waterEntries = [];
      save(); renderToday();
      toast('Today’s water log reset.');
    });
    $('#p-weight').addEventListener('input', function () {
      updateWaterRecommendation();
      var weight = parseFloat(this.value);
      if (!isNaN(weight) && weight >= 20 && weight <= 300) $('#goal-water').value = String(recommendedWater(weight));
    });

    $('#sleep-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('#sleep-input'), err = $('#sleep-error');
      var h = parseFloat(inp.value);
      if (isNaN(h) || h < 0 || h > 24) { setFieldError(inp, err, 'Enter hours between 0 and 24.'); return; }
      setFieldError(inp, err, '');
      today().sleep = Math.round(h * 4) / 4;
      save(); inp.value = ''; renderToday();
      toast('Sleep saved.');
    });

    $all('[data-unit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var prev = state.data.settings.glucoseUnit, next = b.getAttribute('data-unit');
        if (prev === next) return;
        var inp = $('#glucose-input'), raw = parseFloat(inp.value);
        if (!isNaN(raw)) inp.value = next === 'mmol' ? (raw / MGDL_PER_MMOL).toFixed(1) : String(Math.round(raw * MGDL_PER_MMOL));
        state.data.settings.glucoseUnit = next;
        save(); renderGlucose();
      });
    });
    $('#glucose-input').addEventListener('input', updateGlucosePreview);
    $all('#meal-tags input').forEach(function (r) { r.addEventListener('change', updateGlucosePreview); });
    $('#glucose-filter-meal').addEventListener('change', renderGlucose);
    $('#glucose-filter-status').addEventListener('change', renderGlucose);
    $('#glucose-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('#glucose-input'), err = $('#glucose-error');
      var mg = readGlucoseInput();
      if (mg == null || mg < 10 || mg > 700) {
        setFieldError(inp, err, state.data.settings.glucoseUnit === 'mmol' ? 'Enter a reading between 0.6 and 38.9 mmol/L.' : 'Enter a reading between 10 and 700 mg/dL.');
        return;
      }
      setFieldError(inp, err, '');
      var tag = currentMeal();
      state.data.glucose.push({ id: uid(), ts: Date.now(), value: Math.round(mg * 10) / 10, tag: tag });
      save(); inp.value = ''; renderGlucose(); renderToday();
      var st = glucoseStatus(mg, tag);
      toast(st.key === 'low' ? 'Saved. This reading is low. Treat it as your care plan says.' : 'Reading saved.');
    });

    $all('[data-controller]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = today();
        var v = b.getAttribute('data-controller');
        t.controller = t.controller === v ? null : v;
        save(); renderAsthma(); renderToday();
      });
    });
    $('#rescue-plus').addEventListener('click', function () {
      var t = today(); t.rescue = Math.min(99, (t.rescue || 0) + 1); save(); renderAsthma(); renderToday();
    });
    $('#rescue-minus').addEventListener('click', function () {
      var t = today(); t.rescue = Math.max(0, (t.rescue || 0) - 1); save(); renderAsthma(); renderToday();
    });
    $('#peak-input').addEventListener('input', updatePeakPreview);
    $('#peak-best').addEventListener('input', updatePeakPreview);
    $('#peak-best').addEventListener('change', function () {
      var b = parseInt($('#peak-best').value, 10);
      state.data.settings.peakBest = (!isNaN(b) && b >= 50 && b <= 900) ? b : null;
      save();
    });
    $('#peak-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('#peak-input'), err = $('#peak-error');
      var v = parseInt(inp.value, 10);
      var b = parseInt($('#peak-best').value, 10);
      if (isNaN(v) || v < 50 || v > 900) { setFieldError(inp, err, 'Enter a peak flow between 50 and 900 L/min.'); return; }
      if (!isNaN(b) && (b < 50 || b > 900)) { setFieldError($('#peak-best'), err, 'Personal best should be between 50 and 900 L/min.'); return; }
      setFieldError(inp, err, ''); setFieldError($('#peak-best'), null, '');
      if (!isNaN(b)) state.data.settings.peakBest = b;
      var z = peakZone(v, state.data.settings.peakBest);
      var triggers = $all('#trigger-list input:checked').map(function (c) { return c.value; });
      state.data.asthma.push({
        id: uid(), ts: Date.now(), peak: v, zone: z ? z.key : null,
        triggers: triggers, notes: $('#peak-notes').value.trim().slice(0, 200)
      });
      save();
      inp.value = ''; $('#peak-notes').value = '';
      $all('#trigger-list input').forEach(function (c) { c.checked = false; });
      updatePeakPreview(); renderAsthma(); renderToday();
      toast(z && z.key === 'red' ? 'Saved. Red zone: get medical help now.' : 'Reading saved.');
    });

    function saveCycle() {
      var startEl = $('#period-start'), lenEl = $('#cycle-length'), err = $('#cycle-error');
      var len = parseInt(lenEl.value, 10);
      if (isNaN(len) || len < 18 || len > 60) { setFieldError(lenEl, err, 'Cycle length should be between 18 and 60 days.'); return; }
      if (startEl.value && startEl.value > dateKey()) { setFieldError(startEl, err, 'Start date cannot be in the future.'); return; }
      setFieldError(lenEl, err, ''); setFieldError(startEl, null, '');
      state.data.settings.cycleLength = len;
      state.data.settings.lastPeriodStart = startEl.value || null;
      save(); renderPeriod();
    }
    $('#period-start').addEventListener('change', saveCycle);
    $('#cycle-length').addEventListener('change', saveCycle);
    $('#period-today').addEventListener('click', function () {
      state.data.settings.lastPeriodStart = dateKey();
      save(); renderPeriod();
      toast('Cycle day 1 set to today.');
    });
    $('#period-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var flow = $('#period-form input[name="flow"]:checked');
      if (!flow) return;
      var k = dateKey();
      var notes = $('#period-notes').value.trim().slice(0, 300);
      var existing = state.data.period.filter(function (p) { return p.date === k; })[0];
      if (existing) { existing.flow = flow.value; existing.notes = notes; existing.ts = Date.now(); }
      else state.data.period.push({ id: uid(), date: k, ts: Date.now(), flow: flow.value, notes: notes });
      if (!state.data.settings.lastPeriodStart && flow.value !== 'Spotting') state.data.settings.lastPeriodStart = k;
      save(); $('#period-notes').value = ''; renderPeriod(); renderToday();
      toast(existing ? "Today's entry updated." : 'Entry saved.');
    });

    profilePicker = makePicker('profile-picker');

    $('#gen-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var def = condDef(state.mod);
      if (def && !def.module) saveGeneric(def);
    });

    $('#med-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-med]');
      if (!b) return;
      var id = b.getAttribute('data-med'), idx = Number(b.getAttribute('data-dose'));
      var med = state.data.meds.filter(function (m) { return m.id === id; })[0];
      if (!med) return;
      var t = today();
      if (!t.meds) t.meds = {};
      var cur = t.meds[id] || 0;
      t.meds[id] = idx < cur ? idx : idx + 1;
      save();
      renderToday();
    });
    $('#med-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#m-name').value.trim();
      if (!name) { setFieldError($('#m-name'), $('#med-error'), 'Enter the medicine name.'); return; }
      setFieldError($('#m-name'), $('#med-error'), '');
      state.data.meds.push({ id: uid(), name: name.slice(0, 60), dose: $('#m-dose').value.trim().slice(0, 30),
        times: Number($('#m-times').value) || 1, cond: $('#m-cond').value, created: Date.now() });
      save();
      e.target.reset();
      $('#add-med').open = false;
      renderToday();
      toast(name + ' added.');
    });

    $('#summary-btn').addEventListener('click', function () {
      $('#summary-text').value = buildSummary();
      $('#summary').hidden = false;
      $('#summary-copy').focus();
    });
    $('#summary-close').addEventListener('click', function () { $('#summary').hidden = true; });
    $('#summary').addEventListener('click', function (e) { if (e.target.id === 'summary') $('#summary').hidden = true; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') $('#summary').hidden = true; });
    $('#summary-copy').addEventListener('click', function () {
      var ta = $('#summary-text');
      function fallback() {
        ta.focus(); ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
        toast(ok ? 'Summary copied.' : 'Select the text and copy it.');
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value).then(function () { toast('Summary copied.'); }, fallback);
      } else fallback();
    });
    $('#summary-download').addEventListener('click', function () {
      if (!window.URL || typeof window.URL.createObjectURL !== 'function') {
        toast('Report downloads are not supported in this browser.');
        return;
      }
      var file = new Blob([$('#summary-text').value], { type: 'text/plain;charset=utf-8' });
      var url = window.URL.createObjectURL(file);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'ezra-health-summary-' + dateKey() + '.txt';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { window.URL.revokeObjectURL(url); }, 0);
      toast('Report downloaded.');
    });

    $('#mod-switch').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mod]');
      if (!b) return;
      state.mod = b.getAttribute('data-mod');
      state.alertFor = null;
      renderTrack();
    });

    $('#need-bar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-need]');
      if (!b) return;
      state.dir.need = b.getAttribute('data-need');
      renderDirectory();
    });
    $('#own-bar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-own]');
      if (!b) return;
      state.dir.own = b.getAttribute('data-own');
      renderDirectory();
    });
    $('#cost-bar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cost]');
      if (!b) return;
      state.dir.cost = Number(b.getAttribute('data-cost'));
      renderDirectory();
    });
    $('#dir-search').addEventListener('input', function () {
      state.dir.query = this.value;
      renderDirectory();
    });
    $('#dir-type').addEventListener('change', function () {
      state.dir.type = this.value;
      renderDirectory();
    });
    $('#loc-edit').addEventListener('click', function () {
      var f = $('#loc-form');
      f.hidden = !f.hidden;
      if (!f.hidden) $('#dir-state').focus();
    });
    $('#loc-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var st = $('#dir-state').value;
      if (!st) { toast('Choose a state.'); return; }
      state.data.settings.state = st;
      state.data.settings.area = $('#dir-area').value.trim().slice(0, 60);
      save();
      $('#loc-form').hidden = true;
      renderAll();
      toast('Location updated.');
    });
    $('#contact-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#c-name').value.trim();
      var phone = $('#c-phone').value.trim();
      var err = $('#contact-error');
      var digits = phone.replace(/\D/g, '');
      setFieldError($('#c-name'), null, '');
      setFieldError($('#c-phone'), null, '');
      if (!name) { setFieldError($('#c-name'), err, 'Enter a name.'); return; }
      if (!/^[\d\s()+\-.]+$/.test(phone) || digits.length < 3 || digits.length > 15) {
        setFieldError($('#c-phone'), err, 'Enter a phone number using digits, spaces, dashes or a leading +.');
        return;
      }
      err.textContent = '';
      var spec = $('#c-spec').value;
      state.data.contacts.push({
        id: uid(), name: name, type: $('#c-type').value, spec: spec,
        address: $('#c-address').value.trim(), phone: phone
      });
      save();
      e.target.reset();
      $('#add-card').open = false;
      renderDirectory();
      toast('Contact saved.');
    });

    $('#settings-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#settings-error'), ok = $('#settings-ok');
      err.textContent = ''; ok.textContent = '';
      var picked = profilePicker.get();
      var conds = $all('#settings-form input[name="conditions"]:checked').map(function (c) { return c.value; }).concat(picked.ids);
      var steps = parseInt($('#goal-steps').value, 10);
      var water = parseInt($('#goal-water').value, 10);
      var sleep = parseFloat($('#goal-sleep').value);
      var name = $('#p-name').value.trim();
      var weightText = $('#p-weight').value.trim();
      var weight = weightText ? parseFloat(weightText) : null;
      if (!conds.length) { err.textContent = 'Keep daily wellness on, or add at least one condition.'; return; }
      if (name.length < 2 || name.length > 80) { err.textContent = 'Enter a name between 2 and 80 characters.'; return; }
      if (weightText && (isNaN(weight) || weight < 20 || weight > 300)) { err.textContent = 'Weight should be between 20 and 300 kg, or left blank.'; return; }
      if (isNaN(steps) || steps < 500 || steps > 100000) { err.textContent = 'Step goal should be between 500 and 100,000.'; return; }
      if (isNaN(water) || water < 250 || water > 8000) { err.textContent = 'Water goal should be between 250 and 8,000 ml.'; return; }
      if (isNaN(sleep) || sleep < 1 || sleep > 14) { err.textContent = 'Sleep goal should be between 1 and 14 hours.'; return; }
      var pState = $('#p-state').value;
      if (!pState) { err.textContent = 'Choose your state so Ezra can show hospitals near you.'; return; }
      var s = state.data.settings;
      s.conditions = conds; s.custom = picked.customs; s.stepsGoal = steps; s.waterGoal = water; s.sleepGoal = sleep;
      s.weightKg = weight;
      s.state = pState; s.area = $('#p-area').value.trim().slice(0, 60);
      state.user.name = name;
      var users = readJSON(KEY_USERS, {});
      users[state.user.email] = state.user;
      writeJSON(KEY_USERS, users);
      save(); renderAll();
      ok.textContent = 'Settings saved.';
    });
    $('#logout-btn').addEventListener('click', logout);
    $('#delete-btn').addEventListener('click', function () {
      askConfirm('Delete your Ezra account and every entry on this device? This cannot be undone.', 'Delete Account', function () {
        var email = state.user.email;
        var users = readJSON(KEY_USERS, {});
        delete users[email];
        writeJSON(KEY_USERS, users);
        try { localStorage.removeItem(KEY_DATA_PREFIX + email); } catch (err) { /* ignore */ }
        logout();
        toast('Account deleted.');
      });
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.user) renderAll();
    });
  }

  /* ---------- Boot ---------- */

  function boot() {
    bindConfirm();
    bindAuth();
    bindApp();
    runSplash(function () {
      var session = readJSON(KEY_SESSION, null);
      var users = readJSON(KEY_USERS, {});
      if (session && session.email && session.otpVerified === true &&
          typeof session.verifiedAt === 'number' && users[session.email]) {
        startSession(session.email, session.verifiedAt);
      } else {
        try { localStorage.removeItem(KEY_SESSION); } catch (e) { /* ignore */ }
        showAuth();
      }
    });

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* offline support unavailable */ });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();