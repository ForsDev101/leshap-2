/**
 * ============================================================
 *  LESHAP BOT
 *  Discord.js v14 - Profesyonel Moderasyon & Topluluk Botu
 *  Tek dosyalık (index.js) yapı
 * ============================================================
 */
require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  ChannelType,
  SlashCommandBuilder,
  REST,
  Routes,
  ActivityType,
} = require('discord.js');

// ============================================================
// AYARLAR / SABİTLER
// ============================================================
const PREFIX = '-';
const BOT_NAME = 'Leshap Bot';
const MAIN_COLOR = 0xff69b4; // Ana renk: pembe
const ERROR_COLOR = 0xff4d4d;
const SUCCESS_COLOR = 0x57f287;

// Yeni katılan herkese otomatik verilecek rol
const AUTOROLE_ID = '1525953929500823682';

// /yayınhaber komutunu kullanabilecek roller
const STREAM_ANNOUNCE_ROLES = ['1525953917526216784', '1525953919648268289'];

// Log kanalı (ortam değişkeninden okunur, opsiyonel)
const LOG_CHANNEL_ID = "1525953967618654229";

// -menü sistemindeki alt buton linkleri (kendinize göre değiştirebilirsiniz)
const LINKS = {
  tiktok: 'https://www.tiktok.com/@jeays.q/live',
  discord: 'https://discord.gg/Tb7hzejdyJ',
  community: 'https://www.tiktok.com/@jeays.q',
};

// ============================================================
// CLIENT OLUŞTUR
// ============================================================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [
    Partials.Message,
    Partials.Channel,
    Partials.Reaction,
    Partials.GuildMember,
    Partials.User,
  ],
});

// Çekiliş verilerini tutan hafıza içi haritalar
const activeGiveaways = new Map(); // messageId -> { prize, channelId, guildId, hostId, timeout }
const endedGiveaways = new Map(); // messageId -> { prize, participants, channelId }

// ============================================================
// YARDIMCI FONKSİYONLAR
// ============================================================

/** Bekleme fonksiyonu (rate limit koruması için) */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Profesyonel temel embed oluşturucu - sunucu ikonunu footer'da kullanır */
function makeEmbed(guild, { title, description, color = MAIN_COLOR, fields, thumbnail, image } = {}) {
  const embed = new EmbedBuilder().setColor(color).setTimestamp();
  const footerIcon = guild?.iconURL ? guild.iconURL({ dynamic: true }) : undefined;
  embed.setFooter({ text: BOT_NAME, iconURL: footerIcon || undefined });
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (fields) embed.addFields(fields);
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);
  return embed;
}

/** Hata embedi */
function errorEmbed(guild, description) {
  return makeEmbed(guild, { title: '❌ Hata', description, color: ERROR_COLOR });
}

/** Başarı embedi */
function successEmbed(guild, description) {
  return makeEmbed(guild, { title: '✅ Başarılı', description, color: SUCCESS_COLOR });
}

/** Kanala hata embedi gönder (try/catch ile korumalı) */
async function replyError(message, text) {
  return message.channel.send({ embeds: [errorEmbed(message.guild, text)] }).catch(() => {});
}

/** "s/m/h/d" formatındaki süreyi milisaniyeye çevirir */
function parseDuration(input) {
  if (!input) return null;
  const match = /^(\d+)(s|m|h|d)$/i.exec(input.trim());
  if (!match) return null;
  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
  return value * multipliers[unit];
}

/** Milisaniyeyi okunabilir Türkçe süreye çevirir */
function formatDuration(ms) {
  if (ms <= 0) return '0 saniye';
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const parts = [];
  if (d) parts.push(`${d} gün`);
  if (h) parts.push(`${h} saat`);
  if (m) parts.push(`${m} dakika`);
  if (s) parts.push(`${s} saniye`);
  return parts.join(' ') || '0 saniye';
}

/** Mention veya ID string'inden üyeyi çözer */
async function resolveMember(guild, arg) {
  if (!arg) return null;
  const id = arg.replace(/[<@!>]/g, '');
  return guild.members.fetch(id).catch(() => null);
}

/** Mention veya ID string'inden rolü çözer */
function resolveRole(guild, arg) {
  if (!arg) return null;
  const id = arg.replace(/[<@&>]/g, '');
  return guild.roles.cache.get(id) || null;
}

