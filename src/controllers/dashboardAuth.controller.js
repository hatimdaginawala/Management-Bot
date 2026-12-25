import * as authService from '../services/dashboardAuth.service.js';
export function login(_req, res) {
  try { return res.redirect(authService.beginDiscordLogin(res)); }
  catch (error) { return res.status(error.statusCode || 500).send(error.message); }
}
export async function callback(req, res) {
  try {
    await authService.completeDiscordLogin(req, res);
    return res.redirect('/dashboard/');
  } catch (error) {
    return res.redirect('/dashboard/?authError=' + encodeURIComponent(error.message || 'Discord login failed.'));
  }
}
export async function logout(req, res) {
  await authService.clearSession(req, res);
  return res.status(200).json({ success: true });
}
export async function status(req, res) {
  const user = await authService.getAuthenticatedUser(req);
  if (!user) return res.status(401).json({ success: false, authenticated: false });
  const { session, user: record, permissions, roles } = user;
  return res.json({ success: true, authenticated: true, data: {
    discord: { id: session.discordId, username: session.username, globalName: session.globalName, avatar: session.avatar },
    member: { id: record.id, status: record.status, robloxUsername: record.roblox_username, robloxRankName: record.roblox_rank_name, quotaCategory: record.quota_category },
    permissions, roles,
  }});
}
