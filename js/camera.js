// Camera access and JPEG capture. Browser only.

export async function startCamera(deviceId) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no_camera');
  const video = { width: { ideal: 640 }, height: { ideal: 480 } };
  if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = 'user';
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (e) {
    if (e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) throw new Error('no_camera');
    if (e && (e.name === 'NotReadableError' || e.name === 'AbortError')) throw new Error('camera_busy');
    throw new Error('camera_denied');
  }
}

// Returns base64 JPEG (no data: prefix), scaled to at most maxWidth.
export function grabJpeg(videoEl, maxWidth = 320, quality = 0.6) {
  const w = videoEl.videoWidth || 640;
  const h = videoEl.videoHeight || 480;
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1];
}

// Resolves true once the video has a decodable frame (readyState >= 2), false if it never does within timeoutMs.
export function waitForFrame(videoEl, timeoutMs = 3000) {
  if (videoEl.readyState >= 2) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (ok) => { clearTimeout(timer); videoEl.removeEventListener('loadeddata', onData); resolve(ok); };
    const onData = () => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    videoEl.addEventListener('loadeddata', onData);
  });
}

// Cameras the browser can see: [{ id, label }]. Labels only show once permission was granted.
export function isPhone(ua) {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua || '');
}

// On phones no list is offered: the front camera is always used.
export async function listCameras() {
  if (isPhone(typeof navigator !== 'undefined' ? navigator.userAgent : '')) return [];
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || 'كاميرا ' + (i + 1) }));
}

// True when two frames (RGBA arrays) differ the way a live sensor's do. A blocked or frozen camera sends an identical placeholder every frame.
export function framesDiffer(a, b, minMeanDiff = 0.3) {
  if (!a || !b || a.length !== b.length || a.length === 0) return false;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length >= minMeanDiff;
}

function smallFrame(videoEl) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(videoEl, 0, 0, 64, 48);
  return ctx.getImageData(0, 0, 64, 48).data;
}

// Is the camera really delivering moving video? Compares a few frames over about a second.
export async function cameraIsLive(videoEl, stream) {
  const track = stream && stream.getVideoTracks()[0];
  if (!track || track.readyState !== 'live') return false;
  if (!(await waitForFrame(videoEl, 3000))) return false;
  let prev = smallFrame(videoEl);
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const next = smallFrame(videoEl);
    if (framesDiffer(prev, next)) return true;
    prev = next;
  }
  return false;
}

// Last gate before the exam clock starts: the camera must still be live, moving, and see a face.
export async function checkBeforeStart({ stream, video, isLive, describe }) {
  if (!stream || !stream.getVideoTracks().some((t) => t.readyState === 'live')) throw new Error('camera_lost');
  if (!(await isLive(video, stream))) throw new Error('camera_no_picture');
  const { faceCount } = await describe(video);
  if (!faceCount) throw new Error('no_face_start');
}
