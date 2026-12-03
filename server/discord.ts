import { getRuntimeBotConfig } from './db.ts';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

function isSnowflake(val: string | undefined): val is string {
  return Boolean(val && /^\d{15,22}$/.test(val.trim()));
}

function getBotHeaders(token: string): Record<string, string> | null {
  const clean = (token || '').trim();
  if (!clean || clean === 'PASTE_BOT_TOKEN_HERE') {
    return null;
  }
  return {
    Authorization: `Bot ${clean}`,
    'Content-Type': 'application/json',
  };
}

export interface DiscordEmbed {
  title: string;
  description?: string;
  color?: number;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
}

export async function postLogEmbed(embed: DiscordEmbed): Promise<boolean> {
  const cfg = getRuntimeBotConfig();
  const headers = getBotHeaders(cfg.botToken);
  const logChannelId = cfg.logChannelId;
  if (!headers || !isSnowflake(logChannelId)) {
    return false;
  }

  try {
    const response = await fetch(`${DISCORD_API_BASE}/channels/${logChannelId}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        embeds: [
          {
            ...embed,
            footer: embed.footer || { text: cfg.shopName },
            timestamp: embed.timestamp || new Date().toISOString(),
          },
        ],
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function sendDiscordDM(
  discordUserId: string | null | undefined,
  embed: DiscordEmbed
): Promise<boolean> {
  const cfg = getRuntimeBotConfig();
  const headers = getBotHeaders(cfg.botToken);
  if (!headers || !discordUserId || !isSnowflake(discordUserId)) {
    return false;
  }

  try {
    const dmRes = await fetch(`${DISCORD_API_BASE}/users/@me/channels`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ recipient_id: discordUserId.trim() }),
    });
    if (!dmRes.ok) {
      return false;
    }
    const dmChannel = (await dmRes.json()) as { id?: string };
    if (!dmChannel.id) {
      return false;
    }

    const msgRes = await fetch(`${DISCORD_API_BASE}/channels/${dmChannel.id}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        embeds: [
          {
            ...embed,
            footer: embed.footer || { text: cfg.shopName },
            timestamp: embed.timestamp || new Date().toISOString(),
          },
        ],
      }),
    });
    return msgRes.ok;
  } catch {
    return false;
  }
}

export async function createManualTicketChannel(params: {
  orderId: number;
  customerUsername: string;
  discordUserId?: string | null;
  itemsSummary: string;
  total: number;
  notes?: string;
}): Promise<{ channelId: string | null; dispatched: boolean }> {
  const cfg = getRuntimeBotConfig();
  const headers = getBotHeaders(cfg.botToken);
  const guildId = cfg.guildId;
  const categoryId = cfg.orderCategoryId;
  const staffRoleId = cfg.staffRoleId;

  if (!headers || !isSnowflake(guildId)) {
    return { channelId: null, dispatched: false };
  }

  const overwrites: Array<{ id: string; type: number; allow?: string; deny?: string }> = [
    {
      id: guildId, // @everyone role ID equals guild ID
      type: 0,
      deny: '1024', // VIEW_CHANNEL
    },
  ];

  if (isSnowflake(staffRoleId)) {
    overwrites.push({
      id: staffRoleId,
      type: 0,
      allow: '3072', // VIEW_CHANNEL + SEND_MESSAGES
    });
  }

  if (params.discordUserId && isSnowflake(params.discordUserId)) {
    overwrites.push({
      id: params.discordUserId,
      type: 1,
      allow: '68608', // VIEW_CHANNEL + SEND_MESSAGES + READ_MESSAGE_HISTORY
    });
  }

  try {
    const channelPayload: Record<string, unknown> = {
      name: `manual-${params.orderId}`,
      type: 0,
      topic: `Manual Order #${params.orderId} | Customer: ${params.customerUsername}`,
      permission_overwrites: overwrites,
    };
    if (isSnowflake(categoryId)) {
      channelPayload.parent_id = categoryId;
    }

    const createRes = await fetch(`${DISCORD_API_BASE}/guilds/${guildId}/channels`, {
      method: 'POST',
      headers,
      body: JSON.stringify(channelPayload),
    });

    if (!createRes.ok) {
      return { channelId: null, dispatched: false };
    }

    const channelData = (await createRes.json()) as { id?: string };
    const channelId = channelData.id || null;

    if (channelId) {
      const buyerMention =
        params.discordUserId && isSnowflake(params.discordUserId)
          ? `<@${params.discordUserId}>`
          : `**${params.customerUsername}**`;

      await fetch(`${DISCORD_API_BASE}/channels/${channelId}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          embeds: [
            {
              title: `Manual Purchase Ticket #${params.orderId}`,
              description: `Created from the ${cfg.shopName} web portal. No close or delete controls are active on this ticket.`,
              color: 0x3b82f6,
              fields: [
                { name: 'Buyer', value: buyerMention, inline: true },
                {
                  name: 'Estimated Total',
                  value: `${cfg.currency}${params.total.toFixed(2)}`,
                  inline: true,
                },
                { name: 'Items Requested', value: params.itemsSummary.slice(0, 1000) },
                ...(params.notes
                  ? [{ name: 'Customer Notes', value: params.notes.slice(0, 500) }]
                  : []),
              ],
              footer: { text: `${cfg.shopName} · Persistent Audit Ticket` },
              timestamp: new Date().toISOString(),
            },
          ],
        }),
      });
    }

    await postLogEmbed({
      title: `New Manual Ticket #${params.orderId}`,
      color: 0x3b82f6,
      fields: [
        { name: 'Customer', value: params.customerUsername, inline: true },
        {
          name: 'Total',
          value: `${cfg.currency}${params.total.toFixed(2)}`,
          inline: true,
        },
        { name: 'Channel', value: channelId ? `<#${channelId}>` : 'Web Portal Only', inline: true },
      ],
    });

    return { channelId, dispatched: true };
  } catch {
    return { channelId: null, dispatched: false };
  }
}

