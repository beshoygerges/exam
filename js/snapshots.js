// Takes a reference snapshot, then one every intervalSec. Failures are swallowed so the schedule survives.

export function createSnapshotter({ intervalSec, capture, send, setInterval = globalThis.setInterval.bind(globalThis), clearInterval = globalThis.clearInterval.bind(globalThis) }) {
  let timer = null;

  async function snapNow(kind) {
    try {
      const payload = await capture(kind);
      await send(kind, payload);
    } catch (e) {
      // offline or camera hiccup: skip this snapshot, keep the schedule
    }
  }

  async function start() {
    await snapNow('ref');
    timer = setInterval(() => snapNow('snap'), intervalSec * 1000);
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  return { start, stop, snapNow };
}
