const { parseHexColor } = require('../config/rebuilderConfig');

function truncateDiscordNickname(text, maxUnits = 32) {
  let out = '';
  let units = 0;
  let points = 0;
  for (const ch of String(text || '').trim()) {
    if (points + 1 > maxUnits || units + ch.length > maxUnits) break;
    out += ch;
    units += ch.length;
    points += 1;
  }
  return out;
}

function formatUnicodeDisplayName(name, fontId) {
  const applyMap = (upperStart, lowerStart, digitStart) =>
    [...String(name || '')]
      .map((ch) => {
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
        if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
        if (digitStart !== undefined && code >= 48 && code <= 57) {
          return String.fromCodePoint(digitStart + (code - 48));
        }
        return ch;
      })
      .join('');

  switch (Number(fontId)) {
    case 2: // Tempo (Bold Serif)
      return applyMap(0x1d400, 0x1d41a, 0x1d7ce);
    case 3: // Sakura (Bold Script)
      return applyMap(0x1d4d0, 0x1d4ea);
    case 4: // Jellybean (Sans-Serif Bold)
      return applyMap(0x1d5d4, 0x1d5ee, 0x1d7ec);
    case 5: // Modern (Sans Bold Italic)
      return applyMap(0x1d63c, 0x1d656, 0x1d7ec);
    case 6: // Medieval (Bold Fraktur)
      return applyMap(0x1d56c, 0x1d586);
    case 7: // 8Bit (Monospace)
      return applyMap(0x1d670, 0x1d68a, 0x1d7f6);
    case 8: // Varsity (Double-Struck)
      return applyMap(0x1d538, 0x1d552, 0x1d7d8);
    default:
      return String(name || '');
  }
}

async function applyNameStyleToGuild(guild, client, options = {}) {
  const primaryHex =
    typeof options.primaryColorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(options.primaryColorHex.trim())
      ? `#${options.primaryColorHex.trim().replace(/^#/, '').toUpperCase()}`
      : '#B51F32';
  const secondaryHex =
    typeof options.secondaryColorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(options.secondaryColorHex.trim())
      ? `#${options.secondaryColorHex.trim().replace(/^#/, '').toUpperCase()}`
      : primaryHex;
  const effectId = Number(options.effectId) || 1;
  const syncRoleColor = Boolean(options.syncRoleColor);
  const applyUnicodeFont = Boolean(options.applyUnicodeFont);
  const fontId = Number(options.fontId) || 1;
  const primaryInt = parseHexColor(primaryHex, 0xb51f32);
  const secondaryInt = parseHexColor(secondaryHex, primaryInt);
  const useGradient = effectId === 2 && primaryInt !== secondaryInt;

  const notes = [];
  const warnings = [];
  let roleUpdated = false;
  let nickUpdated = false;

  if (!guild) {
    return {
      roleUpdated,
      nickUpdated,
      note: '',
      warnings: ['Bot is not in the configured guild, so display name style could not be applied.'],
    };
  }

  const me = await guild.members.fetchMe().catch(() => null);
  if (!me) {
    return {
      roleUpdated,
      nickUpdated,
      note: '',
      warnings: ['Could not fetch the bot member profile in Discord guild.'],
    };
  }

  if (syncRoleColor) {
    try {
      const roles = await guild.roles.fetch();
      let colorRole = roles.find((r) => r.name === 'Naero Bot Color');
      let usedGradient = false;

      const patchGradient = async (role) => {
        await client.rest.patch(`/guilds/${guild.id}/roles/${role.id}`, {
          body: {
            color: primaryInt,
            colors: { primary_color: primaryInt, secondary_color: secondaryInt },
          },
        });
      };

      if (colorRole) {
        if (useGradient) {
          try {
            await patchGradient(colorRole);
            usedGradient = true;
          } catch {
            await colorRole.edit({ color: primaryInt });
          }
        } else {
          await colorRole.edit({ color: primaryInt });
        }
      } else {
        colorRole = await guild.roles.create({
          name: 'Naero Bot Color',
          color: primaryInt,
          hoist: false,
          mentionable: false,
        });
        if (useGradient) {
          try {
            await patchGradient(colorRole);
            usedGradient = true;
          } catch {
            // keep solid primary color when guild lacks enhanced role styles
          }
        }
      }

      if (colorRole && !me.roles.cache.has(colorRole.id)) {
        await me.roles.add(colorRole).catch((err) => {
          warnings.push(`Created @Naero Bot Color but could not assign it (${err.message}).`);
        });
      }

      // Position color role above other colored roles on the bot when hierarchy allows
      if (colorRole) {
        const myRoles = [...me.roles.cache.values(), colorRole];
        const highestMyPos = myRoles.reduce((max, r) => Math.max(max, r.position || 0), 0);
        const highestOtherColoredPos = myRoles
          .filter((r) => r.id !== colorRole.id && (r.color || 0) !== 0)
          .reduce((max, r) => Math.max(max, r.position || 0), 0);

        if (highestOtherColoredPos > (colorRole.position || 0)) {
          if (highestMyPos > (colorRole.position || 0) + 1) {
            const targetPos = Math.max(1, highestMyPos - 1);
            await colorRole.setPosition(targetPos).catch(() => {
              warnings.push(
                'Move the @Naero Bot Color role above the bot’s other colored roles in Server Settings → Roles so its color shows up.'
              );
            });
          } else {
            warnings.push(
              'Another colored role on the bot sits above @Naero Bot Color — drag @Naero Bot Color higher in Server Settings → Roles for the color to show.'
            );
          }
        }
      }

      roleUpdated = true;
      notes.push(
        usedGradient
          ? `Synced @Naero Bot Color gradient (${primaryHex} → ${secondaryHex}).`
          : `Synced @Naero Bot Color role to ${primaryHex}.`
      );
    } catch (err) {
      warnings.push(
        `Could not sync @Naero Bot Color role (${err.message}). Ensure the bot has Manage Roles permission.`
      );
    }
  }

  if (applyUnicodeFont) {
    const rawNick =
      typeof options.nickname === 'string' && options.nickname.trim()
        ? options.nickname.trim()
        : formatUnicodeDisplayName(client.user?.username || 'Naero', fontId);
    const safeNick = truncateDiscordNickname(rawNick, 32);
    if (rawNick.length > safeNick.length) {
      warnings.push(
        `Styled Unicode nickname exceeded Discord's 32-unit limit and was safely shortened to "${safeNick}".`
      );
    }
    if (safeNick) {
      try {
        await me.setNickname(safeNick);
        nickUpdated = true;
        notes.push(`Applied styled server nickname "${safeNick}".`);
      } catch (err) {
        warnings.push(
          `Could not set stylized nickname (${err.message}). Ensure the bot has Change Nickname permission.`
        );
      }
    }
  } else if (me.nickname && me.nickname !== client.user?.username) {
    try {
      await me.setNickname(null);
      nickUpdated = true;
      notes.push('Reset server nickname to default bot username.');
    } catch (err) {
      warnings.push(
        `Could not reset server nickname (${err.message}). Ensure the bot has Change Nickname permission.`
      );
    }
  }

  return {
    roleUpdated,
    nickUpdated,
    note: notes.join(' '),
    warnings,
  };
}

module.exports = {
  applyNameStyleToGuild,
  formatUnicodeDisplayName,
  truncateDiscordNickname,
};