/** Mention veya ID string'inden kanalı çözer */
function resolveChannel(guild, arg) {
  if (!arg) return null;
  const id = arg.replace(/[<#>]/g, '');
  return guild.channels.cache.get(id) || null;
}

/** Log kanalına embed gönderir (LOG_CHANNEL_ID ayarlıysa) */
async function sendLog(guild, { title, description, fields, color }) {
  if (!LOG_CHANNEL_ID) return;
  try {
    const channel = await guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    const embed = makeEmbed(guild, { title, description, fields, color: color ?? MAIN_COLOR });
    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('[LOG HATASI]', err);
  }
}

/** Kullanıcının belirli bir Discord iznine sahip olup olmadığını kontrol eder */
function hasPerm(member, permission) {
  return member.permissions.has(permission);
}

// ============================================================
// -menü SİSTEMİ İÇİN KATEGORİ İÇERİKLERİ
// ============================================================
const MENU_CATEGORIES = {
  moderasyon: {
    label: '🛡️ Moderasyon',
    title: '🛡️ Moderasyon Komutları',
    description:
      '`-ban` `-unban` `-kick` `-timeout` `-untimeout`\n' +
      '`-sil` `-nuke` `-kilit` `-aç` `-kilitall` `-açall`\n' +
      '`-slowmode` `-rolver` `-rolal` `-nick`',
  },
  cekilis: {
    label: '🎉 Çekiliş',
    title: '🎉 Çekiliş Komutları',
    description:
      '`-çekiliş <süre> <ödül>` - Yeni çekiliş başlatır\n' +
      '`-çekilişbitir <mesaj id>` - Çekilişi erken bitirir\n' +
      '`-çekilişyenidençek <mesaj id>` - Kazananı yeniden çeker',
  },
  kullanici: {
    label: '👤 Kullanıcı',
    title: '👤 Kullanıcı Komutları',
    description:
      '`-avatar` `-userinfo` `-serverinfo`\n' +
      '`-rolbilgi` `-kanalbilgi` `-ping` `-uptime`',
  },
  sistem: {
    label: '⚙️ Sistem',
    title: '⚙️ Sistem Komutları',
    description:
      '`-duyuru <mesaj>` - Duyuru embedi gönderir\n' +
      '`-embed <mesaj>` - Yazdığınız mesajı embed olarak gönderir\n' +
      '`-oylama <soru>` - ✅/❌ ile oylama başlatır',
  },
  yayinci: {
    label: '📢 Yayıncı',
    title: '📢 Yayıncı Komutları',
    description:
      '`/yayınhaber [not]` - Sunucudaki herkese yayın başladı bildirimi DM olarak gönderir.\n' +
      'Bu komutu sadece yetkili yayın rollerine sahip kişiler kullanabilir.',
  },
};

function buildMenuEmbed(guild, categoryKey) {
  if (!categoryKey) {
    return makeEmbed(guild, {
      title: '🌸 Leshap Community',
      description:
        'Hoş geldiniz! Aşağıdaki menüden bir kategori seçerek o kategoriye ait komutları görüntüleyebilirsiniz.\n\n' +
        '🛡️ **Moderasyon** — Sunucu yönetim komutları\n' +
        '🎉 **Çekiliş** — Çekiliş sistemi komutları\n' +
        '👤 **Kullanıcı** — Bilgi komutları\n' +
        '⚙️ **Sistem** — Duyuru, embed, oylama\n' +
        '📢 **Yayıncı** — Yayın duyuru sistemi',
      thumbnail: guild?.iconURL ? guild.iconURL({ dynamic: true }) : undefined,
    });
  }
  const category = MENU_CATEGORIES[categoryKey];
  return makeEmbed(guild, {
    title: category.title,
    description: category.description,
    thumbnail: guild?.iconURL ? guild.iconURL({ dynamic: true }) : undefined,
  });
}

function buildMenuComponents() {
  const selectRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('leshap_menu_select')
      .setPlaceholder('📂 Bir kategori seçin...')
      .addOptions(
        Object.entries(MENU_CATEGORIES).map(([value, cat]) => ({
          label: cat.label,
          value,
        }))
      )
  );

  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('TikTok').setStyle(ButtonStyle.Link).setURL(LINKS.tiktok).setEmoji('🎥'),
    new ButtonBuilder().setLabel('Discord').setStyle(ButtonStyle.Link).setURL(LINKS.discord).setEmoji('💬'),
    new ButtonBuilder().setLabel('Topluluk').setStyle(ButtonStyle.Link).setURL(LINKS.community).setEmoji('🌸')
  );

  return [selectRow, buttonRow];
}