export async function applyUnverifiedRoleLockdown(): Promise<{
  ok: boolean;
  updatedChannels: number;
  error?: string;
}> {
  const cfg = getRuntimeBotConfig();
  const headers = getBotHeaders(cfg.botToken);
  if (!headers) {
    return { ok: false, updatedChannels: 0, error: 'Discord bot token is not configured.' };
  }
  if (!isSnowflake(cfg.guildId)) {
    return { ok: false, updatedChannels: 0, error: 'Guild ID is not configured.' };
  }
  if (!isSnowflake(cfg.unverifiedRoleId)) {
    return { ok: false, updatedChannels: 0, error: 'Unverified Role ID is not configured.' };
  }

  try {
    const chRes = await fetch(`${DISCORD_API_BASE}/guilds/${cfg.guildId}/channels`, {
      headers,
    });
    if (!chRes.ok) {
      return {
        ok: false,
        updatedChannels: 0,
        error: `Discord API returned ${chRes.status} while listing guild channels.`,
      };
    }
    const channels = (await chRes.json()) as Array<{ id: string; type: number }>;
    let updatedChannels = 0;

    for (const ch of channels) {
      const isVerifyChannel = Boolean(cfg.verifyChannelId && ch.id === cfg.verifyChannelId);
      if (isVerifyChannel) {
        const res = await fetch(
          `${DISCORD_API_BASE}/channels/${ch.id}/permissions/${cfg.unverifiedRoleId}`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              type: 0,
              allow: '66560', // VIEW_CHANNEL (1024) + READ_MESSAGE_HISTORY (65536)
              deny: '2048', // SEND_MESSAGES (keep clean verify panel only)
            }),
          }
        );
        if (res.ok) updatedChannels += 1;
      } else {
        const res = await fetch(
          `${DISCORD_API_BASE}/channels/${ch.id}/permissions/${cfg.unverifiedRoleId}`,
          {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              type: 0,
              allow: '0',
              deny: '1024', // VIEW_CHANNEL denied on every non-verify channel
            }),
          }
        );
        if (res.ok) updatedChannels += 1;

        if (isSnowflake(cfg.verifiedRoleId)) {
          await fetch(
            `${DISCORD_API_BASE}/channels/${ch.id}/permissions/${cfg.verifiedRoleId}`,
            {
              method: 'PUT',
              headers,
              body: JSON.stringify({
                type: 0,
                allow: '1024', // VIEW_CHANNEL allowed for verified role
                deny: '0',
              }),
            }
          ).catch(() => {});
        }
      }
    }

    return { ok: true, updatedChannels };
  } catch (err) {
    return {
      ok: false,
      updatedChannels: 0,
      error: err instanceof Error ? err.message : 'Failed to update Discord channel permissions.',
    };
  }
}

