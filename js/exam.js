import { API_URL, GOOGLE_CLIENT_ID } from './config.js';
import { createApi } from './api.js';
import { signIn as realSignIn } from './auth.js';
import { startCamera as realStartCamera, grabJpeg, waitForFrame, listCameras as realListCameras, cameraIsLive as realIsLive, checkBeforeStart } from './camera.js';
import { loadFaceModels as realLoadModels, describeFace as realDescribe } from './faces.js';
import { createProctor } from './proctor.js';
import { createSnapshotter } from './snapshots.js';

const params = new URLSearchParams(location.search);
const examId = params.get('exam') || '';
const $ = (id) => document.getElementById(id);

const MESSAGES = {
  self: 'اشطا عليك الامتحان وصل',
  time_up: 'انتهى الوقت. اشطا عليك الامتحان وصل',
  left_tab: 'تم إنهاء الامتحان لأنك خرجت من الصفحة. تم تسليم اللي أجبت عليه.',
  left_fullscreen: 'تم إنهاء الامتحان لأنك خرجت من الشاشة الكاملة. تم تسليم اللي أجبت عليه.',
  camera_lost: 'تم إنهاء الامتحان لأن الكاميرا اتقطعت. تم تسليم اللي أجبت عليه.',
  admin_closed: 'تم إغلاق الامتحان من المسؤول. تم تسليم اللي أجبت عليه.',
  already: 'مسموح لك تحل الامتحان مياااااااو واحدة بس',
};
const ERRORS = {
  not_allowed: 'الحساب ده مش مسموح له بالدخول للامتحان.',
  bad_token: 'تعذر التحقق من حساب جوجل، حاول تسجّل الدخول تاني.',
  no_questions: 'الامتحان لسه مفيهوش أسئلة.',
  network: 'تعذر الاتصال بالخادم. اتأكد من الإنترنت وحاول تاني.',
  camera_denied: 'الكاميرا مش مسموحة. لازم تسمح بيها عشان تدخل الامتحان. لو ظهرلك سؤال "السماح بالكاميرا" دوس سماح. ولو رفضته قبل كده: على الموبايل افتح إعدادات الجهاز > التطبيقات > المتصفح (Chrome أو Safari) > الأذونات > الكاميرا واختار سماح، وكمان دوس على القفل اللي جنب لينك الصفحة > الأذونات > الكاميرا > سماح. بعدين ارجع للصفحة (هتتجرب لوحدها) أو دوس "جرّب الكاميرا تاني".',
  camera_busy: 'الكاميرا مشغولة بتطبيق تاني. اقفل أي تطبيق أو تاب بيستخدمها (مكالمة فيديو، تصوير، تاب امتحان تاني) وبعدين دوس "جرّب الكاميرا تاني".',
  camera_lost: 'الكاميرا اتقفلت أو اتفصلت. دوس "جرّب الكاميرا تاني" وتأكد إنها مسموحة.',
  camera_no_picture: 'الكاميرا مش بتدّي صورة. اقفل أي تطبيق بيستخدمها وتأكد إن غطاءها مفتوح، وبعدين دوس "جرّب الكاميرا تاني".',
  no_face_start: 'احنا هنهزر يا ابني؟ 😄 مش شايفين وشك في الكاميرا. شيل أي حاجة قدامها واقعد قدامها والوش ظاهر كله، وبعدين دوس "ابدأ الامتحان" تاني.',
  no_camera: 'مفيش كاميرا متاحة على الجهاز ده. الكاميرا إجبارية للامتحان.',
};

function scoreText(s) {
  if (!s) return '';
  return `\nدرجتك: ${s.total} من ${s.max}` + (s.essayPending ? ' (درجة الأسئلة المكتوبة هتتضاف بعد التصحيح)' : '');
}

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
}
function message(title, body) {
  $('message-title').textContent = title;
  $('message-body').textContent = body;
  show('screen-message');
}
const fmtDate = (iso) => new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'full', timeStyle: 'short' });
const isDesktop = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && !!document.documentElement.requestFullscreen;