// ============================================================
// ÇEKİLİŞ SİSTEMİ
// ============================================================
async function endGiveaway(guild, messageId) {
  const giveaway = activeGiveaways.get(messageId);
  if (!giveaway) return;
  activeGiveaways.delete(messageId);

  try {
    const channel = await guild.channels.fetch(giveaway.channelId).catch(() => null);
    if (!channel) return;
    const msg = await channel.messages.fetch(messageId).catch(() => null);
    if (!msg) return;

    const reaction = msg.reactions.cache.get('🎉');
    let participants = [];
    if (reaction) {
      const users = await reaction.users.fetch();
      participants = users.filter((u) => !u.bot).map((u) => u.id);
    }

    endedGiveaways.set(messageId, { prize: giveaway.prize, participants, channelId: giveaway.channelId });

    if (participants.length === 0) {
      const embed = makeEmbed(guild, {
        title: '🎉 Çekiliş Sona Erdi',
        description: `**Ödül:** ${giveaway.prize}\n\n😢 Kimse katılmadığı için kazanan seçilemedi.`,
      });
      await msg.edit({ embeds: [embed] }).catch(() => {});
      return;
    }

    const winnerId = participants[Math.floor(Math.random() * participants.length)];
    const embed = makeEmbed(guild, {
      title: '🎉 Çekiliş Sona Erdi',
      description: `**Ödül:** ${giveaway.prize}\n**Kazanan:** <@${winnerId}>\n**Katılımcı Sayısı:** ${participants.length}`,
    });
    await msg.edit({ embeds: [embed] }).catch(() => {});
    await channel
      .send({ content: `🎉 Tebrikler <@${winnerId}>! **${giveaway.prize}** ödülünü kazandın!` })
      .catch(() => {});
  } catch (err) {
    console.error('[ÇEKİLİŞ SONLANDIRMA HATASI]', err);
  }
}

// ============================================================
// SLASH KOMUT TANIMI: /yayınhaber
// ============================================================
const slashCommands = [
  new SlashCommandBuilder()
    .setName('yayınhaber')
    .setDescription('Sunucudaki tüm üyelere yayın başlangıç bildirimi DM olarak gönderir.')
    .addStringOption((option) =>
      option.setName('not').setDescription('Duyuruya eklenecek ekstra not (opsiyonel)').setRequired(false)
    ),
].map((cmd) => cmd.toJSON());

async function registerSlashCommands() {
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
    if (process.env.GUILD_ID) {
      // Belirli bir sunucuya anında kayıt (test için hızlıdır)
      await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.GUILD_ID), {
        body: slashCommands,
      });
      console.log(`✅ Slash komutlar "${process.env.GUILD_ID}" sunucusuna kaydedildi.`);
    } else {
      // Global kayıt (tüm sunucular, yayılması ~1 saat sürebilir)
      await rest.put(Routes.applicationCommands(client.user.id), { body: slashCommands });
      console.log('✅ Slash komutlar global olarak kaydedildi.');
    }
  } catch (err) {
    console.error('[SLASH KOMUT KAYIT HATASI]', err);
  }
}

// ============================================================
// READY EVENT
// ============================================================
client.once('ready', async () => {
  console.log(`🌸 ${client.user.tag} olarak giriş yapıldı!`);
  client.user.setPresence({
    activities: [{ name: 'Leshap Community 🌸', type: ActivityType.Watching }],
    status: 'online',
  });
  await registerSlashCommands();
});

// ============================================================
// OTOMATİK ROL SİSTEMİ
// ============================================================
client.on('guildMemberAdd', async (member) => {
  try {
    await member.roles.add(AUTOROLE_ID);
  } catch (err) {
    console.error(`[OTOROL HATASI] ${member.user?.tag ?? member.id}:`, err);
  }
});

