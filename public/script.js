const firebaseConfig = {
  apiKey: "AIzaSyD_zpz8-ysXPxsOrY5crlib6pvkmmF8j9Y",
  authDomain: "smart-arm-robot-5116b.firebaseapp.com",
  databaseURL: "https://smart-arm-robot-5116b-default-rtdb.firebaseio.com",
  projectId: "smart-arm-robot-5116b",
  storageBucket: "smart-arm-robot-5116b.firebasestorage.app",
  messagingSenderId: "432252467464",
  appId: "1:432252467464:web:f9b992ca70368c9c9894bd",
  measurementId: "G-ETW3KVWVPF"
};

const ALLOWED_EMAIL = 'smartarmrobot1@gmail.com';
const joints = ['base', 'shoulder', 'elbow', 'wrist', 'gripper'];
const posePresets = {
  home: { base: 90, shoulder: 90, elbow: 90, wrist: 90, gripper: 90 },
  rest: { base: 90, shoulder: 35, elbow: 145, wrist: 90, gripper: 40 },
  pick: { base: 90, shoulder: 120, elbow: 65, wrist: 110, gripper: 135 },
  reach: { base: 90, shoulder: 135, elbow: 35, wrist: 65, gripper: 85 }
};
const keyToDir = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyQ: 'rotl',
  KeyE: 'rotr'
};

const $ = id => document.getElementById(id);
const clockText = () => new Date().toLocaleTimeString([], { hour12: false });
const say = text => {
  $('msg').textContent = text;
  if ($('msg-time')) $('msg-time').textContent = clockText();
};

let root;
let online = false;
let beat;
let at = 0;
let locked = false;
let enabled = false;
let active = null;
let activePointerId = null;
let activeKey = null;
let seq = Date.now() % 1900000000;
let offset = 0;
let pose = false;
let blocked = false;
let sdk;
let camTimer;
let camReqId = 0;
let camStatus = 'Standby';

for (const j of joints) {
  const label = document.createElement('label');
  label.innerHTML =
    '<span class="dial"><output id="v' + j + '">90°</output></span>' +
    '<span>' + j + '</span>' +
    '<input aria-label="' + j + ' angle" type="range" min="0" max="180" value="90" id="' + j + '">';
  $('joints').append(label);

  const slider = $(j);
  slider.oninput = () => {
    $('v' + j).value = slider.value + '°';
    label.style.setProperty('--arc', 2 * Number(slider.value) + 'deg');
    syncPosePills();
  };
  slider.oninput();
}

const ready = () => !root || (online && !blocked && at > 0 && Date.now() - at < 3000);

function setCamHUD(label, badgeText, mode = '') {
  camStatus = label;
  const badge = $('cam-badge');
  badge.innerHTML = '<i></i>' + badgeText;
  badge.className = 'cam-badge' + (mode ? ' ' + mode : '');
  $('screen').classList.toggle('live', mode === 'live');
  updateTelemetry();
}

function updateTelemetry() {
  const tLink = $('t-link');
  const tDrive = $('t-drive');
  const tCam = $('t-cam');

  if (!root) {
    tLink.textContent = 'Demo local';
    tLink.className = 'accent';
  } else if (blocked) {
    tLink.textContent = 'Access error';
    tLink.className = 'danger';
  } else if (!online) {
    tLink.textContent = 'Firebase offline';
    tLink.className = 'danger';
  } else if (!ready()) {
    tLink.textContent = 'Awaiting beat';
    tLink.className = 'warn';
  } else {
    tLink.textContent = 'Robot online';
    tLink.className = 'accent';
  }

  const pwm = $('power').value;
  if (locked) {
    tDrive.textContent = 'Stop locked';
    tDrive.className = 'danger';
  } else if (enabled) {
    tDrive.textContent = 'Armed · ' + pwm + ' PWM';
    tDrive.className = 'accent';
  } else {
    tDrive.textContent = 'Disarmed · ' + pwm + ' PWM';
    tDrive.className = '';
  }

  tCam.textContent = camStatus;
  tCam.className = camStatus === 'Live feed' ? 'accent' : camStatus === 'Connecting…' ? 'warn' : camStatus === 'No signal' ? 'danger' : '';
}