// Real or stubbed dependencies (?stub=1 uses a fake server, fake camera and fake faces for local testing).
const deps = { api: null, signIn: realSignIn, startCamera: realStartCamera, loadModels: realLoadModels, describe: realDescribe, listCameras: realListCameras, isLive: realIsLive };

async function setup() {
  // Dev modes only work on localhost: ?stub=1 = fake server; ?dev=1&api=URL&as=NAME = real API, fake sign-in/camera/faces.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const stubMode = local && params.get('stub') === '1';
  const devMode = local && params.get('dev') === '1';
  if (stubMode || devMode) {
    const stub = await import('../dev/stub.js');
    Object.assign(deps, {
      api: stubMode ? stub.createStubApi() : createApi({ url: params.get('api') || API_URL }),
      signIn: (c, el) => stub.stubSignIn(c, el, params.get('as') || 'stub'),
      startCamera: stub.stubCamera, loadModels: stub.stubLoadModels, describe: stub.stubDescribe,
      listCameras: async () => [], isLive: async () => true,
    });
  } else {
    deps.api = createApi({ url: API_URL });
  }
}

let cameraStream = null;
let idToken = null;
let cfg = null;

async function init() {
  await setup();
  if (!examId) return message('لينك غير صحيح', 'اطلب من المسؤول لينك الامتحان الصحيح.');
  try {
    cfg = await deps.api.call('publicConfig', { examId });
  } catch (e) {
    return message('تعذر فتح الامتحان', ERRORS[e.message] || 'الامتحان غير موجود أو حصل خطأ.');
  }
  if (cfg.state === 'notOpen') return message('الامتحان لسه مفتحش', 'هيفتح: ' + fmtDate(cfg.opensAt));
  if (cfg.state === 'closed') return message('الامتحان اتقفل', 'انتهت فترة الامتحان.');
  $('exam-title').textContent = cfg.title;
  $('exam-info').textContent = 'مدة الامتحان ' + cfg.durationMin + ' دقيقة، بتبدأ من لحظة ما تضغط "ابدأ". متاح لحد ' + fmtDate(cfg.closesAt) + '.';
  show('screen-signin');
  try {
    const r = await deps.signIn(GOOGLE_CLIENT_ID, $('google-button'));
    idToken = r.idToken;
  } catch (e) {
    $('signin-error').textContent = ERRORS.bad_token;
    return;
  }
  await consent();
}

async function consent() {
  show('screen-consent');
  const status = $('consent-status');
  const error = $('consent-error');
  const btn = $('start-btn');
  const check = $('consent-check');
  const picker = $('camera-select');
  const retry = $('camera-retry');
  let modelsReady = false;
  let live = false;
  const refresh = () => { btn.disabled = !(cameraStream && modelsReady && live && check.checked); };
  const NO_PICTURE = 'الكاميرا مفتوحة بس مش بتدّي صورة. اقفل أي برنامج تاني بيستخدمها (Zoom أو أي تاب تاني)، وتأكد إن غطاء الكاميرا مفتوح، وإن Windows مسموح للمتصفح يستخدم الكاميرا (Settings > Privacy > Camera). ولو عندك أكتر من كاميرا اختار غيرها من القايمة، وبعدين دوس "جرّب الكاميرا تاني".';
  const ready = () => { status.textContent = modelsReady ? 'الكاميرا شغالة وباينة. اقرأ وأكّد الموافقة وابدأ.' : 'الكاميرا شغالة. جاري تحميل المكتبات...'; };

  let opening = false;
  async function openCamera(deviceId) {
    if (opening) return;
    opening = true;
    try { await openCameraNow(deviceId); } finally { opening = false; }
  }
  async function openCameraNow(deviceId) {
    live = false;
    refresh();
    retry.classList.add('hidden');
    error.textContent = '';
    if (cameraStream) cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
    status.textContent = 'جاري تشغيل الكاميرا...';
    try {
      cameraStream = await deps.startCamera(deviceId);
      $('preview').srcObject = cameraStream;
    } catch (e) {
      error.textContent = ERRORS[e.message] || ERRORS.camera_denied;
      status.textContent = '';
      retry.classList.remove('hidden');
      return;
    }
    try {
      const cams = await deps.listCameras();
      const current = cameraStream.getVideoTracks()[0].getSettings().deviceId;
      picker.textContent = '';
      cams.forEach((c) => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.label; if (c.id === current) o.selected = true; picker.append(o); });
      picker.classList.toggle('hidden', cams.length < 2);
    } catch (e) { picker.classList.add('hidden'); }
    status.textContent = 'بنتأكد إن الكاميرا بتدّي صورة...';
    live = await deps.isLive($('preview'), cameraStream);
    if (!live) {
      error.textContent = NO_PICTURE;
      status.textContent = '';
      retry.classList.remove('hidden');
      return;
    }
    ready();
    refresh();
  }

  // Coming back from the phone's settings (or granting the permission) retries by itself.
  const autoRetry = () => { if (!cameraStream && !document.hidden) openCamera(picker.classList.contains('hidden') ? undefined : picker.value); };
  document.addEventListener('visibilitychange', autoRetry);
  window.addEventListener('focus', autoRetry);
  try {
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'camera' }).then((p) => { p.onchange = autoRetry; }).catch(() => {});
    }
  } catch (e) { /* not supported */ }

  check.addEventListener('change', refresh);
  picker.addEventListener('change', () => openCamera(picker.value));
  retry.addEventListener('click', () => openCamera(picker.classList.contains('hidden') ? undefined : picker.value));
  btn.addEventListener('click', onStart, { once: true });

  deps.loadModels().then(() => { modelsReady = true; if (live) ready(); refresh(); }).catch(() => {
    $('consent-error').textContent = 'تعذر تحميل مكتبة كشف الوش. اتأكد من الإنترنت وحدّث الصفحة.';
  });
  await openCamera();
}

