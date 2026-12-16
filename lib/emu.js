// Accès direct aux simulateurs, pour les tests : création de comptes, vérification d'adresse, lecture et écriture brutes.
const PROJECT = 'demo-seuil';
const AUTH = 'http://127.0.0.1:9099';
const FS = 'http://127.0.0.1:8080';
const DOCS = FS + '/v1/projects/' + PROJECT + '/databases/(default)/documents';

async function j(url, opts) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (e) {
    body = text;
  }
  return { status: res.status, body };
}
const post = (url, body, headers) => j(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: JSON.stringify(body) });

async function reset() {
  await j(AUTH + '/emulator/v1/projects/' + PROJECT + '/accounts', { method: 'DELETE' });
  await j(FS + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' });
}
async function signUp(email, password) {
  const r = await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { email, password, returnSecureToken: true });
  if (r.status !== 200) throw new Error('signUp ' + JSON.stringify(r.body));
  return { uid: r.body.localId, idToken: r.body.idToken, refreshToken: r.body.refreshToken, email };
}
async function oobCodes() {
  const r = await j(AUTH + '/emulator/v1/projects/' + PROJECT + '/oobCodes');
  return (r.body && r.body.oobCodes) || [];
}
// Fait comme si la personne avait cliqué sur le lien reçu par e-mail.
async function verify(user) {
  await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo', { requestType: 'VERIFY_EMAIL', idToken: user.idToken });
  const code = (await oobCodes()).filter((c) => c.email === user.email && c.requestType === 'VERIFY_EMAIL').pop();
  if (!code) throw new Error('aucun code de vérification pour ' + user.email);
  const r = await post(AUTH + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo', { oobCode: code.oobCode });
  if (r.status !== 200) throw new Error('verify ' + JSON.stringify(r.body));
  return refresh(user);
}
async function clickLink(email, type) {
  const code = (await oobCodes()).filter((c) => c.email === email && c.requestType === type).pop();
  if (!code) throw new Error('aucun lien ' + type + ' pour ' + email);
  return code;
}
// Ouvre le lien reçu (vérification d'adresse) ; pour un nouveau mot de passe, le donner en plus.
async function openLink(code, newPassword) {
  const res = await fetch(code.oobLink + (newPassword ? '&newPassword=' + encodeURIComponent(newPassword) : ''));
  await res.text();
  if (res.status !== 200) throw new Error('lien refusé : ' + res.status);
  return res.status;
}
async function refresh(user) {
  const res = await fetch(AUTH + '/securetoken.googleapis.com/v1/token?key=demo', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(user.refreshToken) });
  const body = await res.json();
  if (!body.id_token) throw new Error('refresh ' + JSON.stringify(body));
  return Object.assign({}, user, { idToken: body.id_token, refreshToken: body.refresh_token });
}
// Valeur JSON → valeur typée de la base, et inversement.
function enc(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  const fields = {};
  for (const k of Object.keys(v)) fields[k] = enc(v[k]);
  return { mapValue: { fields } };
}
function dec(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return decFields(v.mapValue.fields || {});
  return undefined;
}
const decFields = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, dec(v)]));
const auth = (user) => (user ? { authorization: 'Bearer ' + user.idToken } : {});
// Jeton spécial du simulateur : passe outre les règles (pour préparer ou inspecter les données).
const ADMIN = { idToken: 'owner' };

const db = {
  async get(user, path) {
    const r = await j(DOCS + '/' + path, { headers: auth(user) });
    return { status: r.status, data: r.status === 200 ? decFields(r.body.fields) : null, error: r.body && r.body.error ? r.body.error.status : null };
  },
  async set(user, path, data) {
    const r = await j(DOCS + '/' + path, { method: 'PATCH', headers: Object.assign({ 'content-type': 'application/json' }, auth(user)), body: JSON.stringify({ fields: enc(data).mapValue.fields }) });
    return { status: r.status, error: r.body && r.body.error ? r.body.error.status : null };
  },
  async del(user, path) {
    const r = await j(DOCS + '/' + path, { method: 'DELETE', headers: auth(user) });
    return { status: r.status, error: r.body && r.body.error ? r.body.error.status : null };
  },
  async list(user, path) {
    const r = await j(DOCS + '/' + path, { headers: auth(user) });
    return { status: r.status, ids: r.status === 200 ? (r.body.documents || []).map((d) => d.name.split('/').pop()) : null, error: r.body && r.body.error ? r.body.error.status : null };
  },
};
module.exports = { PROJECT, AUTH, FS, reset, signUp, verify, refresh, oobCodes, clickLink, openLink, db, ADMIN, enc, dec };
