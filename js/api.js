// JSON-over-POST client for the Apps Script API with retry/backoff on transient failures.

export function createApi({ url, fetchFn = (...a) => fetch(...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), retries = 4 }) {
  async function once(action, body) {
    const payload = JSON.stringify({ ...body, action });
    const res = await fetchFn(url, {
      method: 'POST',
      // keepalive lets a final submit survive the page being hidden or closed, but browsers reject
      // keepalive bodies over 64 KiB, so large payloads (long essays) go as ordinary requests.
      keepalive: new TextEncoder().encode(payload).length < 60000,
      headers: { 'Content-Type': 'text/plain' },
      body: payload,
    });
    if (res.status >= 500) throw new Error('http_' + res.status);
    return res.json();
  }

  async function call(action, body = {}) {
    let delay = 500;
    for (let attempt = 0; ; attempt++) {
      let out;
      try {
        out = await once(action, body);
      } catch (e) {
        if (attempt >= retries) throw new Error('network');
        await sleep(delay);
        delay *= 2;
        continue;
      }
      if (out && out.ok) return out;
      if (out && out.error === 'busy' && attempt < retries) { await sleep(delay); delay *= 2; continue; }
      throw new Error((out && out.error) || 'server_error');
    }
  }

  return { call };
}