function render() {
  const state = $('state');
  state.textContent = !root
    ? '● Demo mode'
    : blocked
      ? 'Access error'
      : !online
        ? 'Firebase offline'
        : !ready()
          ? 'Waiting for robot'
          : locked
            ? 'Stop locked'
            : '● Robot online';
  state.classList.toggle('good', !!root && ready() && !locked);
  state.classList.toggle('locked', locked);

  $('enable').disabled = !ready() || locked;
  $('enable').textContent = enabled ? 'Disable drive' : 'Enable drive';
  $('apply').disabled = enabled || locked || !ready() || (!!root && !pose);
  $('halt').textContent = locked ? 'Reset stop' : 'E-STOP';

  document.querySelectorAll('[data-d]').forEach(btn => {
    btn.disabled = !enabled;
  });

  updateTelemetry();
}

function fail(e) {
  blocked = true;
  clearMove();
  enabled = false;
  render();
  const detail = e && e.message ? e.message : String(e || 'Unknown error');
  say('Control disabled · ' + detail + ' · Reload after checking rules.');
}

function command(dir) {
  const payload = {
    dir,
    speed: dir === 'stop' ? 0 : +$('power').value,
    seq: ++seq,
    ts: Math.round(Date.now() + offset)
  };
  $('direction').textContent = dir.toUpperCase();

  if (root && online && !blocked) {
    root.child('command').set(payload).catch(fail);
  } else if (!root) {
    say('Demo · ' + dir.toUpperCase() + ' · PWM ' + payload.speed + ' · No hardware connected');
  }
}

function clearMove() {
  if (active) active.classList.remove('held');
  active = null;
  activePointerId = null;
  activeKey = null;
  $('direction').textContent = 'STOP';
}

function stopDrive(disarm = false) {
  clearMove();
  if (disarm) enabled = false;
  command('stop');
  render();
}

$('enable').onclick = () => {
  if (enabled) return stopDrive(true);
  if (ready() && !locked) {
    enabled = true;
    render();
    say(root ? 'Drive armed · Hold pad or WASD keys to drive' : 'Demo armed · Hold pad or WASD keys to test');
  }
};

$('stop').onpointerdown = () => stopDrive(true);
$('stop').onclick = () => stopDrive(true);

$('halt').onclick = () => {
  stopDrive(true);
  if (locked && !ready()) {
    return say('Waiting for ESP32 heartbeat before reset');
  }
  if (locked && !confirm('Reset stop? Drive will stay disabled.')) {
    return;
  }
  locked = !locked;
  render();
  if (root && online && !blocked) {
    root.child('estop').set(locked).catch(fail);
  }
  say(root ? 'Stop change requested. Verify on robot.' : 'Demo · ' + (locked ? 'Stop locked' : 'Stop reset'));
};

const padLabels = {
  rotl: 'Rotate left',
  rotr: 'Rotate right',
  left: 'Strafe left',
  right: 'Strafe right',
  forward: 'Forward',
  backward: 'Backward'
};

const padButtons = new Map();
for (const btn of document.querySelectorAll('[data-d]')) {
  const dir = btn.dataset.d;
  padButtons.set(dir, btn);
  const label = padLabels[dir] || dir;
  btn.setAttribute('aria-label', label);
  btn.oncontextmenu = e => e.preventDefault();
  btn.onpointerdown = e => {
    if (e.button !== 0 || active || !enabled || !ready() || locked) return;
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on browsers that release fast taps early.
    }
    active = btn;
    activePointerId = e.pointerId;
    activeKey = null;
    btn.classList.add('held');
    command(dir);
  };
  btn.onlostpointercapture = () => {
    if (active === btn && activeKey === null) stopDrive();
  };
}

for (const ev of ['pointerup', 'pointercancel']) {
  window.addEventListener(ev, e => {
    if (active && activeKey === null && (activePointerId === null || e.pointerId === activePointerId)) {
      stopDrive();
    }
  });
}

function isTypingTarget(el) {
  return !!el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

window.addEventListener('keydown', e => {
  if (enabled && (e.key === 'Escape' || e.code === 'Space')) {
    e.preventDefault();
    stopDrive(true);
    return;
  }
  if (!enabled || !ready() || locked || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTypingTarget(document.activeElement)) return;

  const dir = keyToDir[e.code];
  if (!dir || active) return;

  e.preventDefault();
  const btn = padButtons.get(dir);
  if (!btn) return;
  active = btn;
  activeKey = e.code;
  activePointerId = null;
  btn.classList.add('held');
  command(dir);
});

window.addEventListener('keyup', e => {
  if (activeKey && e.code === activeKey) {
    stopDrive();
  }
});

for (const ev of ['blur', 'pagehide', 'offline']) {
  window.addEventListener(ev, () => {
    if (enabled) stopDrive(true);
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && enabled) stopDrive(true);
});

setInterval(() => {
  $('t-clock').textContent = clockText();
  if (enabled && (!ready() || locked)) stopDrive(true);
  if (active) command(active.dataset.d);
  render();
}, 150);

// Speed slider & presets
function syncSpeedPills() {
  const val = $('power').value;
  $('speed').value = val + ' / 255';
  document.querySelectorAll('[data-speed]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.speed === val);
  });
  updateTelemetry();
}

