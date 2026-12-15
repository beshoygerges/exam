// Google Identity Services sign-in. Browser only (verified manually, see docs/DEPLOY.md checklist).

let gsiLoaded = null;

function loadGsi() {
  if (!gsiLoaded) {
    gsiLoaded = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('gsi_load_failed'));
      document.head.appendChild(s);
    });
  }
  return gsiLoaded;
}

// Renders the Google button into `container` and resolves with the ID token after sign-in.
export async function signIn(clientId, container) {
  await loadGsi();
  return new Promise((resolve) => {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (resp) => resolve({ idToken: resp.credential }),
    });
    window.google.accounts.id.renderButton(container, { theme: 'outline', size: 'large', locale: 'ar' });
  });
}
