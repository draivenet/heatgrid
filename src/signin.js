// Sign-in helpers without any Worker state, so they can be tested on their own.
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// Where to go after sign-in: only ever a page on this site.
export function safeNext(next, origin) {
  try {
    const u = new URL(next || '/', origin);
    if (u.origin === origin) return u.href;
  } catch { /* not an address */ }
  return `${origin}/`;
}

// Only GitHub accounts can be admins: their login is unique and checked by GitHub.
// Local dev sign-in has no provider at all.
export function isAdminUser(user, env) {
  if (user.google_id) return false;
  if (!user.github_id && env.DEV_LOGIN !== '1') return false;
  const admins = (env.ADMIN_LOGINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return admins.includes(String(user.login).toLowerCase());
}

export async function googleAuthUrl({ clientId, redirectUri, state, verifier }) {
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid profile', state,
    code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  })}`;
}

// Reads the ID token Google's token endpoint returned. It came straight from Google over HTTPS in
// exchange for our secret, so Google's docs say the signature needs no separate check.
export function readGoogleToken(idToken, clientId, t = Date.now()) {
  let c;
  try {
    const raw = atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    c = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (x) => x.charCodeAt(0))));
  } catch { return null; }
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) return null;
  if (c.aud !== clientId || !(c.exp * 1000 > t) || typeof c.sub !== 'string' || !c.sub) return null;
  return { id: c.sub, name: String(c.name || 'Google user').slice(0, 80) };
}
