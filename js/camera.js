// Camera access and JPEG capture. Browser only.

export async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no_camera');
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
  } catch (e) {
    if (e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) throw new Error('no_camera');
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