function onStart() {
  $('start-btn').disabled = true;
  if (isDesktop) document.documentElement.requestFullscreen().catch(() => {});
  $('consent-status').textContent = 'بنتأكد من الكاميرا ووشك...';
  checkBeforeStart({ stream: cameraStream, video: $('preview'), isLive: deps.isLive, describe: deps.describe }).then(() => runExam()).catch((e) => {
    $('consent-error').textContent = ERRORS[e.message] || 'حصل خطأ: ' + e.message;
    $('consent-status').textContent = '';
    if (/^camera_/.test(e.message)) $('camera-retry').classList.remove('hidden');
    if (document.fullscreenElement) document.exitFullscreen();
    $('start-btn').disabled = false;
    $('start-btn').addEventListener('click', onStart, { once: true });
  });
}

// ---- exam run ----
let S = null; // run state

async function runExam() {
  const r = await deps.api.call('start', { idToken, examId });
  if (r.status === 'submitted') return finished(MESSAGES.already + scoreText(r.score), 'cat.webp');
  S = {
    token: r.sessionToken, endsAt: r.endsAt, offset: r.serverNow - Date.now(), answers: { ...r.answers },
    dirty: false, done: false, timers: [], proctor: null, snapper: null,
  };
  $('bar-title').textContent = cfg.title;
  renderQuestions(r.questions);
  show('screen-exam');

  S.proctor = createProctor({ doc: document, win: window, stream: cameraStream, isDesktop, onViolation: (why) => finish(why) });
  S.proctor.start();

  // Separate element so capture keeps working after the consent screen is hidden.
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = cameraStream;
  video.play().catch(() => {});
  S.snapper = createSnapshotter({
    intervalSec: cfg.snapshotIntervalSec,
    capture: async () => {
      const { descriptor, faceCount } = await deps.describe(video);
      return { imageBase64: grabJpeg(video), descriptor, faceCount };
    },
    send: (kind, p) => deps.api.call('snapshot', { sessionToken: S.token, kind, ...p }),
  });
  // Don't block the exam UI: take the reference photo once the camera has delivered a real frame.
  waitForFrame(video, 3000).then(() => { if (!S.done) S.snapper.start(); });

  S.timers.push(setInterval(tick, 250), setInterval(autosave, 30000));
  $('submit-btn').onclick = () => { if (confirm('تأكيد تسليم الامتحان؟')) finish('self'); };
  tick();
}