// ============================================================
// INTERACTION HANDLER (Slash Komutlar + Select Menü)
// ============================================================
client.on('interactionCreate', async (interaction) => {
  try {
    // ---- /yayınhaber slash komutu ----
    if (interaction.isChatInputCommand() && interaction.commandName === 'yayınhaber') {
      const member = interaction.member;
      const isAuthorized = STREAM_ANNOUNCE_ROLES.some((roleId) => member.roles.cache.has(roleId));

      if (!isAuthorized) {
        return interaction.reply({
          embeds: [errorEmbed(interaction.guild, 'Bu komutu kullanmak için gerekli yetkili rolüne sahip değilsiniz.')],
          ephemeral: true,
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const note = interaction.options.getString('not');

      let description = '💖 Sensiz Bir Kişi Eksiğiz\n\n🎥 Yayına Gelmek İçin Hemen Tıkla\n[Yayına Katıl](https://www.tiktok.com/@jeays.q/live)';

      const dmEmbed = makeEmbed(interaction.guild, {
        title: '🎥 YAYIN BAŞLIYOR HEMEN YERİNİ AL!',
        description,
      });

      if (note) {
        dmEmbed.addFields({ name: '💖 Ufak Bir Not', value: note });
      }

      // Tüm üyeleri çek
      const members = await interaction.guild.members.fetch();
      let success = 0;
      let failed = 0;

      for (const [, guildMember] of members) {
        if (guildMember.user.bot) continue;
        try {
          await guildMember.send({ embeds: [dmEmbed] });
          success++;
        } catch (err) {
          // DM kapalı olabilir - hata verme, sadece say
          failed++;
        }
        // Rate limit koruması: her DM arasında kısa bir bekleme
        await sleep(350);
      }

      await interaction.editReply({
        embeds: [
          successEmbed(
            interaction.guild,
            `📨 Yayın duyurusu gönderildi!\n\n✅ Başarılı: **${success}**\n❌ Gönderilemeyen (DM kapalı vb.): **${failed}**`
          ),
        ],
      });

      return sendLog(interaction.guild, {
        title: '📢 Yayın Duyurusu Gönderildi',
        description: `**Gönderen:** ${interaction.user.tag}\n**Başarılı:** ${success}\n**Başarısız:** ${failed}${
          note ? `\n**Not:** ${note}` : ''
        }`,
      });
    }

    // ---- -menü select menü etkileşimi ----
    if (interaction.isStringSelectMenu() && interaction.customId === 'leshap_menu_select') {
      const categoryKey = interaction.values[0];
      const embed = buildMenuEmbed(interaction.guild, categoryKey);
      return interaction.update({ embeds: [embed] });
    }
  } catch (err) {
    console.error('[INTERACTION HATASI]', err);
    if (interaction.deferred || interaction.replied) {
      interaction.editReply({ embeds: [errorEmbed(interaction.guild, 'Bir hata oluştu.')] }).catch(() => {});
    } else {
      interaction.reply({ embeds: [errorEmbed(interaction.guild, 'Bir hata oluştu.')], ephemeral: true }).catch(() => {});
    }
  }
});

// ============================================================
// MESAJ (PREFIX) KOMUT HANDLER
// ============================================================
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const commandName = args.shift().toLowerCase();
  const { guild, member, channel } = message;

  try {
    switch (commandName) {
      // ======================================================
      // MENÜ SİSTEMİ
      // ======================================================
      case 'menü':
      case 'menu': {
        const embed = buildMenuEmbed(guild, null);
        const components = buildMenuComponents();
        await channel.send({ embeds: [embed], components });
        break;
      }

      // ======================================================
      // MODERASYON KOMUTLARI
      // ======================================================
      case 'ban': {
        if (!hasPerm(member, PermissionFlagsBits.BanMembers))
          return replyError(message, 'Bu komutu kullanmak için **Üyeleri Yasakla** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        if (!target) return replyError(message, 'Geçerli bir kullanıcı belirtmelisiniz.');
        if (!target.bannable) return replyError(message, 'Bu kullanıcıyı yasaklama yetkim yok (rol sırası/izin).');
        const reason = args.slice(1).join(' ') || 'Sebep belirtilmedi';
        await target.ban({ reason });
        await channel.send({
          embeds: [
            successEmbed(guild, `**${target.user.tag}** sunucudan yasaklandı.`).addFields(
              { name: 'Yetkili', value: `${message.author.tag}`, inline: true },
              { name: 'Sebep', value: reason, inline: true }
            ),
          ],
        });
        sendLog(guild, {
          title: '🔨 Üye Yasaklandı',
          description: `**Kullanıcı:** ${target.user.tag} (${target.id})\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${reason}`,
        });
        break;
      }

      case 'unban': {
        if (!hasPerm(member, PermissionFlagsBits.BanMembers))
          return replyError(message, 'Bu komutu kullanmak için **Üyeleri Yasakla** iznine sahip olmalısınız.');
        const userId = args[0];
        if (!userId) return replyError(message, 'Yasağı kaldırılacak kullanıcının ID’sini belirtmelisiniz.');
        const reason = args.slice(1).join(' ') || 'Sebep belirtilmedi';
        await guild.members.unban(userId, reason).catch(() => {
          throw new Error('Bu ID ile yasaklı bir kullanıcı bulunamadı.');
        });
        await channel.send({
          embeds: [successEmbed(guild, `**${userId}** ID'li kullanıcının yasağı kaldırıldı.`)],
        });
        sendLog(guild, {
          title: '✅ Yasak Kaldırıldı',
          description: `**Kullanıcı ID:** ${userId}\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${reason}`,
        });
        break;
      }

      case 'kick': {
        if (!hasPerm(member, PermissionFlagsBits.KickMembers))
          return replyError(message, 'Bu komutu kullanmak için **Üyeleri At** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        if (!target) return replyError(message, 'Geçerli bir kullanıcı belirtmelisiniz.');
        if (!target.kickable) return replyError(message, 'Bu kullanıcıyı atma yetkim yok (rol sırası/izin).');
        const reason = args.slice(1).join(' ') || 'Sebep belirtilmedi';
        await target.kick(reason);
        await channel.send({
          embeds: [
            successEmbed(guild, `**${target.user.tag}** sunucudan atıldı.`).addFields(
              { name: 'Yetkili', value: message.author.tag, inline: true },
              { name: 'Sebep', value: reason, inline: true }
            ),
          ],
        });
        sendLog(guild, {
          title: '👢 Üye Atıldı',
          description: `**Kullanıcı:** ${target.user.tag} (${target.id})\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${reason}`,
        });
        break;
      }

      case 'timeout': {
        if (!hasPerm(member, PermissionFlagsBits.ModerateMembers))
          return replyError(message, 'Bu komutu kullanmak için **Üyeleri Zaman Aşımına Uğrat** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        if (!target) return replyError(message, 'Geçerli bir kullanıcı belirtmelisiniz.');
        const duration = parseDuration(args[1]);
        if (!duration) return replyError(message, 'Geçerli bir süre belirtmelisiniz. Örnek: `10m`, `1h`, `30s`, `1d`');
        if (duration > 28 * 24 * 60 * 60 * 1000)
          return replyError(message, 'Zaman aşımı süresi en fazla 28 gün olabilir.');
        const reason = args.slice(2).join(' ') || 'Sebep belirtilmedi';
        await target.timeout(duration, reason);
        await channel.send({
          embeds: [
            successEmbed(
              guild,
              `**${target.user.tag}** kullanıcısına **${formatDuration(duration)}** süreyle zaman aşımı uygulandı.`
            ).addFields({ name: 'Sebep', value: reason }),
          ],
        });
        sendLog(guild, {
          title: '⏱️ Zaman Aşımı Uygulandı',
          description: `**Kullanıcı:** ${target.user.tag}\n**Süre:** ${formatDuration(duration)}\n**Yetkili:** ${message.author.tag}\n**Sebep:** ${reason}`,
        });
        break;
      }

      case 'untimeout': {
        if (!hasPerm(member, PermissionFlagsBits.ModerateMembers))
          return replyError(message, 'Bu komutu kullanmak için **Üyeleri Zaman Aşımına Uğrat** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        if (!target) return replyError(message, 'Geçerli bir kullanıcı belirtmelisiniz.');
        const reason = args.slice(1).join(' ') || 'Sebep belirtilmedi';
        await target.timeout(null, reason);
        await channel.send({
          embeds: [successEmbed(guild, `**${target.user.tag}** kullanıcısının zaman aşımı kaldırıldı.`)],
        });
        sendLog(guild, {
          title: '✅ Zaman Aşımı Kaldırıldı',
          description: `**Kullanıcı:** ${target.user.tag}\n**Yetkili:** ${message.author.tag}`,
        });
        break;
      }

      case 'sil': {
        if (!hasPerm(member, PermissionFlagsBits.ManageMessages))
          return replyError(message, 'Bu komutu kullanmak için **Mesajları Yönet** iznine sahip olmalısınız.');
        const amount = parseInt(args[0], 10);
        if (!amount || amount < 1 || amount > 100)
          return replyError(message, 'Silinecek mesaj sayısı 1 ile 100 arasında olmalıdır.');
        const deleted = await channel.bulkDelete(amount + 1, true).catch(() => null);
        if (!deleted) return replyError(message, 'Mesajlar silinemedi (14 günden eski mesajlar silinemez).');
        const info = await channel.send({
          embeds: [successEmbed(guild, `**${deleted.size - 1}** mesaj silindi.`)],
        });
        setTimeout(() => info.delete().catch(() => {}), 4000);
        sendLog(guild, {
          title: '🧹 Mesajlar Silindi',
          description: `**Kanal:** ${channel}\n**Adet:** ${deleted.size - 1}\n**Yetkili:** ${message.author.tag}`,
        });
        break;
      }

      case 'nuke': {
        if (!hasPerm(member, PermissionFlagsBits.ManageChannels))
          return replyError(message, 'Bu komutu kullanmak için **Kanalları Yönet** iznine sahip olmalısınız.');
        const oldPosition = channel.position;
        const cloned = await channel.clone();
        await cloned.setPosition(oldPosition);
        await channel.delete();
        await cloned.send({
          embeds: [
            makeEmbed(guild, {
              title: '💣 Kanal Nuke Edildi',
              description: `Bu kanal **${message.author.tag}** tarafından sıfırlandı.`,
            }),
          ],
        });
        sendLog(guild, {
          title: '💣 Kanal Nuke Edildi',
          description: `**Kanal:** #${cloned.name}\n**Yetkili:** ${message.author.tag}`,
        });
        break;
      }

      case 'kilit': {
        if (!hasPerm(member, PermissionFlagsBits.ManageChannels))
          return replyError(message, 'Bu komutu kullanmak için **Kanalları Yönet** iznine sahip olmalısınız.');
        await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false });
        await channel.send({ embeds: [successEmbed(guild, '🔒 Bu kanal kilitlendi.')] });
        sendLog(guild, { title: '🔒 Kanal Kilitlendi', description: `**Kanal:** ${channel}\n**Yetkili:** ${message.author.tag}` });
        break;
      }

      case 'aç': {
        if (!hasPerm(member, PermissionFlagsBits.ManageChannels))
          return replyError(message, 'Bu komutu kullanmak için **Kanalları Yönet** iznine sahip olmalısınız.');
        await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null });
        await channel.send({ embeds: [successEmbed(guild, '🔓 Bu kanalın kilidi açıldı.')] });
        sendLog(guild, { title: '🔓 Kanal Açıldı', description: `**Kanal:** ${channel}\n**Yetkili:** ${message.author.tag}` });
        break;
      }

      case 'kilitall': {
        if (!hasPerm(member, PermissionFlagsBits.Administrator))
          return replyError(message, 'Bu komutu kullanmak için **Yönetici** iznine sahip olmalısınız.');
        const textChannels = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText);
        for (const [, c] of textChannels) {
          await c.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false }).catch(() => {});
        }
        await channel.send({ embeds: [successEmbed(guild, `🔒 **${textChannels.size}** kanal kilitlendi.`)] });
        sendLog(guild, { title: '🔒 Tüm Kanallar Kilitlendi', description: `**Yetkili:** ${message.author.tag}` });
        break;
      }

      case 'açall': {
        if (!hasPerm(member, PermissionFlagsBits.Administrator))
          return replyError(message, 'Bu komutu kullanmak için **Yönetici** iznine sahip olmalısınız.');
        const textChannels = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText);
        for (const [, c] of textChannels) {
          await c.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null }).catch(() => {});
        }
        await channel.send({ embeds: [successEmbed(guild, `🔓 **${textChannels.size}** kanalın kilidi açıldı.`)] });
        sendLog(guild, { title: '🔓 Tüm Kanallar Açıldı', description: `**Yetkili:** ${message.author.tag}` });
        break;
      }

      case 'slowmode': {
        if (!hasPerm(member, PermissionFlagsBits.ManageChannels))
          return replyError(message, 'Bu komutu kullanmak için **Kanalları Yönet** iznine sahip olmalısınız.');
        const seconds = parseInt(args[0], 10);
        if (isNaN(seconds) || seconds < 0 || seconds > 21600)
          return replyError(message, 'Slowmode değeri 0 ile 21600 saniye arasında olmalıdır.');
        await channel.setRateLimitPerUser(seconds);
        await channel.send({
          embeds: [successEmbed(guild, seconds === 0 ? '⏱️ Slowmode kapatıldı.' : `⏱️ Slowmode **${seconds} saniye** olarak ayarlandı.`)],
        });
        break;
      }

      case 'rolver': {
        if (!hasPerm(member, PermissionFlagsBits.ManageRoles))
          return replyError(message, 'Bu komutu kullanmak için **Rolleri Yönet** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        const role = resolveRole(guild, args[1]);
        if (!target || !role) return replyError(message, 'Kullanım: `-rolver @kullanıcı @rol`');
        await target.roles.add(role);
        await channel.send({ embeds: [successEmbed(guild, `**${role.name}** rolü **${target.user.tag}** kullanıcısına verildi.`)] });
        sendLog(guild, {
          title: '➕ Rol Verildi',
          description: `**Kullanıcı:** ${target.user.tag}\n**Rol:** ${role.name}\n**Yetkili:** ${message.author.tag}`,
        });
        break;
      }

      case 'rolal': {
        if (!hasPerm(member, PermissionFlagsBits.ManageRoles))
          return replyError(message, 'Bu komutu kullanmak için **Rolleri Yönet** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        const role = resolveRole(guild, args[1]);
        if (!target || !role) return replyError(message, 'Kullanım: `-rolal @kullanıcı @rol`');
        await target.roles.remove(role);
        await channel.send({ embeds: [successEmbed(guild, `**${role.name}** rolü **${target.user.tag}** kullanıcısından alındı.`)] });
        sendLog(guild, {
          title: '➖ Rol Alındı',
          description: `**Kullanıcı:** ${target.user.tag}\n**Rol:** ${role.name}\n**Yetkili:** ${message.author.tag}`,
        });
        break;
      }

      case 'nick': {
        if (!hasPerm(member, PermissionFlagsBits.ManageNicknames))
          return replyError(message, 'Bu komutu kullanmak için **Takma İsimleri Yönet** iznine sahip olmalısınız.');
        const target = await resolveMember(guild, args[0]);
        if (!target) return replyError(message, 'Geçerli bir kullanıcı belirtmelisiniz.');
        const newNick = args.slice(1).join(' ');
        if (!newNick) return replyError(message, 'Yeni bir takma isim belirtmelisiniz.');
        await target.setNickname(newNick);
        await channel.send({ embeds: [successEmbed(guild, `**${target.user.tag}** kullanıcısının takma ismi **${newNick}** olarak değiştirildi.`)] });
        break;
      }

      // ======================================================
      // KULLANICI KOMUTLARI
      // ======================================================
      case 'avatar': {
        const target = message.mentions.users.first() || message.author;
        const embed = makeEmbed(guild, {
          title: `🖼️ ${target.tag} - Avatar`,
          image: target.displayAvatarURL({ dynamic: true, size: 1024 }),
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      case 'userinfo': {
        const target = message.mentions.members.first() || member;
        const embed = makeEmbed(guild, {
          title: `👤 ${target.user.tag}`,
          thumbnail: target.user.displayAvatarURL({ dynamic: true }),
          fields: [
            { name: 'ID', value: target.id, inline: true },
            { name: 'Takma İsim', value: target.nickname || 'Yok', inline: true },
            { name: 'Bot mu?', value: target.user.bot ? 'Evet' : 'Hayır', inline: true },
            { name: 'Hesap Oluşturulma', value: `<t:${Math.floor(target.user.createdTimestamp / 1000)}:F>`, inline: false },
            { name: 'Sunucuya Katılma', value: `<t:${Math.floor(target.joinedTimestamp / 1000)}:F>`, inline: false },
            { name: `Roller (${target.roles.cache.size - 1})`, value: target.roles.cache.filter(r => r.id !== guild.id).map((r) => r).join(' ') || 'Yok' },
          ],
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      case 'serverinfo': {
        const embed = makeEmbed(guild, {
          title: `🏰 ${guild.name}`,
          thumbnail: guild.iconURL({ dynamic: true }),
          fields: [
            { name: 'Sunucu ID', value: guild.id, inline: true },
            { name: 'Sahip', value: `<@${guild.ownerId}>`, inline: true },
            { name: 'Üye Sayısı', value: `${guild.memberCount}`, inline: true },
            { name: 'Kanal Sayısı', value: `${guild.channels.cache.size}`, inline: true },
            { name: 'Rol Sayısı', value: `${guild.roles.cache.size}`, inline: true },
            { name: 'Boost Seviyesi', value: `${guild.premiumTier}`, inline: true },
            { name: 'Oluşturulma Tarihi', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:F>` },
          ],
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      case 'rolbilgi': {
        const role = message.mentions.roles.first() || resolveRole(guild, args[0]);
        if (!role) return replyError(message, 'Geçerli bir rol belirtmelisiniz.');
        const embed = makeEmbed(guild, {
          title: `🎭 ${role.name}`,
          fields: [
            { name: 'ID', value: role.id, inline: true },
            { name: 'Renk', value: role.hexColor, inline: true },
            { name: 'Üye Sayısı', value: `${role.members.size}`, inline: true },
            { name: 'Konum', value: `${role.position}`, inline: true },
            { name: 'Bahsedilebilir mi?', value: role.mentionable ? 'Evet' : 'Hayır', inline: true },
            { name: 'Oluşturulma Tarihi', value: `<t:${Math.floor(role.createdTimestamp / 1000)}:F>` },
          ],
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      case 'kanalbilgi': {
        const target = message.mentions.channels.first() || resolveChannel(guild, args[0]) || channel;
        const embed = makeEmbed(guild, {
          title: `📄 #${target.name}`,
          fields: [
            { name: 'ID', value: target.id, inline: true },
            { name: 'Tip', value: `${target.type}`, inline: true },
            { name: 'Kategori', value: target.parent ? target.parent.name : 'Yok', inline: true },
            { name: 'Oluşturulma Tarihi', value: `<t:${Math.floor(target.createdTimestamp / 1000)}:F>` },
          ],
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      case 'ping': {
        const sent = await channel.send('🏓 Ping ölçülüyor...');
        const latency = sent.createdTimestamp - message.createdTimestamp;
        const embed = makeEmbed(guild, {
          title: '🏓 Pong!',
          fields: [
            { name: 'Mesaj Gecikmesi', value: `${latency}ms`, inline: true },
            { name: 'API Gecikmesi', value: `${Math.round(client.ws.ping)}ms`, inline: true },
          ],
        });
        await sent.edit({ content: null, embeds: [embed] });
        break;
      }

      case 'uptime': {
        const embed = makeEmbed(guild, {
          title: '⏳ Bot Çalışma Süresi',
          description: formatDuration(client.uptime),
        });
        await channel.send({ embeds: [embed] });
        break;
      }

      // ======================================================
      // ÇEKİLİŞ SİSTEMİ
      // ======================================================
      case 'çekiliş': {
        if (!hasPerm(member, PermissionFlagsBits.ManageGuild))
          return replyError(message, 'Bu komutu kullanmak için **Sunucuyu Yönet** iznine sahip olmalısınız.');
        const duration = parseDuration(args[0]);
        if (!duration) return replyError(message, 'Geçerli bir süre belirtmelisiniz. Örnek: `-çekiliş 30m Nitro`');
        const prize = args.slice(1).join(' ');
        if (!prize) return replyError(message, 'Bir ödül belirtmelisiniz. Örnek: `-çekiliş 30m Nitro`');

        const endTimestamp = Math.floor((Date.now() + duration) / 1000);
        const embed = makeEmbed(guild, {
          title: '🎉 ÇEKİLİŞ BAŞLADI!',
          description: `**Ödül:** ${prize}\n**Bitiş:** <t:${endTimestamp}:R>\n**Düzenleyen:** ${message.author}\n\nKatılmak için 🎉 emojisiyle tepki verin!`,
        });

        const giveawayMsg = await channel.send({ embeds: [embed] });
        await giveawayMsg.react('🎉');

        const timeout = setTimeout(() => endGiveaway(guild, giveawayMsg.id), duration);
        activeGiveaways.set(giveawayMsg.id, {
          prize,
          channelId: channel.id,
          guildId: guild.id,
          hostId: message.author.id,
          timeout,
        });
        break;
      }

      case 'çekilişbitir': {
        if (!hasPerm(member, PermissionFlagsBits.ManageGuild))
          return replyError(message, 'Bu komutu kullanmak için **Sunucuyu Yönet** iznine sahip olmalısınız.');
        const messageId = args[0];
        const giveaway = activeGiveaways.get(messageId);
        if (!giveaway) return replyError(message, 'Aktif bir çekiliş bulunamadı. Mesaj ID’sini kontrol edin.');
        clearTimeout(giveaway.timeout);
        await endGiveaway(guild, messageId);
        await channel.send({ embeds: [successEmbed(guild, 'Çekiliş erken sonlandırıldı.')] });
        break;
      }

      case 'çekilişyenidençek': {
        if (!hasPerm(member, PermissionFlagsBits.ManageGuild))
          return replyError(message, 'Bu komutu kullanmak için **Sunucuyu Yönet** iznine sahip olmalısınız.');
        const messageId = args[0];
        const data = endedGiveaways.get(messageId);
        if (!data) return replyError(message, 'Bu ID ile sonlanmış bir çekiliş bulunamadı.');
        if (data.participants.length === 0) return replyError(message, 'Katılımcı olmadığı için yeniden çekiliş yapılamıyor.');
        const winnerId = data.participants[Math.floor(Math.random() * data.participants.length)];
        await channel.send({
          embeds: [makeEmbed(guild, { title: '🎉 Yeni Kazanan Belirlendi!', description: `**Ödül:** ${data.prize}\n**Yeni Kazanan:** <@${winnerId}>` })],
        });
        break;
      }

      // ======================================================
      // DUYURU / EMBED / OYLAMA
      // ======================================================
      case 'duyuru': {
        if (!hasPerm(member, PermissionFlagsBits.ManageGuild))
          return replyError(message, 'Bu komutu kullanmak için **Sunucuyu Yönet** iznine sahip olmalısınız.');
        const content = args.join(' ');
        if (!content) return replyError(message, 'Bir duyuru mesajı yazmalısınız.');
        const embed = makeEmbed(guild, {
          title: '📢 Duyuru',
          description: content,
          fields: [{ name: 'Yetkili', value: message.author.tag }],
        });
        await channel.send({ embeds: [embed] });
        message.delete().catch(() => {});
        break;
      }

      case 'embed': {
        if (!hasPerm(member, PermissionFlagsBits.ManageMessages))
          return replyError(message, 'Bu komutu kullanmak için **Mesajları Yönet** iznine sahip olmalısınız.');
        const content = args.join(' ');
        if (!content) return replyError(message, 'Embed olarak gönderilecek bir mesaj yazmalısınız.');
        const embed = makeEmbed(guild, { description: content });
        await channel.send({ embeds: [embed] });
        message.delete().catch(() => {});
        break;
      }

      case 'oylama': {
        const question = args.join(' ');
        if (!question) return replyError(message, 'Bir oylama sorusu belirtmelisiniz.');
        const embed = makeEmbed(guild, {
          title: '📊 Oylama',
          description: question,
          fields: [{ name: 'Başlatan', value: message.author.tag }],
        });
        const pollMsg = await channel.send({ embeds: [embed] });
        await pollMsg.react('✅');
        await pollMsg.react('❌');
        break;
      }

      default:
        // Bilinmeyen komut - sessizce yoksay
        break;
    }
  } catch (err) {
    console.error(`[KOMUT HATASI: ${commandName}]`, err);
    await replyError(message, `Komut çalıştırılırken bir hata oluştu: \`${err.message}\``);
  }
});

// ============================================================
// GENEL HATA YÖNETİMİ
// ============================================================
process.on('unhandledRejection', (err) => console.error('[UNHANDLED REJECTION]', err));
process.on('uncaughtException', (err) => console.error('[UNCAUGHT EXCEPTION]', err));

// ============================================================
// GİRİŞ
// ============================================================

// ============================================================
// BOTU BAŞLAT
// ============================================================

if (!process.env.TOKEN) {
    console.error("❌ .env dosyasında TOKEN bulunamadı!");
    process.exit(1);
}

client.login(process.env.TOKEN);