$('power').oninput = syncSpeedPills;
document.querySelectorAll('[data-speed]').forEach(btn => {
  btn.onclick = () => {
    $('power').value = btn.dataset.speed;
    syncSpeedPills();
    say('Drive speed set to ' + btn.textContent + ' (' + btn.dataset.speed + ' / 255)');
  };
});
syncSpeedPills();

// Arm pose presets
function syncPosePills() {
  document.querySelectorAll('[data-pose]').forEach(btn => {
    const p = posePresets[btn.dataset.pose];
    const match = !!p && joints.every(j => {
      const el = $(j);
      return !!el && Number(el.value) === p[j];
    });
    btn.classList.toggle('active', match);
  });
}

document.querySelectorAll('[data-pose]').forEach(btn => {
  btn.onclick = () => {
    const p = posePresets[btn.dataset.pose];
    if (!p) return;
    for (const j of joints) {
      $(j).value = p[j];
      $('v' + j).value = p[j] + '°';
      $(j).parentElement.style.setProperty('--arc', 2 * p[j] + 'deg');
    }
    syncPosePills();
    say('Preset loaded: ' + btn.textContent + (root ? ' · Click Apply pose to send' : ' (Demo)'));
  };
});
syncPosePills();

$('apply').onclick = async () => {
  if (enabled || locked || !ready()) return;
  const angles = Object.fromEntries(joints.map(j => [j, +$(j).value]));
  if (!root) {
    return say('Demo pose · ' + Object.values(angles).join('° / ') + '°');
  }
  if (!pose || !confirm('Base stationary and all angles calibrated? Apply this pose?')) {
    return;
  }
  try {
    if (!ready() || locked || enabled) return;
    await root.child('arm').set(angles);
    say('Pose saved to Firebase · Check physical position');
  } catch (e) {
    fail(e);
  }
};

function showPanel(live) {
  $('gate').hidden = true;
  $('console').hidden = false;
  document.body.classList.remove('welcome');
  $('login').textContent = live ? 'Sign out' : 'Exit demo';
  $('t-clock').textContent = clockText();
  $('msg-time').textContent = clockText();
  window.scrollTo(0, 0);
}

$('demo').onclick = () => {
  if (!root) showPanel(false);
};

$('login').onclick = async () => {
  stopDrive(true);
  resetCamera();
  if (root) {
    try {
      await firebase.auth().signOut();
    } catch {
      say('Sign out failed. Try again.');
      return;
    }
  }
  location.reload();
};

$('expand').onclick = async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await $('screen').requestFullscreen();
    }
  } catch {
    say('Fullscreen unavailable in this browser.');
  }
};

async function setup() {
  for (const part of ['app', 'auth', 'database']) {
    if (window.firebase && (part === 'app' || firebase[part])) continue;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-' + part + '-compat.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Firebase SDK unavailable. Check internet.'));
      document.head.append(script);
    });
  }
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
  return auth;
}

function prepare() {
  sdk ||= setup().catch(e => {
    sdk = null;
    throw e;
  });
  return sdk;
}

if (location.protocol !== 'file:') {
  prepare().catch(() => {});
}