function renderQuestions(questions) {
  const ol = $('questions');
  ol.textContent = '';
  questions.forEach((q) => {
    const li = document.createElement('li');
    const t = document.createElement('div');
    t.className = 'q-text';
    t.textContent = q.text + ' ';
    const pts = document.createElement('span');
    pts.className = 'q-points';
    pts.textContent = '(' + q.points + ' درجة)';
    t.appendChild(pts);
    li.appendChild(t);
    if (q.type === 'mcq') {
      q.options.forEach((opt, i) => {
        const label = document.createElement('label');
        label.className = 'opt';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'q-' + q.qid;
        input.checked = S.answers[q.qid] === i;
        input.addEventListener('change', () => setAnswer(q.qid, i));
        label.append(input, document.createTextNode(opt));
        li.appendChild(label);
      });
    } else {
      const ta = document.createElement('textarea');
      ta.value = S.answers[q.qid] || '';
      ta.addEventListener('input', () => setAnswer(q.qid, ta.value));
      li.appendChild(ta);
    }
    ol.appendChild(li);
  });
}

function setAnswer(qid, v) { S.answers[qid] = v; S.dirty = true; }

function remainingMs() { return S.endsAt - (Date.now() + S.offset); }

function tick() {
  if (S.done) return;
  const ms = remainingMs();
  if (ms <= 0) return finish('time_up');
  const total = Math.ceil(ms / 1000);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  $('timer').textContent = mm + ':' + ss;
  $('timer').classList.toggle('low', total <= 60);
}

async function autosave() {
  if (S.done || !S.dirty || S.saving) return;
  S.dirty = false;
  S.saving = (async () => {
    try {
      const r = await deps.api.call('save', { sessionToken: S.token, answers: S.answers });
      S.offset = r.serverNow - Date.now();
      if (r.status !== 'active') finish('time_up');
    } catch (e) {
      S.dirty = true; // try again on the next tick
    } finally {
      S.saving = null;
    }
  })();
  return S.saving;
}

async function finish(reason) {
  if (!S || S.done) return;
  S.done = true;
  S.timers.forEach(clearInterval);
  S.proctor.stop();
  S.snapper.stop();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  finished('جاري إرسال إجاباتك... لا تغلق الصفحة.');
  const attempt = async () => {
    $('retry-btn').classList.add('hidden');
    if (S.saving) await S.saving; // let an in-flight autosave land before the final submit
    try {
      const r = await deps.api.call('submit', { sessionToken: S.token, reason, answers: S.answers });
      cameraStream.getTracks().forEach((t) => t.stop());
      const key = MESSAGES[r.reason] ? r.reason : MESSAGES[reason] ? reason : 'self';
      finished(MESSAGES[key] + scoreText(r.score), key === 'self' || key === 'time_up' ? 'sticker.webp' : key === 'already' ? 'cat.webp' : '');
    } catch (e) {
      $('done-message').textContent = 'تعذر إرسال إجاباتك. اتأكد من الإنترنت واضغط إعادة المحاولة. لا تغلق الصفحة.';
      $('retry-btn').classList.remove('hidden');
    }
  };
  $('retry-btn').onclick = attempt;
  attempt();
}

function finished(text, sticker) {
  $('done-message').textContent = text;
  if (sticker) $('done-sticker').src = sticker;
  $('done-sticker').classList.toggle('hidden', !sticker);
  show('screen-done');
}

// Error messages also pop up in the middle of the screen: on a phone the inline line can sit out of sight.
function showPopup(text) {
  const old = document.getElementById('popup');
  if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.id = 'popup';
  overlay.className = 'popup-overlay';
  overlay.setAttribute('role', 'alertdialog');
  const box = document.createElement('div');
  box.className = 'popup-box';
  const p = document.createElement('p');
  p.textContent = text;
  const ok = document.createElement('button');
  ok.textContent = 'تمام';
  ok.onclick = () => overlay.remove();
  box.append(p, ok);
  overlay.append(box);
  document.body.append(overlay);
}

['consent-error', 'signin-error', 'submit-error'].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  new MutationObserver(() => { if (el.textContent.trim()) showPopup(el.textContent.trim()); }).observe(el, { childList: true, characterData: true, subtree: true });
});

init();
