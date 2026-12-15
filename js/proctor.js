// Detects leaving the exam (tab, fullscreen, camera) and blocks copy/paste. DOM objects are injected.

export function createProctor({ doc, win, stream, isDesktop, onViolation }) {
  let fired = false;
  let active = false;
  const blocked = ['copy', 'cut', 'paste', 'contextmenu'];
  const tracks = stream ? stream.getTracks() : [];

  const violate = (reason) => {
    if (fired || !active) return;
    fired = true;
    onViolation(reason);
  };
  const onVisibility = () => { if (doc.visibilityState === 'hidden') violate('left_tab'); };
  const onPageHide = () => violate('left_tab');
  const onFullscreen = () => { if (isDesktop && !doc.fullscreenElement) violate('left_fullscreen'); };
  const onTrackEnded = () => violate('camera_lost');
  const prevent = (e) => e.preventDefault();

  function start() {
    active = true;
    doc.addEventListener('visibilitychange', onVisibility);
    win.addEventListener('pagehide', onPageHide);
    doc.addEventListener('fullscreenchange', onFullscreen);
    tracks.forEach((t) => t.addEventListener('ended', onTrackEnded));
    blocked.forEach((n) => doc.addEventListener(n, prevent));
  }

  function stop() {
    active = false;
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', onPageHide);
    doc.removeEventListener('fullscreenchange', onFullscreen);
    tracks.forEach((t) => t.removeEventListener('ended', onTrackEnded));
    blocked.forEach((n) => doc.removeEventListener(n, prevent));
  }

  return { start, stop };
}
