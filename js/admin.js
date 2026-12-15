import { API_URL, GOOGLE_CLIENT_ID } from './config.js';
import { createApi } from './api.js';
import { signIn as realSignIn } from './auth.js';
import { renderFaceReview } from './faceReview.js';
import { toCsv } from './csv.js';

const params = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const dev = LOCAL && params.get('dev') === '1';
const $ = (id) => document.getElementById(id);
const ERR = {
  not_admin: 'الحساب ده مش مسجّل كمسؤول.', unauthorized: 'انتهت الجلسة، سجّل الدخول تاني.',
  invalid_exam: 'بيانات الامتحان غير صحيحة (المدة، أو وقت الفتح لازم يكون قبل الإغلاق).',
  invalid_question: 'بيانات السؤال غير صحيحة.', network: 'تعذر الاتصال بالخادم.',
};

const api = createApi({ url: (dev && params.get('api')) || API_URL });
let token = null;
let exams = [];
let cur = null; // current exam object
let tab = 'settings';

const A = (action, body = {}) => api.call(action, { adminToken: token, ...body });
const fail = (e) => { $('app-error').textContent = ERR[e.message] || 'حصل خطأ: ' + e.message; };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'onclick' || k === 'oninput' || k === 'onchange') el[k] = v;
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach((c) => el.append(c instanceof Node ? c : document.createTextNode(String(c))));
  return el;
}
const field = (label, input) => h('label', {}, label, input);

