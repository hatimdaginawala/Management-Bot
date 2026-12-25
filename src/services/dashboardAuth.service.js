import crypto from 'node:crypto';
import config from '../config/index.js';
import * as userRepo from '../db/repositories/user.repository.js';
import * as sessionRepo from '../db/repositories/dashboardSession.repository.js';
import * as permissionService from './permission.service.js';

const COOKIE = '24gr_session';
const STATE_COOKIE = '24gr_oauth_state';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const STATE_SECONDS = 10 * 60;

function oauthConfig() {
  const { oauth } = config.discord;
  if (!oauth.clientId || !oauth.clientSecret || !oauth.redirectUri || !config.session.secret) {
    const error = new Error('Discord dashboard OAuth is not configured. Set DISCORD_OAUTH_CLIENT_ID, DISCORD_OAUTH_CLIENT_SECRET, DISCORD_OAUTH_REDIRECT_URI and SESSION_SECRET.');
    error.statusCode = 503;
    throw error;
  }
  return oauth;
}
function sign(value) {
  return crypto.createHmac('sha256', config.session.secret).update(value).digest('base64url');
}
function encodeState(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + sign(body);
}
function decodeState(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return payload.exp > Math.floor(Date.now() / 1000) ? payload : null;
  } catch { return null; }
}
function cookieOptions(maxAge) {
  return { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/', maxAge };
}
function parseCookies(header = '') {
  const result = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    try { result[key] = decodeURIComponent(part.slice(index + 1).trim()); } catch { /* ignore malformed cookie */ }
  }
  return result;
}
export async function getSession(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return null;
  return sessionRepo.findValid(token);
}
export async function clearSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await sessionRepo.destroy(token);
  res.clearCookie(COOKIE, { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' });
  res.clearCookie(STATE_COOKIE, { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' });
}
export function beginDiscordLogin(res) {
  const oauth = oauthConfig();
  const state = crypto.randomBytes(32).toString('base64url');
  res.cookie(STATE_COOKIE, encodeState({ value: state, exp: Math.floor(Date.now() / 1000) + STATE_SECONDS }), cookieOptions(STATE_SECONDS * 1000));
  const params = new URLSearchParams({
    client_id: oauth.clientId,
    redirect_uri: oauth.redirectUri,
    response_type: 'code',
    scope: 'identify guilds.members.read',
    state,
    prompt: 'consent',
  });
  return 'https://discord.com/oauth2/authorize?' + params.toString();
}
async function discordRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Discord authentication request failed.');
    error.statusCode = response.status === 401 ? 401 : 502;
    throw error;
  }
  return data;
}
export async function completeDiscordLogin(req, res) {
  const oauth = oauthConfig();
  const cookies = parseCookies(req.headers.cookie);
  const state = decodeState(cookies[STATE_COOKIE]);
  if (!state || !req.query.state || state.value !== req.query.state) {
    const error = new Error('OAuth state validation failed. Please try signing in again.');
    error.statusCode = 400;
    throw error;
  }
  if (req.query.error) {
    const error = new Error('Discord authorization was cancelled or denied.');
    error.statusCode = 401;
    throw error;
  }
  const code = req.query.code;
  if (!code || typeof code !== 'string') {
    const error = new Error('Discord did not return an authorization code.');
    error.statusCode = 400;
    throw error;
  }
  const form = new URLSearchParams({
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: oauth.redirectUri,
  });
  const token = await discordRequest('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const identity = await discordRequest('https://discord.com/api/v10/users/@me', {
    headers: { Authorization: 'Bearer ' + token.access_token },
  });
  if (!/^\d{17,20}$/.test(identity.id || '')) {
    const error = new Error('Discord returned an invalid user identity.');
    error.statusCode = 401;
    throw error;
  }
  const memberResponse = await fetch('https://discord.com/api/v10/users/@me/guilds/' + config.discord.guildId + '/member', {
    headers: { Authorization: 'Bearer ' + token.access_token },
  });
  if (memberResponse.status === 404 || memberResponse.status === 403) {
    const error = new Error('You must be a member of the 24th Guard Rifles Discord server to access this dashboard.');
    error.statusCode = 403;
    throw error;
  }
  if (!memberResponse.ok) {
    const error = new Error('Unable to verify Discord server membership. Please try again later.');
    error.statusCode = 502;
    throw error;
  }
  const user = await userRepo.findByDiscordId(identity.id);
  if (!user || user.status !== 'ACTIVE') {
    const error = new Error('Your Discord account is not linked to an active 24th Guard Rifles member record. Contact an administrator.');
    error.statusCode = 403;
    throw error;
  }
  const tokenValue = crypto.randomBytes(32).toString('base64url');
  const identitySnapshot = {
    username: identity.username,
    globalName: identity.global_name || null,
    avatar: identity.avatar || null,
  };
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await sessionRepo.create({ token: tokenValue, discordId: identity.id, identity: identitySnapshot, expiresAt });
  res.cookie(COOKIE, tokenValue, cookieOptions(SESSION_SECONDS * 1000));
  res.clearCookie(STATE_COOKIE, { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' });
  return { user, identity, expiresAt };
}
export async function getAuthenticatedUser(req) {
  const session = await getSession(req);
  if (!session) return null;
  const user = await userRepo.findByDiscordId(session.discordId);
  if (!user || user.status !== 'ACTIVE') return null;
  const permissions = await permissionService.getEffectivePermissionsArray(user.id);
  const roles = await permissionService.getUserRolesSummary(user.id);
  return { session: { discordId: session.discordId, ...session.identity }, user, permissions, roles };
}
export function sessionDurationSeconds() { return SESSION_SECONDS; }
