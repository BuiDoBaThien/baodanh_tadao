// Đăng nhập bằng tài khoản Discord (OAuth2, quyền identify + guilds). Không lưu token của người dùng:
// chỉ lấy tên và danh sách server một lần rồi thu hồi ngay.
import { PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';

const API = 'https://discord.com/api/v10';
export const SCOPES = 'identify guilds';

export function authorizeUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES, state, prompt: 'none' });
  return `https://discord.com/oauth2/authorize?${q}`;
}

/** Link thêm bot vào một server cụ thể. */
export function inviteUrl(clientId, guildId) {
  const permissions = PermissionsBitField.resolve([
    P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.CreatePublicThreads, P.SendMessagesInThreads, P.MentionEveryone,
    P.AttachFiles, P.CreateEvents, P.ManageEvents, P.Connect, P.ChangeNickname, P.CreateGuildExpressions,
  ]);
  const q = new URLSearchParams({ client_id: clientId, scope: 'bot applications.commands', permissions: String(permissions), ...(guildId ? { guild_id: guildId, disable_guild_select: 'true' } : {}) });
  return `https://discord.com/oauth2/authorize?${q}`;
}

export async function fetchProfile({ clientId, clientSecret, redirectUri, code, fetchFn = fetch }) {
  const call = async (path, opts = {}) => {
    const r = await fetchFn(API + path, { ...opts, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`Discord trả về ${r.status} ở ${path}`);
    return r.json();
  };
  const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...o }).toString() });
  const token = await call('/oauth2/token', form({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }));
  try {
    const auth = { headers: { Authorization: `Bearer ${token.access_token}` } };
    const [user, guilds] = await Promise.all([call('/users/@me', auth), call('/users/@me/guilds', auth)]);
    const cdn = (kind, id, hash) => (hash ? `https://cdn.discordapp.com/${kind}/${id}/${hash}.webp?size=64` : null);
    return {
      userId: user.id, name: user.global_name ?? user.username, avatar: cdn('avatars', user.id, user.avatar),
      guilds: guilds.map((g) => ({
        id: g.id, name: g.name, icon: cdn('icons', g.id, g.icon),
        canInvite: Boolean(g.owner) || new PermissionsBitField(BigInt(g.permissions ?? 0)).any([P.Administrator, P.ManageGuild]),
      })),
    };
  } finally {
    call('/oauth2/token/revoke', form({ token: token.access_token })).catch(() => {});
  }
}
