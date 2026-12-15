// Face detection + 128-d descriptors in the browser via face-api (CDN). Browser only.

const LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/dist/face-api.js';
const MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/model/';

let ready = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('faceapi_load_failed'));
    document.head.appendChild(s);
  });
}

export function loadFaceModels() {
  if (!ready) {
    ready = (async () => {
      await loadScript(LIB);
      const f = window.faceapi;
      await Promise.all([
        f.nets.tinyFaceDetector.loadFromUri(MODELS),
        f.nets.faceLandmark68Net.loadFromUri(MODELS),
        f.nets.faceRecognitionNet.loadFromUri(MODELS),
      ]);
    })();
  }
  return ready;
}

// Returns {descriptor: number[128] | null, faceCount}. Descriptor belongs to the largest face.
export async function describeFace(videoEl) {
  const f = window.faceapi;
  const opts = new f.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
  const all = await f.detectAllFaces(videoEl, opts).withFaceLandmarks().withFaceDescriptors();
  if (all.length === 0) return { descriptor: null, faceCount: 0 };
  const biggest = all.reduce((a, b) => (b.detection.box.area > a.detection.box.area ? b : a));
  return { descriptor: Array.from(biggest.descriptor), faceCount: all.length };
}