$('auth').onsubmit = async e => {
  e.preventDefault();
  if (location.protocol === 'file:') {
    $('error').textContent = 'Use the hosted website for Google sign-in.';
    return;
  }

  $('google').disabled = true;
  $('demo').disabled = true;
  $('error').textContent = '';
  $('gtext').textContent = 'Signing in…';

  try {
    const auth = await prepare();
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ login_hint: ALLOWED_EMAIL });
    const { user } = await auth.signInWithPopup(provider);

    if (!user.emailVerified || (user.email || '').toLowerCase() !== ALLOWED_EMAIL) {
      await auth.signOut();
      throw new Error('Use the verified project Google account.');
    }

    stopDrive(true);
    locked = true;
    showPanel(true);

    const db = firebase.database();
    root = db.ref('robot');
    $('login').textContent = 'Sign out';
    say('Signed in · Waiting for changing status/beat');

    db.ref('.info/serverTimeOffset').on('value', s => {
      offset = s.val() || 0;
    });

    db.ref('.info/connected').on('value', s => {
      online = s.val() === true;
      at = 0;
      beat = undefined;
      enabled = false;
      clearMove();
      if (online && !blocked) {
        locked = true;
        root.child('estop').set(true).catch(fail);
        root.child('estop').onDisconnect().set(true).catch(fail);
        command('stop');
      }
      render();
    });

    root.child('estop').on('value', s => {
      locked = s.val() !== false;
      if (locked) stopDrive(true);
      render();
    }, fail);

    root.child('status/beat').on('value', s => {
      const n = s.val();
      if (online && n != null && n !== beat) {
        if (beat !== undefined) {
          if (!at) say('Heartbeat received · Check stop lock before enabling');
          at = Date.now();
        }
        beat = n;
      }
    }, fail);

    root.child('arm').on('value', s => {
      const a = s.val();
      pose = !!a && joints.every(j => Number.isInteger(a[j]) && a[j] >= 0 && a[j] <= 180);
      if (pose) {
        for (const j of joints) {
          $(j).value = a[j];
          $('v' + j).value = a[j] + '°';
          $(j).parentElement.style.setProperty('--arc', 2 * a[j] + 'deg');
        }
        syncPosePills();
      }
    }, () => {
      pose = false;
      say('Arm read denied');
    });
  } catch (err) {
    const messages = {
      'auth/popup-closed-by-user': 'Sign-in cancelled. Try again when ready.',
      'auth/popup-blocked': 'Allow pop-ups for this site and try again.',
      'auth/network-request-failed': 'Check your connection and try again.',
      'auth/unauthorized-domain': 'This domain is not authorized in Firebase Auth. Open http://localhost or the hosted site, or add this domain in Firebase Console → Authentication → Settings → Authorized domains.'
    };
    const message = messages[err.code] || err.message || 'Sign-in failed.';
    if ($('gate').hidden) fail(err);
    else $('error').textContent = message;
  } finally {
    $('google').disabled = false;
    $('demo').disabled = false;
    $('gtext').textContent = 'Continue with Google';
  }
};

function readSavedCamURL() {
  try {
    return localStorage.getItem('camURL') || '';
  } catch {
    return '';
  }
}

function saveCamURL(value) {
  try {
    localStorage.setItem('camURL', value);
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

$('url').value = readSavedCamURL();

function resetCamera() {
  camReqId++;
  clearTimeout(camTimer);
  const img = $('feed');
  img.onload = null;
  img.onerror = null;
  img.removeAttribute('src');
  img.hidden = true;
  $('placeholder').hidden = false;
  $('signal').textContent = 'ESP32-CAM / OFF';
  $('hint').textContent = 'Waiting for camera connection';
  $('external').hidden = true;
  setCamHUD('Standby', 'STANDBY');
}

$('off').onclick = resetCamera;

$('camera').onsubmit = e => {
  e.preventDefault();
  resetCamera();
  const reqId = camReqId;
  const raw = $('url').value.trim();

  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) {
      throw new Error('Unsupported URL');
    }
    $('url').value = u.href;
    $('external').href = u.href;
    $('external').hidden = false;

    if (location.protocol === 'https:' && u.protocol === 'http:') {
      $('signal').textContent = 'HTTP / EXTERNAL';
      $('hint').textContent = 'HTTP camera · Open separately or use local viewer';
      setCamHUD('External tab', 'HTTP ONLY', 'busy');
      return;
    }

    saveCamURL(u.href);
    $('signal').textContent = 'CONNECTING';
    setCamHUD('Connecting…', 'CONNECTING', 'busy');
    const img = $('feed');

    const handleLoad = () => {
      if (reqId !== camReqId) return;
      clearTimeout(camTimer);
      img.hidden = false;
      $('placeholder').hidden = true;
      $('signal').textContent = 'IMAGE RECEIVED';
      setCamHUD('Live feed', 'LIVE', 'live');
    };

    const handleError = () => {
      if (reqId !== camReqId) return;
      clearTimeout(camTimer);
      img.hidden = true;
      $('placeholder').hidden = false;
      $('signal').textContent = 'NO IMAGE';
      $('hint').textContent = 'Check Wi-Fi, camera IP and stream path';
      setCamHUD('No signal', 'NO SIGNAL', 'error');
    };

    img.onload = handleLoad;
    img.onerror = handleError;

    camTimer = setTimeout(() => {
      if (reqId !== camReqId) return;
      if (img.naturalWidth) handleLoad();
      else handleError();
    }, 8000);

    img.src = u.href;
  } catch {
    $('hint').textContent = 'Enter a full HTTP or HTTPS stream URL';
    setCamHUD('Invalid URL', 'ERROR', 'error');
  }
};

render();