const pad = (n) => String(n).padStart(2, '0');
function toLocalInput(iso) {
  const d = new Date(iso);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
const fromLocalInput = (v) => new Date(v).toISOString();

async function login() {
  let idToken;
  if (dev) {
    const stub = await import('../dev/stub.js');
    ({ idToken } = await stub.stubSignIn(GOOGLE_CLIENT_ID, $('google-button'), params.get('as') || 'root'));
  } else {
    ({ idToken } = await realSignIn(GOOGLE_CLIENT_ID, $('google-button')));
  }
  try {
    token = (await api.call('adminLogin', { idToken })).adminToken;
  } catch (e) {
    $('login-error').textContent = ERR[e.message] || 'تعذر تسجيل الدخول.';
    return;
  }
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
  await loadExams();
}

async function loadExams(selectId) {
  try { exams = (await A('adminListExams')).exams; } catch (e) { return fail(e); }
  const sel = $('exam-select');
  sel.textContent = '';
  exams.forEach((x) => sel.append(h('option', { value: x.examId }, x.title)));
  cur = exams.find((x) => x.examId === (selectId || (cur && cur.examId))) || exams[0] || null;
  if (cur) sel.value = cur.examId;
  render();
}

function render() {
  $('app-error').textContent = '';
  document.querySelectorAll('nav.tabs button').forEach((b) => { b.className = b.dataset.tab === tab ? '' : 'secondary'; });
  const p = $('panel');
  p.textContent = '';
  if (!cur && tab !== 'settings') { p.textContent = 'اعمل امتحان جديد الأول.'; return; }
  ({ settings: renderSettings, questions: renderQuestions, results: renderResults, faces: renderFaces })[tab](p);
}

// ---- settings ----
function newExamDraft() {
  const now = new Date();
  const week = new Date(now.getTime() + 7 * 86400000);
  return { examId: '', title: 'امتحان جديد', durationMin: 15, opensAt: now.toISOString(), closesAt: week.toISOString(),
    active: true, shuffle: true, clipToClose: false, allowlistEnabled: false, allowlist: '',
    snapshotIntervalSec: 60, faceThreshold: 0.5, retentionDays: 30, showScore: false };
}

function renderSettings(p) {
  const e = cur || newExamDraft();
  const f = {
    title: h('input', { type: 'text', value: e.title }),
    durationMin: h('input', { type: 'number', min: '1', value: e.durationMin }),
    opensAt: h('input', { type: 'datetime-local', value: toLocalInput(e.opensAt) }),
    closesAt: h('input', { type: 'datetime-local', value: toLocalInput(e.closesAt) }),
    active: h('input', { type: 'checkbox', checked: e.active }),
    shuffle: h('input', { type: 'checkbox', checked: e.shuffle }),
    showScore: h('input', { type: 'checkbox', checked: e.showScore }),
    clipToClose: h('input', { type: 'checkbox', checked: e.clipToClose }),
    allowlistEnabled: h('input', { type: 'checkbox', checked: e.allowlistEnabled }),
    allowlist: h('textarea', {}, e.allowlist),
    snapshotIntervalSec: h('input', { type: 'number', min: '10', value: e.snapshotIntervalSec }),
    faceThreshold: h('input', { type: 'number', step: '0.01', min: '0.1', max: '1', value: e.faceThreshold }),
    retentionDays: h('input', { type: 'number', min: '1', value: e.retentionDays }),
  };
  const preset = (label, days) => h('button', { class: 'secondary', type: 'button', onclick: () => {
    f.closesAt.value = toLocalInput(new Date(new Date(f.opensAt.value).getTime() + days * 86400000).toISOString());
  } }, label);
  p.append(
    field('عنوان الامتحان', f.title), field('مدة كل شخص (دقائق)', f.durationMin),
    field('وقت الفتح', f.opensAt), field('وقت الإغلاق', f.closesAt),
    h('div', { class: 'row' }, 'تحديد سريع من وقت الفتح:', preset('يومين', 2), preset('أسبوع', 7), preset('شهر', 30)),
    h('label', { class: 'check' }, f.active, ' الامتحان مفعّل'),
    h('label', { class: 'check' }, f.shuffle, ' خلط الأسئلة والخيارات لكل شخص'),
    h('label', { class: 'check' }, f.showScore, ' إظهار الدرجة للطالب بعد التسليم (لو مقفول، الدرجات عندك إنت بس)'),
    h('label', { class: 'check' }, f.clipToClose, ' قص مدة اللي بدأ قرب الإغلاق عند وقت الإغلاق'),
    h('label', { class: 'check' }, f.allowlistEnabled, ' السماح لإيميلات محددة فقط'),
    field('الإيميلات المسموحة (مفصولة بفاصلة)', f.allowlist),
    field('تكرار لقطات الكاميرا (ثواني)', f.snapshotIntervalSec), field('حد تشابه الوشوش الافتراضي', f.faceThreshold),
    field('أيام الاحتفاظ بالصور', f.retentionDays),
  );
  const save = h('button', { onclick: async () => {
    const exam = { ...(cur || {}), title: f.title.value, durationMin: Number(f.durationMin.value),
      opensAt: fromLocalInput(f.opensAt.value), closesAt: fromLocalInput(f.closesAt.value),
      active: f.active.checked, shuffle: f.shuffle.checked, clipToClose: f.clipToClose.checked,
      allowlistEnabled: f.allowlistEnabled.checked, allowlist: f.allowlist.value,
      snapshotIntervalSec: Number(f.snapshotIntervalSec.value), faceThreshold: Number(f.faceThreshold.value),
      retentionDays: Number(f.retentionDays.value), showScore: f.showScore.checked };
    try { const r = await A('adminSaveExam', { exam }); await loadExams(r.examId); $('app-error').textContent = ''; } catch (err) { fail(err); }
  } }, 'حفظ');
  p.append(h('div', { class: 'row' }, save));
  if (cur) {
    const link = new URL('index.html?exam=' + cur.examId, location.href).href;
    p.append(
      h('div', { class: 'card' }, 'لينك الامتحان: ', h('input', { type: 'text', readonly: true, value: link, id: 'exam-link' }),
        h('button', { class: 'secondary', onclick: () => navigator.clipboard && navigator.clipboard.writeText(link) }, 'نسخ')),
      h('button', { class: 'secondary', onclick: async () => {
        if (!confirm('هيتقفل الامتحان وكل المحاولات الشغالة هتتسلّم. متأكد؟')) return;
        try { const r = await A('adminCloseNow', { examId: cur.examId }); await loadExams(cur.examId); alert('تم. محاولات اتسلّمت: ' + r.closed); } catch (err) { fail(err); }
      } }, 'قفل الامتحان الآن'),
    );
  }
}

// ---- questions ----
async function renderQuestions(p) {
  let qs;
  try { qs = (await A('adminListQuestions', { examId: cur.examId })).questions; } catch (e) { return fail(e); }
  const list = h('div');
  qs.forEach((q, i) => {
    const move = (d) => async () => {
      const ids = qs.map((x) => x.qid);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { await A('adminReorder', { examId: cur.examId, qids: ids }); render(); } catch (e) { fail(e); }
    };
    list.append(h('div', { class: 'card' },
      h('strong', {}, (i + 1) + '. ' + q.text), ' ', h('span', { class: 'q-points' }, '(' + q.type + '، ' + q.points + ' درجة)'),
      q.type === 'mcq' ? h('ol', {}, q.options.map((o, k) => h('li', {}, o + (k === q.correctIndex ? '  ✔' : '')))) : '',
      h('div', { class: 'row' },
        h('button', { class: 'secondary', onclick: () => form(q) }, 'تعديل'),
        h('button', { class: 'secondary', disabled: i === 0, onclick: move(-1) }, '↑'),
        h('button', { class: 'secondary', disabled: i === qs.length - 1, onclick: move(1) }, '↓'),
        h('button', { class: 'secondary', onclick: async () => {
          if (!confirm('حذف السؤال؟ اللي بدأوا بالفعل مش هيتأثروا.')) return;
          try { await A('adminDeleteQuestion', { qid: q.qid }); render(); } catch (e) { fail(e); }
        } }, 'حذف'))));
  });
  const formBox = h('div');
  p.append(list, h('button', { onclick: () => form(null) }, 'إضافة سؤال'), formBox);

  function form(q) {
    formBox.textContent = '';
    const type = h('select', {}, h('option', { value: 'mcq' }, 'اختيار من متعدد'), h('option', { value: 'essay' }, 'مكتوب'));
    type.value = q ? q.type : 'mcq';
    const text = h('textarea', {}, q ? q.text : '');
    const opts = h('textarea', { placeholder: 'خيار في كل سطر' }, q && q.options ? q.options.join('\n') : '');
    const correct = h('select');
    const points = h('input', { type: 'number', min: '0.5', step: '0.5', value: q ? q.points : 1 });
    const model = h('textarea', {}, q && q.modelAnswer ? q.modelAnswer : '');
    const optBox = h('div', {}, field('الخيارات', opts), field('رقم الإجابة الصحيحة', correct));
    const syncCorrect = () => {
      const n = opts.value.split('\n').filter((s) => s.trim()).length;
      const keep = correct.value;
      correct.textContent = '';
      for (let i = 0; i < n; i++) correct.append(h('option', { value: String(i) }, String(i + 1)));
      correct.value = keep && Number(keep) < n ? keep : q && q.correctIndex !== undefined && q.correctIndex < n ? String(q.correctIndex) : '0';
    };
    const syncType = () => { optBox.classList.toggle('hidden', type.value !== 'mcq'); };
    opts.oninput = syncCorrect; type.onchange = syncType;
    syncCorrect(); syncType();
    formBox.append(h('div', { class: 'card' }, field('النوع', type), field('نص السؤال', text), optBox,
      field('الدرجة', points), field('إجابة نموذجية (ليك فقط)', model),
      h('button', { onclick: async () => {
        const question = { qid: q ? q.qid : undefined, type: type.value, text: text.value, points: Number(points.value), modelAnswer: model.value };
        if (type.value === 'mcq') {
          question.options = opts.value.split('\n').map((s) => s.trim()).filter(Boolean);
          question.correctIndex = Number(correct.value);
        }
        try { await A('adminSaveQuestion', { examId: cur.examId, question }); render(); } catch (e) { fail(e); }
      } }, 'حفظ السؤال')));
  }
}

// ---- results ----
async function renderResults(p) {
  let rows;
  try { rows = (await A('adminResults', { examId: cur.examId })).rows; } catch (e) { return fail(e); }
  const cols = [['email', 'الإيميل'], ['name', 'الاسم'], ['status', 'الحالة'], ['reason', 'سبب التسليم'], ['late', 'متأخر'],
    ['durationUsedSec', 'المدة (ث)'], ['mcqScore', 'اختيار'], ['essayScore', 'مكتوب'], ['total', 'المجموع'], ['flags', 'علامات']];
  let sortKey = null, dir = 1;
  const table = h('table');
  const draw = () => {
    table.textContent = '';
    const sorted = rows.slice();
    if (sortKey) sorted.sort((a, b) => (a[sortKey] > b[sortKey] ? 1 : a[sortKey] < b[sortKey] ? -1 : 0) * dir);
    table.append(h('tr', {}, cols.map(([k, t]) => h('th', { onclick: () => { dir = sortKey === k ? -dir : 1; sortKey = k; draw(); } }, t)), h('th', {}, 'الصور'), h('th', {}, 'تصحيح'), h('th', {}, 'حذف')));
    sorted.forEach((r) => {
      const grade = h('input', { type: 'number', min: '0', step: '0.5', value: r.essayScore });
      const det = r.essayAnswers.length ? h('details', {}, h('summary', {}, 'الإجابات المكتوبة'),
        r.essayAnswers.map((a) => h('div', { class: 'card' }, h('div', {}, a.text + ' (' + a.points + ')'), h('div', { style: 'white-space:pre-wrap' }, a.answer || '—'))),
        grade, h('button', { onclick: async () => {
          try { await A('adminGradeEssay', { attemptId: r.attemptId, score: Number(grade.value) }); render(); } catch (e) { fail(e); }
        } }, 'حفظ الدرجة')) : '—';
      const outOf = { mcqScore: r.mcqMax, essayScore: r.essayMax, total: r.totalMax };
      const cell = (k) => (k in outOf && outOf[k] !== undefined ? r[k] + ' من ' + outOf[k] : Array.isArray(r[k]) ? r[k].join(', ') : r[k] === null ? '' : String(r[k]));
      table.append(h('tr', {}, cols.map(([k]) => h('td', {}, cell(k))), h('td', {}, r.photosUrl ? h('a', { href: r.photosUrl, target: '_blank', rel: 'noopener' }, 'فتح الصور') : '—'), h('td', {}, det),
        h('td', {}, h('button', { class: 'secondary', onclick: async () => {
          if (!confirm('حذف محاولة ' + (r.name || r.email) + ' بإجاباتها وصورها نهائياً؟ هيقدر يدخل الامتحان من جديد.')) return;
          try { await A('adminDeleteAttempt', { attemptId: r.attemptId }); render(); } catch (e) { fail(e); }
        } }, 'حذف'))));
    });
  };
  draw();
  p.append(h('button', { class: 'secondary', onclick: () => {
    const csv = toCsv(cols.map(([, t]) => t), rows.map((r) => cols.map(([k]) => (Array.isArray(r[k]) ? r[k].join(' ') : r[k]))));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'results.csv' });
    document.body.append(a); a.click(); a.remove();
  } }, 'تصدير CSV'), h('div', { style: 'overflow-x:auto' }, table));
}

// ---- faces ----
async function renderFaces(p) {
  let data;
  try { data = await A('adminFaces', { examId: cur.examId }); } catch (e) { return fail(e); }
  const box = h('div');
  p.append(box);
  renderFaceReview(box, data, data.threshold, async (fileId) => (await A('adminImage', { fileId })).dataUrl,
    () => A('adminPurge', { examId: cur.examId }));
}

document.querySelectorAll('nav.tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
$('exam-select').onchange = (e) => { cur = exams.find((x) => x.examId === e.target.value); render(); };
$('new-exam').onclick = () => { cur = null; tab = 'settings'; render(); };
login();
