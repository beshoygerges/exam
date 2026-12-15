// Pure face-descriptor helpers (128-number vectors). No browser APIs.

export function euclid(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

function median(nums) {
  const s = nums.slice().sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function medianDescriptor(list) {
  if (!list || list.length === 0) return null;
  return list[0].map((_, i) => median(list.map((v) => v[i])));
}

export function attemptSignature({ ref, snaps }) {
  const all = [...(ref ? [ref] : []), ...(snaps || [])];
  return medianDescriptor(all);
}

export function findDuplicates(items, threshold) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const A = items[i], B = items[j];
      if (!A.signature || !B.signature) continue;
      if (A.email.toLowerCase() === B.email.toLowerCase()) continue;
      const distance = euclid(A.signature, B.signature);
      if (distance < threshold) out.push({ a: A.attemptId, b: B.attemptId, distance });
    }
  }
  return out.sort((x, y) => x.distance - y.distance);
}

export function selfInconsistency(descs, threshold) {
  const med = medianDescriptor(descs);
  if (!med) return false;
  return descs.some((d) => euclid(d, med) > threshold);
}
