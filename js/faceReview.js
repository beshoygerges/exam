import { attemptSignature, findDuplicates, selfInconsistency } from './facematch.js';

const usable = (f) => f && f.descriptor && f.faceCount === 1;

// Pure: turns the admin faces payload into duplicate pairs and per-attempt badges.
export function computeReview(attempts, threshold) {
  const items = [];
  const badges = {};
  const byId = {};
  for (const a of attempts) {
    byId[a.attemptId] = a;
    const good = [a.ref, ...a.snaps].filter(usable).map((f) => f.descriptor);
    const b = [];
    if (a.snaps.some((s) => s.faceCount === 0)) b.push('no_face');
    if (a.snaps.some((s) => s.faceCount > 1)) b.push('multi_face');
    if (selfInconsistency(good, threshold)) b.push('inconsistent');
    badges[a.attemptId] = b;
    const sig = attemptSignature({ ref: usable(a.ref) ? a.ref.descriptor : null, snaps: a.snaps.filter(usable).map((s) => s.descriptor) });
    if (sig) items.push({ attemptId: a.attemptId, email: a.email, signature: sig });
  }
  const pairs = findDuplicates(items, threshold).map((p) => ({
    ...p,
    aEmail: byId[p.a].email, bEmail: byId[p.b].email,
    aFile: byId[p.a].ref ? byId[p.a].ref.fileId : '', bFile: byId[p.b].ref ? byId[p.b].ref.fileId : '',
  }));
  return { pairs, badges };
}

const LABELS = { no_face: 'لقطة بدون وش', multi_face: 'أكتر من وش', inconsistent: 'وش مختلف داخل المحاولة' };

// Renders the review UI. loadImage(fileId) -> Promise<dataUrl>; onPurge() -> Promise.
export function renderFaceReview(container, data, initialThreshold, loadImage, onPurge) {
  container.textContent = '';
  const ctl = document.createElement('div');
  ctl.className = 'row';
  const label = document.createElement('label');
  const slider = document.createElement('input');
  slider.type = 'range'; slider.min = '0.2'; slider.max = '0.9'; slider.step = '0.01'; slider.value = String(initialThreshold);
  const val = document.createElement('strong');
  label.append('حد التشابه: ', val, slider);
  const purge = document.createElement('button');
  purge.className = 'secondary';
  purge.textContent = 'مسح الصور والبصمات';
  purge.onclick = async () => {
    if (confirm('هيتم مسح كل الصور والبصمات لهذا الامتحان نهائيًا. متأكد؟')) { await onPurge(); container.textContent = 'تم المسح.'; }
  };
  ctl.append(label, purge);
  const out = document.createElement('div');
  container.append(ctl, out);

  function draw() {
    const t = Number(slider.value);
    val.textContent = t.toFixed(2);
    const { pairs, badges } = computeReview(data.attempts, t);
    out.textContent = '';
    const h = document.createElement('h3');
    h.textContent = 'مشتبه في تكرارهم (' + pairs.length + ')';
    out.appendChild(h);
    if (!pairs.length) out.appendChild(Object.assign(document.createElement('p'), { textContent: 'لا يوجد تشابه تحت الحد ده.' }));
    pairs.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'card pair';
      for (const [file, email] of [[p.aFile, p.aEmail], [p.bFile, p.bEmail]]) {
        const box = document.createElement('div');
        const img = document.createElement('img');
        img.alt = email;
        if (file) loadImage(file).then((u) => { img.src = u; }).catch(() => {});
        box.append(img, Object.assign(document.createElement('div'), { textContent: email }));
        card.appendChild(box);
      }
      card.appendChild(Object.assign(document.createElement('strong'), { textContent: 'المسافة: ' + p.distance.toFixed(3) }));
      out.appendChild(card);
    });
    const h2 = document.createElement('h3');
    h2.textContent = 'علامات المحاولات';
    out.appendChild(h2);
    data.attempts.forEach((a) => {
      const b = badges[a.attemptId];
      if (!b.length) return;
      const row = document.createElement('div');
      row.append(a.email + ' ');
      b.forEach((k) => row.appendChild(Object.assign(document.createElement('span'), { className: 'badge', textContent: LABELS[k] })));
      out.appendChild(row);
    });
  }
  slider.addEventListener('input', draw);
  draw();
}
