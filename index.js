const http = require("http");
const port = process.env.PORT || 3000;

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("1");
}).listen(port, () => {
  console.log(`HTTP sunucusu ${port} portunda dinleniyor`);
});


require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, PermissionFlagsBits: P, ChannelType, SlashCommandBuilder,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Events, MessageFlags,
  AttachmentBuilder, ActivityType, AutoModerationRuleEventType, AutoModerationRuleTriggerType, AutoModerationActionType,
} = require('discord.js');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates],
});

/* ───────────────────────── Veri (data.json) ───────────────────────── */
const DB_FILE = path.join(__dirname, 'data.json');
let db = {};
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* ilk çalıştırma */ }
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
const cfgOf = (id) => {
  db[id] ??= {};
  for (const k of ['roles', 'channels', 'warns', 'rooms', 'stats', 'giveaways']) db[id][k] ??= {};
  return db[id];
};

/* ───────────────────────── Yardımcılar ───────────────────────── */
const C = { ok: 0x2ecc71, err: 0xe74c3c, info: 0x3498db, warn: 0xf1c40f };
const E = MessageFlags.Ephemeral;
const emb = (title, desc, color = C.info) =>
  new EmbedBuilder().setTitle(title).setDescription(desc).setColor(color).setTimestamp().setFooter({ text: 'Rob Run' });
const fail = (i, msg) =>
  (i.deferred || i.replied) ? i.editReply({ content: `❌ ${msg}` }) : i.reply({ content: `❌ ${msg}`, flags: E });

async function log(guild, key, embed) {
  const id = cfgOf(guild.id).channels[key];
  const ch = id && guild.channels.cache.get(id);
  if (ch) await ch.send({ embeds: [embed] }).catch(() => {});
}
async function done(i, { title, desc, color = C.ok, logKey = 'modLog' }) {
  const e = emb(title, desc, color);
  await i.reply({ embeds: [e] });
  await log(i.guild, logKey, e);
}

const hasRole = (m, keys) => keys.some((k) => { const id = cfgOf(m.guild.id).roles[k]; return id && m.roles.cache.has(id); });
const isStaff = (m) => m.permissions.has(P.Administrator) || hasRole(m, ['lider', 'yetkili']);

function hierarchyError(i, target) {
  if (target.id === i.user.id) return 'Kendi üzerinde işlem yapamazsın.';
  if (target.id === i.guild.ownerId) return 'Sunucu sahibi üzerinde işlem yapılamaz.';
  if (i.user.id !== i.guild.ownerId && i.member.roles.highest.position <= target.roles.highest.position)
    return 'Bu kişinin rolü seninkine eşit veya daha yüksek.';
  return null;
}

async function setLock(guild, ch, lock) {
  const cfg = cfgOf(guild.id);
  const ids = [guild.roles.everyone.id, cfg.roles.ekip].filter(Boolean);
  for (const id of ids) await ch.permissionOverwrites.edit(id, { SendMessages: lock ? false : null });
}

/* ───────────────────────── Otomatik Kurulum ───────────────────────── */
const ROLES = [
  { key: 'lider', name: '👑 Lider', color: 0xe74c3c, hoist: true, perms: [P.Administrator] },
  { key: 'yetkili', name: '🛡️ Yetkili', color: 0xe67e22, hoist: true,
    perms: [P.ViewAuditLog, P.KickMembers, P.BanMembers, P.ManageMessages, P.ManageChannels, P.ManageNicknames, P.ModerateMembers, P.MoveMembers, P.MuteMembers] },
  { key: 'ekip', name: '🔥 Ekip', color: 0x9b59b6, hoist: true, perms: [] },
  { key: 'kayitsiz', name: '❔ Kayıtsız', color: 0x95a5a6, hoist: false, perms: [] },
];

async function setupRoles(guild) {
  await guild.roles.fetch();
  const cfg = cfgOf(guild.id);
  for (const r of ROLES) {
    let role = guild.roles.cache.get(cfg.roles[r.key]) || guild.roles.cache.find((x) => x.name === r.name);
    if (!role) {
      role = await guild.roles.create({
        name: r.name, color: r.color, hoist: r.hoist, permissions: r.perms, reason: 'Rob Run kurulum',
      });
    }
    cfg.roles[r.key] = role.id;
  }
  save();
}

const RULES = {
  kayit: () => emb('📜 Kayıt Kuralları', [
    '**Hoş geldin!** Sunucuya yeni katıldığın için şu an **Kayıtsız** rolündesin ve sadece bu bölümü görebiliyorsun.',
    '',
    '**1️⃣ Nasıl kayıt olurum?**',
    '🔊 **Kayıt Bekleme** ses kanalına gir veya buradan bir yetkiliyi bekle. Yetkili seni kayıt edince **Ekip** rolünü alırsın.',
    '',
    '**2️⃣ Doğru bilgi ver.**',
    'Yetkili senden oyun içi isim gibi bilgiler isteyebilir. Yanlış veya sahte bilgi verenler kayıt edilmez.',
    '',
    '**3️⃣ Sabırlı ol.**',
    'Yetkilileri sürekli etiketleme veya özelden rahatsız etme. Sıran gelince kaydın yapılacak.',
    '',
    '**4️⃣ Kayıt sonrası.**',
    'Kayıt olduğunda 📜・kurallar kanalındaki tüm kuralları okuyup kabul etmiş sayılırsın.',
    '',
    '**5️⃣ Sorun mu var?**',
    'Kayıt konusunda sorun yaşarsan bir yetkiliye ulaş.',
  ].join('\n'), C.info),

  kurallar: () => emb('📜 Sunucu Kuralları', [
    '**1️⃣ Saygı çerçevesinde davran.** Küfür, hakaret, aşağılama ve tehdit kesinlikle yasaktır.',
    '',
    '**2️⃣ Irkçılık ve ayrımcılık yasaktır.** Irk, din, mezhep veya milliyet üzerinden hakaret ve tartışma açılamaz.',
    '',
    '**3️⃣ Siyaset ve din tartışması yapma.** Klan içinde huzuru bozacak konular açılmaz.',
    '',
    '**4️⃣ Spam ve flood yasaktır.** Aynı mesajı tekrar tekrar atmak, gereksiz etiket ve CAPS kullanımı yasaktır.',
    '',
    '**5️⃣ Reklam yasaktır.** Yetkili izni olmadan sunucu daveti, link, kanal veya sosyal medya reklamı yapılamaz.',
    '',
    '**6️⃣ Uygunsuz içerik paylaşma.** +18, şiddet içeren veya rahatsız edici görsel ve paylaşımlar yasaktır.',
    '',
    '**7️⃣ Kişisel bilgi paylaşma.** Başkasının özel bilgilerini izinsiz paylaşmak yasaktır.',
    '',
    '**8️⃣ Ses kanallarında düzeni bozma.** Bağırmak, ses bozucu program kullanmak ve trollemek yasaktır.',
    '',
    '**9️⃣ Klan içi sorunlar herkesin içinde tartışılmaz.** Sorun yaşarsan 🎫 **Klan Destek** üzerinden ticket aç.',
    '',
    '**🔟 Yetkililerin kararlarına saygı göster.** İtirazın varsa ticket açarak ilet.',
    '',
    '⚠️ Kurallara uymayanlara **uyarı, susturma, atma veya ban** uygulanır.',
  ].join('\n'), C.warn),
};

async function setupChannels(guild) {
  const cfg = cfgOf(guild.id);
  const R = cfg.roles;
  await guild.channels.fetch();
  const staff = ['lider', 'yetkili'];
  const members = ['ekip', ...staff];
  const ALLOW = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.Connect, P.Speak, P.AttachFiles, P.EmbedLinks];
  const ow = (allow, deny = []) => [
    { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
    ...allow.map((k) => ({ id: R[k], allow: ALLOW })),
    ...deny.map((k) => ({ id: R[k], deny: [P.ViewChannel] })),
  ];

  const layout = [
    { name: '📝 ━ KAYIT', allow: ['kayitsiz', ...staff], deny: ['ekip'], channels: [
      { type: 'text', name: '📜・kayıt-kuralları', lock: ['kayitsiz'], post: 'kayit' },
      { type: 'text', name: '👋・kayıt-sohbet', key: 'kayitSohbet' },
      { type: 'voice', name: '🔊 Kayıt Bekleme' },
    ] },
    { name: '📢 ━ BİLGİ', allow: members, channels: [
      { type: 'text', name: '📜・kurallar', lock: ['ekip'], post: 'kurallar' },
      { type: 'text', name: '📢・duyurular', lock: ['ekip'] },
      { type: 'text', name: '🏆・rob-run-klan', lock: ['ekip'] },
    ] },
    { name: '💬 ━ SOHBET', allow: members, channels: [
      { type: 'text', name: '💬・genel-sohbet' },
      { type: 'text', name: '🎮・oyun-sohbet' },
      { type: 'text', name: '📸・medya' },
      { type: 'text', name: '🤖・komut-kullan' },
    ] },
    { name: '🔊 ━ SES KANALLARI', allow: members, channels: [
      { type: 'voice', name: '➕ Oda Oluştur', key: 'createVoice' },
      { type: 'voice', name: '🔊 Genel Ses 1' },
      { type: 'voice', name: '🔊 Genel Ses 2' },
      { type: 'voice', name: '🎮 Oyun Odası', limit: 5 },
      { type: 'voice', name: '🎵 Müzik' },
      { type: 'voice', name: '💤 AFK', key: 'afk' },
    ] },
    { name: '🎫 ━ DESTEK', allow: members, channels: [
      { type: 'text', name: '🎫・ticket-aç', key: 'ticketPanel', lock: ['ekip'] },
    ] },
    { name: '📂 ━ TICKETLAR', allow: staff, key: 'ticketCategory', channels: [] },
    { name: '📈 ━ İSTATİSTİK', allow: members, channels: [
      { type: 'voice', name: '👥 Üye: 0', key: 'statTotal', stat: true, lockVoice: true },
      { type: 'voice', name: '🔥 Ekip: 0', key: 'statEkip', stat: true, lockVoice: true },
      { type: 'voice', name: '❔ Kayıtsız: 0', key: 'statKayitsiz', stat: true, lockVoice: true },
    ] },
    { name: '📊 ━ LOGLAR', allow: staff, adopt: true, channels: [
      { type: 'text', name: '🔨・mod-log', key: 'modLog' },
      { type: 'text', name: '📝・kayıt-log', key: 'kayitLog' },
      { type: 'text', name: '🎫・ticket-log', key: 'ticketLog' },
      { type: 'text', name: '🚪・giriş-çıkış-log', key: 'girisLog' },
    ] },
  ];

  // Eski sürümden kalan kategoriler (log kanalları yeni LOGLAR kategorisine taşınır, gerisi silinir)
  const LEGACY = ['🔥 ━ ROB RUN EKİP', '🛡️ ━ YETKİLİ'];
  const legacyCats = guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory && LEGACY.includes(c.name));

  let created = 0;
  let removed = 0;
  for (const cat of layout) {
    let category = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === cat.name);
    if (!category) {
      category = await guild.channels.create({
        name: cat.name, type: ChannelType.GuildCategory, permissionOverwrites: ow(cat.allow, cat.deny),
      });
      created++;
    }
    if (cat.key) cfg.channels[cat.key] = category.id;

    for (const def of cat.channels) {
      const type = def.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText;
      const wanted = type === ChannelType.GuildText ? def.name.toLowerCase() : def.name;
      let ch = (def.stat && guild.channels.cache.get(cfg.channels[def.key]))
        || guild.channels.cache.find((c) => c.parentId === category.id && c.type === type && c.name === wanted);
      let isNew = false;
      if (!ch && cat.adopt) {
        ch = guild.channels.cache.find((c) => c.type === type && c.name === wanted && legacyCats.has(c.parentId));
        if (ch) await ch.setParent(category.id, { lockPermissions: true });
      }
      if (!ch) {
        ch = await guild.channels.create({ name: def.name, type, parent: category.id, userLimit: def.limit });
        isNew = true; created++;
        for (const k of def.lock ?? []) await ch.permissionOverwrites.edit(R[k], { SendMessages: false });
        if (def.lockVoice) for (const k of ['ekip', 'yetkili']) await ch.permissionOverwrites.edit(R[k], { Connect: false });
      }
      if (def.key) cfg.channels[def.key] = ch.id;
      if (def.key === 'ticketPanel') await syncTicketPanel(ch);
      if (def.post) await postIfEmpty(ch, RULES[def.post]());
      if (isNew && def.key === 'afk') await guild.setAFKChannel(ch).then(() => guild.setAFKTimeout(300)).catch(() => {});
    }
  }

  await guild.channels.fetch();
  for (const lc of legacyCats.values()) {
    const children = guild.channels.cache.filter((c) => c.parentId === lc.id);
    for (const child of children.values()) { await child.delete().catch(() => {}); removed++; }
    await lc.delete().catch(() => {}); removed++;
  }
  save();
  return { created, removed };
}

/* ───────────────────────── Ticket ───────────────────────── */
const panelEmbed = () => emb('🎫 Klan Destek', 'Yardıma mı ihtiyacın var? Aşağıdaki butona basarak yetkililerle özel bir kanal aç.');
const sendTicketPanel = (ch) => ch.send({
  embeds: [panelEmbed()],
  components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_open').setLabel('Destek Talebi Aç').setEmoji('🎫').setStyle(ButtonStyle.Primary),
  )],
});

// Panel kanalında eski "Rob Run Destek" paneli varsa günceller, hiç panel yoksa yeni gönderir
async function syncTicketPanel(ch) {
  const msgs = await ch.messages.fetch({ limit: 20 }).catch(() => null);
  if (!msgs) return;
  const mine = msgs.filter((m) => m.author.id === client.user.id && m.components.length);
  if (!mine.size) return sendTicketPanel(ch);
  const old = mine.first();
  if (old.embeds[0]?.title !== '🎫 Klan Destek') await old.edit({ embeds: [panelEmbed()] });
}

// Kanal boşsa mesajı yazar (tekrar kurulumda aynı kuralı ikinci kez yazmaz)
async function postIfEmpty(ch, embed) {
  const msgs = await ch.messages.fetch({ limit: 1 }).catch(() => null);
  if (msgs && !msgs.size) await ch.send({ embeds: [embed] });
}

async function openTicket(i) {
  const cfg = cfgOf(i.guild.id);
  if (!cfg.channels.ticketCategory) return fail(i, 'Ticket sistemi kurulu değil. /kurulum çalıştırılmalı.');
  const existing = i.guild.channels.cache.find((c) => c.parentId === cfg.channels.ticketCategory && c.topic === `ticket:${i.user.id}`);
  if (existing) return fail(i, `Zaten açık bir ticketın var: ${existing}`);
  await i.deferReply({ flags: E });

  const base = i.user.username.replace(/[^a-z0-9]/gi, '').toLowerCase() || i.user.id.slice(-4);
  const staffIds = ['lider', 'yetkili'].map((k) => cfg.roles[k]).filter(Boolean);
  const ch = await i.guild.channels.create({
    name: `ticket-${base}`.slice(0, 90), type: ChannelType.GuildText, parent: cfg.channels.ticketCategory,
    topic: `ticket:${i.user.id}`,
    permissionOverwrites: [
      { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
      { id: i.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] },
      ...staffIds.map((id) => ({ id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] })),
    ],
  });
  await ch.send({
    content: `${i.user} ${staffIds.map((id) => `<@&${id}>`).join(' ')}`,
    embeds: [emb('🎫 Destek Talebi', 'Sorununu yaz, yetkililer en kısa sürede ilgilenecek.\nKapatmak için aşağıdaki butonu kullan.')],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket_close').setLabel('Ticketı Kapat').setEmoji('🔒').setStyle(ButtonStyle.Danger),
    )],
  });
  await i.editReply({ content: `✅ Ticketın açıldı: ${ch}` });
  await log(i.guild, 'ticketLog', emb('🎫 Ticket açıldı', `${i.user} tarafından ${ch} açıldı.`, C.ok));
}

async function closeTicket(i) {
  const ch = i.channel;
  if (!ch.topic?.startsWith('ticket:')) return fail(i, 'Bu bir ticket kanalı değil.');
  const ownerId = ch.topic.slice(7);
  if (i.user.id !== ownerId && !isStaff(i.member)) return fail(i, 'Bu ticketı kapatma yetkin yok.');
  await i.reply('🔒 Ticket 5 saniye içinde kapatılıyor...');

  const msgs = [...(await ch.messages.fetch({ limit: 100 })).values()].reverse();
  const text = msgs.map((m) => `[${m.createdAt.toLocaleString('tr-TR')}] ${m.author.tag}: ${m.content}`).join('\n') || 'Mesaj yok.';
  const logId = cfgOf(i.guild.id).channels.ticketLog;
  const logCh = logId && i.guild.channels.cache.get(logId);
  if (logCh) {
    await logCh.send({
      embeds: [emb('🔒 Ticket kapatıldı', `**Kanal:** ${ch.name}\n**Sahibi:** <@${ownerId}>\n**Kapatan:** ${i.user}`, C.err)],
      files: [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `${ch.name}.txt` })],
    }).catch(() => {});
  }
  setTimeout(() => ch.delete().catch(() => {}), 5000);
}

/* ───────────────────────── Ek Sistemler ───────────────────────── */
function roleError(i, role) {
  if (role.managed || role.id === i.guild.id) return 'Bu rol verilemez veya alınamaz.';
  if (role.position >= i.guild.members.me.roles.highest.position) return 'Bu rol botun rolünden yüksek veya eşit.';
  if (i.user.id !== i.guild.ownerId && role.position >= i.member.roles.highest.position) return 'Bu rol senin rolünden yüksek veya eşit.';
  if (role.permissions.has(P.Administrator) && !i.member.permissions.has(P.Administrator)) return 'Yönetici yetkili rolleri sadece yöneticiler verebilir.';
  return null;
}

// ── AutoMod (Discord'un kendi sistemi)
const BAD_RULE = 'Rob Run - Yasaklı Kelimeler';
function autoActions(guild, customMessage) {
  const logId = cfgOf(guild.id).channels.modLog;
  const actions = [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage } }];
  if (logId && guild.channels.cache.has(logId))
    actions.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logId } });
  return actions;
}
const exemptRoles = (guild) => ['lider', 'yetkili'].map((k) => cfgOf(guild.id).roles[k]).filter(Boolean);

async function syncBadwords(guild, list) {
  const rules = await guild.autoModerationRules.fetch();
  const rule = rules.find((r) => r.name === BAD_RULE);
  if (!list.length) { if (rule) await rule.delete(); return; }
  if (rule) return rule.edit({ triggerMetadata: { keywordFilter: list } });
  return guild.autoModerationRules.create({
    name: BAD_RULE, eventType: AutoModerationRuleEventType.MessageSend,
    triggerType: AutoModerationRuleTriggerType.Keyword, triggerMetadata: { keywordFilter: list },
    actions: autoActions(guild, 'Yasaklı kelime kullandın.'), exemptRoles: exemptRoles(guild), enabled: true,
  });
}

// ── Çekiliş
const timers = new Map();
const gwEmbed = (g, ended = false) => emb('🎉 ÇEKİLİŞ', ended
  ? `**Ödül:** ${g.prize}\n**Kazananlar:** ${g.winnersList?.length ? g.winnersList.map((w) => `<@${w}>`).join(', ') : 'Katılım olmadı'}\n**Düzenleyen:** <@${g.hostId}>`
  : `**Ödül:** ${g.prize}\n**Bitiş:** <t:${Math.floor(g.endsAt / 1000)}:R>\n**Kazanan sayısı:** ${g.winners}\n**Katılımcı:** ${g.entries.length}\n**Düzenleyen:** <@${g.hostId}>\n\nKatılmak veya ayrılmak için 🎉 butonuna bas!`,
ended ? C.err : C.ok);

async function endGiveaway(guild, msgId, reroll = false) {
  clearTimeout(timers.get(msgId));
  const g = cfgOf(guild.id).giveaways[msgId];
  if (!g || (g.ended && !reroll)) return;
  const pool = [...g.entries];
  for (let k = pool.length - 1; k > 0; k--) { const r = Math.floor(Math.random() * (k + 1)); [pool[k], pool[r]] = [pool[r], pool[k]]; }
  g.ended = true; g.winnersList = pool.slice(0, g.winners); save();
  const ch = guild.channels.cache.get(g.channelId);
  if (!ch) return;
  const msg = await ch.messages.fetch(msgId).catch(() => null);
  if (msg) await msg.edit({ embeds: [gwEmbed(g, true)], components: [] }).catch(() => {});
  await ch.send(g.winnersList.length
    ? `🎉 Tebrikler ${g.winnersList.map((w) => `<@${w}>`).join(', ')}! **${g.prize}** kazandın.`
    : `😔 **${g.prize}** çekilişine kimse katılmadı.`).catch(() => {});
}
function scheduleGiveaway(guild, msgId) {
  const g = cfgOf(guild.id).giveaways[msgId];
  if (!g || g.ended) return;
  clearTimeout(timers.get(msgId));
  timers.set(msgId, setTimeout(() => endGiveaway(guild, msgId), Math.min(Math.max(0, g.endsAt - Date.now()), 2147483647)));
}
function rescheduleGiveaways(guild) {
  for (const id of Object.keys(cfgOf(guild.id).giveaways)) scheduleGiveaway(guild, id);
}
async function joinGiveaway(i) {
  const cfg = cfgOf(i.guild.id);
  const g = cfg.giveaways[i.message.id];
  if (!g || g.ended) return fail(i, 'Bu çekiliş sona erdi.');
  if (!i.member.roles.cache.has(cfg.roles.ekip) && !isStaff(i.member)) return fail(i, 'Çekilişe katılmak için kayıtlı olmalısın.');
  const idx = g.entries.indexOf(i.user.id);
  if (idx >= 0) g.entries.splice(idx, 1); else g.entries.push(i.user.id);
  save();
  await i.reply({ content: idx >= 0 ? '👋 Çekilişten ayrıldın.' : '✅ Çekilişe katıldın!', flags: E });
  await i.message.edit({ embeds: [gwEmbed(g)] }).catch(() => {});
}

// ── İstatistik kanalları (üye sayısı vb.)
const statTimers = new Map();
async function updateStats(guild) {
  const cfg = cfgOf(guild.id);
  const c = cfg.channels;
  if (!c.statTotal) return;
  const count = (key) => guild.roles.cache.get(cfg.roles[key])?.members.size ?? 0;
  const set = async (id, name) => {
    const ch = guild.channels.cache.get(id);
    if (ch && ch.name !== name) await ch.setName(name).catch(() => {});
  };
  await set(c.statTotal, `👥 Üye: ${guild.memberCount}`);
  await set(c.statEkip, `🔥 Ekip: ${count('ekip')}`);
  await set(c.statKayitsiz, `❔ Kayıtsız: ${count('kayitsiz')}`);
}
// Discord kanal ismi değişimini sınırladığı için 30 sn bekleyip tek seferde günceller
function scheduleStats(guild) {
  if (statTimers.has(guild.id)) return;
  statTimers.set(guild.id, setTimeout(() => {
    statTimers.delete(guild.id);
    updateStats(guild).catch(() => {});
  }, 30000));
}

/* ───────────────────────── Komut Tanımları ───────────────────────── */
const S = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d);
const commands = [
  S('kurulum', 'Roller, kanallar, ticket ve ses sistemini otomatik kurar').setDefaultMemberPermissions(P.Administrator)
    .addStringOption((o) => o.setName('tip').setDescription('Ne kurulsun?')
      .addChoices({ name: 'Hepsi', value: 'hepsi' }, { name: 'Sadece roller', value: 'roller' }, { name: 'Sadece kanallar', value: 'kanallar' })),

  // Kayıt
  S('kayıtet', 'Kayıtsız kullanıcıyı kayıt eder ve Ekip rolü verir')
    .addUserOption((o) => o.setName('kullanici').setDescription('Kayıt edilecek kişi').setRequired(true)),

  // Ticket
  S('ticket-panel', 'Ticket panelini gönderir').setDefaultMemberPermissions(P.Administrator)
    .addChannelOption((o) => o.setName('kanal').setDescription('Panel kanalı').addChannelTypes(ChannelType.GuildText)),
  S('ticket-ekle', 'Ticket kanalına kullanıcı ekler')
    .addUserOption((o) => o.setName('kullanici').setDescription('Eklenecek kişi').setRequired(true)),

  // Ses
  S('oda', 'Kendi özel ses odanı yönet')
    .addSubcommand((s) => s.setName('isim').setDescription('Oda ismini değiştir')
      .addStringOption((o) => o.setName('isim').setDescription('Yeni isim').setRequired(true).setMaxLength(50)))
    .addSubcommand((s) => s.setName('limit').setDescription('Kişi limiti (0 = sınırsız)')
      .addIntegerOption((o) => o.setName('sayi').setDescription('Limit').setRequired(true).setMinValue(0).setMaxValue(99)))
    .addSubcommand((s) => s.setName('kilit').setDescription('Odayı kilitle'))
    .addSubcommand((s) => s.setName('ac').setDescription('Oda kilidini aç'))
    .addSubcommand((s) => s.setName('devret').setDescription('Odanın sahipliğini devret')
      .addUserOption((o) => o.setName('kullanici').setDescription('Yeni sahip').setRequired(true)))
    .addSubcommand((s) => s.setName('at').setDescription('Birini odadan at')
      .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true)))
    .addSubcommand((s) => s.setName('izin').setDescription('Kilitli odaya girme izni ver')
      .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))),

  // Moderasyon
  S('ban', 'Kullanıcıyı banlar').setDefaultMemberPermissions(P.BanMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addStringOption((o) => o.setName('sebep').setDescription('Sebep'))
    .addIntegerOption((o) => o.setName('mesaj_gun').setDescription('Kaç günlük mesajı silinsin (0-7)').setMinValue(0).setMaxValue(7)),
  S('unban', 'Ban kaldırır').setDefaultMemberPermissions(P.BanMembers)
    .addStringOption((o) => o.setName('id').setDescription('Kullanıcı ID').setRequired(true)),
  S('kick', 'Kullanıcıyı atar').setDefaultMemberPermissions(P.KickMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addStringOption((o) => o.setName('sebep').setDescription('Sebep')),
  S('sustur', 'Kullanıcıyı susturur (timeout)').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addIntegerOption((o) => o.setName('sure').setDescription('Dakika').setRequired(true).setMinValue(1).setMaxValue(40320))
    .addStringOption((o) => o.setName('sebep').setDescription('Sebep')),
  S('susturma-kaldir', 'Susturmayı kaldırır').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true)),
  S('temizle', 'Mesajları siler').setDefaultMemberPermissions(P.ManageMessages)
    .addIntegerOption((o) => o.setName('sayi').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100)),
  S('uyar', 'Kullanıcıyı uyarır (3 uyarıda 1 saat susturma)').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addStringOption((o) => o.setName('sebep').setDescription('Sebep').setRequired(true)),
  S('uyarilar', 'Kullanıcının uyarılarını gösterir').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true)),
  S('uyari-temizle', 'Kullanıcının uyarılarını siler').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true)),
  S('kilitle', 'Kanalı yazmaya kapatır').setDefaultMemberPermissions(P.ManageChannels)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal').addChannelTypes(ChannelType.GuildText)),
  S('kilit-ac', 'Kanalı yazmaya açar').setDefaultMemberPermissions(P.ManageChannels)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal').addChannelTypes(ChannelType.GuildText)),
  S('yavasmod', 'Yavaş modu ayarlar').setDefaultMemberPermissions(P.ManageChannels)
    .addIntegerOption((o) => o.setName('saniye').setDescription('0 = kapat').setRequired(true).setMinValue(0).setMaxValue(21600)),

  // Genel
  S('yardim', 'Bot komutlarını listeler'),
  S('ping', 'Botun gecikmesini ve çalışma süresini gösterir'),
  S('sunucu-bilgi', 'Sunucu bilgilerini gösterir'),
  S('kullanici-bilgi', 'Kullanıcı bilgilerini gösterir')
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi (boşsa sen)')),
  S('avatar', 'Profil resmini büyük gösterir')
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi (boşsa sen)')),
  S('zar', 'Zar atar')
    .addIntegerOption((o) => o.setName('yuz').setDescription('Zarın yüz sayısı (varsayılan 6)').setMinValue(2).setMaxValue(1000)),
  S('yazitura', 'Yazı tura atar'),
  S('kayit-top', 'En çok kayıt yapan yetkilileri gösterir'),

  // Ticket
  S('ticket-kapat', 'Bulunduğun ticketı kapatır'),
  S('ticket-cikar', 'Ticket kanalından kullanıcı çıkarır')
    .addUserOption((o) => o.setName('kullanici').setDescription('Çıkarılacak kişi').setRequired(true)),

  // Yönetim / moderasyon ek
  S('rol-ver', 'Kullanıcıya rol verir').setDefaultMemberPermissions(P.ManageRoles)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addRoleOption((o) => o.setName('rol').setDescription('Rol').setRequired(true)),
  S('rol-al', 'Kullanıcıdan rol alır').setDefaultMemberPermissions(P.ManageRoles)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addRoleOption((o) => o.setName('rol').setDescription('Rol').setRequired(true)),
  S('nick', 'Kullanıcının takma adını değiştirir').setDefaultMemberPermissions(P.ManageNicknames)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addStringOption((o) => o.setName('isim').setDescription('Yeni isim (boşsa sıfırlanır)').setMaxLength(32)),
  S('sesten-at', 'Kullanıcıyı ses kanalından atar').setDefaultMemberPermissions(P.MoveMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true)),
  S('uyari-sil', 'Kullanıcının tek bir uyarısını siler').setDefaultMemberPermissions(P.ModerateMembers)
    .addUserOption((o) => o.setName('kullanici').setDescription('Kişi').setRequired(true))
    .addIntegerOption((o) => o.setName('no').setDescription('Uyarı numarası (/uyarilar ile bak)').setRequired(true).setMinValue(1)),
  S('duyuru', 'Seçtiğin kanala duyuru gönderir').setDefaultMemberPermissions(P.ManageMessages)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addStringOption((o) => o.setName('mesaj').setDescription('Duyuru metni (satır atlamak için \\n yaz)').setRequired(true).setMaxLength(2000))
    .addStringOption((o) => o.setName('baslik').setDescription('Başlık').setMaxLength(100))
    .addStringOption((o) => o.setName('etiket').setDescription('Kimi etiketleyelim?')
      .addChoices({ name: 'Kimseyi', value: 'yok' }, { name: '@everyone', value: 'everyone' }, { name: '@here', value: 'here' }, { name: 'Ekip rolü', value: 'ekip' })),
  S('anket', 'Anket başlatır').setDefaultMemberPermissions(P.ManageMessages)
    .addStringOption((o) => o.setName('soru').setDescription('Soru').setRequired(true).setMaxLength(200))
    .addStringOption((o) => o.setName('secenek1').setDescription('1. seçenek').setRequired(true).setMaxLength(100))
    .addStringOption((o) => o.setName('secenek2').setDescription('2. seçenek').setRequired(true).setMaxLength(100))
    .addStringOption((o) => o.setName('secenek3').setDescription('3. seçenek').setMaxLength(100))
    .addStringOption((o) => o.setName('secenek4').setDescription('4. seçenek').setMaxLength(100)),
  S('cekilis', 'Çekiliş yönetimi').setDefaultMemberPermissions(P.ManageMessages)
    .addSubcommand((s) => s.setName('baslat').setDescription('Çekiliş başlatır')
      .addStringOption((o) => o.setName('odul').setDescription('Ödül').setRequired(true).setMaxLength(100))
      .addIntegerOption((o) => o.setName('sure').setDescription('Süre (dakika)').setRequired(true).setMinValue(1).setMaxValue(20160))
      .addIntegerOption((o) => o.setName('kazanan').setDescription('Kazanan sayısı').setMinValue(1).setMaxValue(10)))
    .addSubcommand((s) => s.setName('bitir').setDescription('Çekilişi hemen bitirir')
      .addStringOption((o) => o.setName('mesaj_id').setDescription('Çekiliş mesajının ID si').setRequired(true)))
    .addSubcommand((s) => s.setName('yeniden').setDescription('Biten çekilişte yeni kazanan seçer')
      .addStringOption((o) => o.setName('mesaj_id').setDescription('Çekiliş mesajının ID si').setRequired(true))),
  S('otomod', 'Davet linki, spam ve toplu etiket engelini kurar').setDefaultMemberPermissions(P.Administrator),
  S('yasakli-kelime', 'Yasaklı kelime listesini yönetir').setDefaultMemberPermissions(P.ManageMessages)
    .addSubcommand((s) => s.setName('ekle').setDescription('Kelime ekler')
      .addStringOption((o) => o.setName('kelime').setDescription('Yasaklanacak kelime (başa/sona * koyabilirsin)').setRequired(true).setMaxLength(60)))
    .addSubcommand((s) => s.setName('sil').setDescription('Kelimeyi listeden çıkarır')
      .addStringOption((o) => o.setName('kelime').setDescription('Kelime').setRequired(true).setMaxLength(60)))
    .addSubcommand((s) => s.setName('liste').setDescription('Yasaklı kelimeleri gösterir')),
].map((c) => c.toJSON());

/* ───────────────────────── Komut İşleyicileri ───────────────────────── */
const handlers = {
  async kurulum(i) {
    if (!i.guild.members.me.permissions.has(P.Administrator)) return fail(i, 'Botun "Yönetici" yetkisi olmalı.');
    await i.deferReply({ flags: E });
    const tip = i.options.getString('tip') ?? 'hepsi';
    await setupRoles(i.guild);
    let created = 0, removed = 0;
    if (tip !== 'roller') ({ created, removed } = await setupChannels(i.guild));
    await i.guild.members.fetch().catch(() => {});
    await updateStats(i.guild).catch(() => {});
    await i.editReply({ embeds: [emb('✅ Kurulum tamamlandı',
      `**Roller:** ${ROLES.length} adet hazır\n**Yeni oluşturulan kategori/kanal:** ${created}\n**Silinen eski kategori/kanal:** ${removed}\n\nKurallar, kayıt, ticket, özel ses odası ve log sistemleri aktif.`, C.ok)] });
  },

  /* Kayıt */
  async 'kayıtet'(i) {
    if (!isStaff(i.member)) return fail(i, 'Bu komut için yetkin yok.');
    const cfg = cfgOf(i.guild.id);
    if (!cfg.roles.ekip || !cfg.roles.kayitsiz) return fail(i, 'Önce /kurulum çalıştırılmalı.');
    const t = i.options.getMember('kullanici');
    if (!t || t.user.bot) return fail(i, 'Geçerli bir kullanıcı seç.');
    if (t.roles.cache.has(cfg.roles.ekip)) return fail(i, 'Bu kişi zaten kayıtlı.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    await t.roles.add(cfg.roles.ekip);
    scheduleStats(i.guild);
    await t.roles.remove(cfg.roles.kayitsiz).catch(() => {});
    cfg.stats[i.user.id] = (cfg.stats[i.user.id] ?? 0) + 1; save();
    await done(i, { title: '✅ Kayıt tamamlandı', logKey: 'kayitLog',
      desc: `**Üye:** ${t}\n**Verilen rol:** <@&${cfg.roles.ekip}>\n**Kayıt eden:** ${i.user} (toplam ${cfg.stats[i.user.id]} kayıt)` });
  },

  /* Ticket */
  async 'ticket-panel'(i) {
    const ch = i.options.getChannel('kanal') ?? i.channel;
    await sendTicketPanel(ch);
    await i.reply({ content: `✅ Panel ${ch} kanalına gönderildi.`, flags: E });
  },

  async 'ticket-ekle'(i) {
    if (!i.channel.topic?.startsWith('ticket:')) return fail(i, 'Bu komut sadece ticket kanallarında kullanılır.');
    if (!isStaff(i.member)) return fail(i, 'Bu komut için yetkin yok.');
    const u = i.options.getUser('kullanici');
    await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
    await i.reply(`✅ ${u} ticketa eklendi.`);
  },

  /* Ses */
  async oda(i) {
    const cfg = cfgOf(i.guild.id);
    const vc = i.member.voice.channel;
    if (!vc || !cfg.rooms[vc.id]) return fail(i, 'Özel odanda olman gerekiyor.');
    if (cfg.rooms[vc.id] !== i.user.id) return fail(i, 'Bu oda sana ait değil.');
    const ids = [cfg.roles.ekip].filter(Boolean);
    switch (i.options.getSubcommand()) {
      case 'isim': await vc.setName(`🔊 ${i.options.getString('isim')}`); break;
      case 'limit': await vc.setUserLimit(i.options.getInteger('sayi')); break;
      case 'devret': {
        const t = i.options.getMember('kullanici');
        if (!t || t.user.bot || t.voice.channelId !== vc.id) return fail(i, 'Kişi senin odanda olmalı.');
        cfg.rooms[vc.id] = t.id; save();
        await vc.permissionOverwrites.edit(t.id, { Connect: true });
        await vc.permissionOverwrites.edit(i.user.id, { Connect: null });
        break;
      }
      case 'at': {
        const t = i.options.getMember('kullanici');
        if (!t || t.voice.channelId !== vc.id) return fail(i, 'Kişi senin odanda değil.');
        if (t.id === i.user.id) return fail(i, 'Kendini atamazsın.');
        await t.voice.disconnect('Oda sahibi attı');
        break;
      }
      case 'izin': {
        const t = i.options.getMember('kullanici');
        if (!t) return fail(i, 'Kullanıcı bulunamadı.');
        await vc.permissionOverwrites.edit(t.id, { Connect: true });
        break;
      }
      case 'kilit':
        for (const id of ids) await vc.permissionOverwrites.edit(id, { Connect: false });
        await vc.permissionOverwrites.edit(i.user.id, { Connect: true });
        break;
      case 'ac':
        for (const id of ids) await vc.permissionOverwrites.edit(id, { Connect: null });
        break;
    }
    await i.reply({ content: '✅ Oda güncellendi.', flags: E });
  },

  /* Genel */
  async yardim(i) {
    const e = emb('📖 Bot Komutları', 'Komutları `/` yazarak da görebilirsin.', C.info).addFields(
      { name: '👤 Genel', value: '`/yardim` `/ping` `/sunucu-bilgi` `/kullanici-bilgi` `/avatar` `/zar` `/yazitura`' },
      { name: '📝 Kayıt', value: '`/kayıtet` `/kayit-top`' },
      { name: '🎫 Ticket', value: '`/ticket-panel` `/ticket-ekle` `/ticket-cikar` `/ticket-kapat`' },
      { name: '🔊 Özel Ses Odası', value: '`/oda isim` `limit` `kilit` `ac` `devret` `at` `izin`' },
      { name: '🎉 Etkinlik', value: '`/cekilis` `/anket` `/duyuru`' },
      { name: '🛡️ Moderasyon', value: '`/ban` `/unban` `/kick` `/sustur` `/susturma-kaldir` `/sesten-at` `/uyar` `/uyarilar` `/uyari-sil` `/uyari-temizle` `/temizle` `/kilitle` `/kilit-ac` `/yavasmod` `/nick`' },
      { name: '⚙️ Yönetim', value: '`/kurulum` `/otomod` `/yasakli-kelime` `/rol-ver` `/rol-al`' },
    );
    await i.reply({ embeds: [e], flags: E });
  },

  async ping(i) {
    const up = Math.floor(process.uptime());
    await i.reply({ embeds: [emb('🏓 Pong!', `**Gecikme:** ${client.ws.ping} ms\n**Çalışma süresi:** ${Math.floor(up / 86400)}g ${Math.floor((up % 86400) / 3600)}sa ${Math.floor((up % 3600) / 60)}dk`)], flags: E });
  },

  async 'sunucu-bilgi'(i) {
    const g = i.guild;
    const chs = g.channels.cache;
    const e = emb(`🏰 ${g.name}`, g.description ?? 'Rob Run sunucusu', C.info).addFields(
      { name: 'Sahip', value: `<@${g.ownerId}>`, inline: true },
      { name: 'Oluşturulma', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline: true },
      { name: 'Üye', value: String(g.memberCount), inline: true },
      { name: 'Kanallar', value: `💬 ${chs.filter((c) => c.type === ChannelType.GuildText).size} · 🔊 ${chs.filter((c) => c.type === ChannelType.GuildVoice).size}`, inline: true },
      { name: 'Roller', value: String(g.roles.cache.size - 1), inline: true },
      { name: 'Boost', value: `${g.premiumSubscriptionCount ?? 0} (Seviye ${g.premiumTier})`, inline: true },
    );
    if (g.iconURL()) e.setThumbnail(g.iconURL());
    await i.reply({ embeds: [e] });
  },

  async 'kullanici-bilgi'(i) {
    const m = i.options.getMember('kullanici') ?? i.member;
    const u = m.user;
    const roles = m.roles.cache.filter((r) => r.id !== i.guild.id).map((r) => r.toString()).slice(0, 15).join(' ') || 'Yok';
    const e = emb(`👤 ${u.username}`, `${m}`, C.info).setThumbnail(u.displayAvatarURL({ size: 256 })).addFields(
      { name: 'ID', value: u.id, inline: true },
      { name: 'Hesap oluşturma', value: `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`, inline: true },
      { name: 'Sunucuya katılma', value: m.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : 'Bilinmiyor', inline: true },
      { name: 'Roller', value: roles },
    );
    if (isStaff(i.member)) e.addFields({ name: 'Uyarı sayısı', value: String((cfgOf(i.guild.id).warns[u.id] ?? []).length), inline: true });
    await i.reply({ embeds: [e] });
  },

  async avatar(i) {
    const u = i.options.getUser('kullanici') ?? i.user;
    const url = u.displayAvatarURL({ size: 1024 });
    await i.reply({ embeds: [emb(`🖼️ ${u.username}`, `[Tarayıcıda aç](${url})`).setImage(url)] });
  },

  async zar(i) {
    const yuz = i.options.getInteger('yuz') ?? 6;
    await i.reply(`🎲 ${i.user} **${yuz}** yüzlü zar attı: **${Math.floor(Math.random() * yuz) + 1}**`);
  },

  async yazitura(i) {
    await i.reply(`🪙 ${i.user} yazı tura attı: **${Math.random() < 0.5 ? 'Yazı' : 'Tura'}**`);
  },

  async 'kayit-top'(i) {
    const rows = Object.entries(cfgOf(i.guild.id).stats).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([id, n], k) => `**${k + 1}.** <@${id}> — ${n} kayıt`);
    await i.reply({ embeds: [emb('🏆 Kayıt Sıralaması', rows.join('\n') || 'Henüz kayıt yok.')] });
  },

  /* Ticket ek */
  async 'ticket-kapat'(i) {
    return closeTicket(i);
  },

  async 'ticket-cikar'(i) {
    if (!i.channel.topic?.startsWith('ticket:')) return fail(i, 'Bu komut sadece ticket kanallarında kullanılır.');
    if (!isStaff(i.member)) return fail(i, 'Bu komut için yetkin yok.');
    const u = i.options.getUser('kullanici');
    if (i.channel.topic === `ticket:${u.id}`) return fail(i, 'Ticket sahibi çıkarılamaz.');
    await i.channel.permissionOverwrites.delete(u.id);
    await i.reply(`✅ ${u} ticketdan çıkarıldı.`);
  },

  /* Yönetim */
  async 'rol-ver'(i) {
    const t = i.options.getMember('kullanici');
    const role = i.options.getRole('rol');
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    const err = hierarchyError(i, t) || roleError(i, role);
    if (err) return fail(i, err);
    await t.roles.add(role, i.user.tag);
    if (role.id === cfgOf(i.guild.id).roles.ekip) scheduleStats(i.guild);
    await done(i, { title: '➕ Rol verildi', desc: `**Kişi:** ${t}\n**Rol:** ${role}\n**Yetkili:** ${i.user}` });
  },

  async 'rol-al'(i) {
    const t = i.options.getMember('kullanici');
    const role = i.options.getRole('rol');
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    const err = hierarchyError(i, t) || roleError(i, role);
    if (err) return fail(i, err);
    await t.roles.remove(role, i.user.tag);
    if (role.id === cfgOf(i.guild.id).roles.ekip) scheduleStats(i.guild);
    await done(i, { title: '➖ Rol alındı', color: C.warn, desc: `**Kişi:** ${t}\n**Rol:** ${role}\n**Yetkili:** ${i.user}` });
  },

  async nick(i) {
    const t = i.options.getMember('kullanici');
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    if (!t.manageable) return fail(i, 'Bot bu kişinin ismini değiştiremiyor.');
    const isim = i.options.getString('isim');
    await t.setNickname(isim ?? null, i.user.tag);
    await done(i, { title: '✏️ İsim değiştirildi', desc: `**Kişi:** ${t}\n**Yeni isim:** ${isim ?? 'Sıfırlandı'}\n**Yetkili:** ${i.user}` });
  },

  async 'sesten-at'(i) {
    const t = i.options.getMember('kullanici');
    if (!t?.voice.channel) return fail(i, 'Kişi bir ses kanalında değil.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    await t.voice.disconnect(i.user.tag);
    await done(i, { title: '🔌 Sesten atıldı', color: C.warn, desc: `**Kişi:** ${t}\n**Yetkili:** ${i.user}` });
  },

  async 'uyari-sil'(i) {
    const u = i.options.getUser('kullanici');
    const no = i.options.getInteger('no');
    const cfg = cfgOf(i.guild.id);
    const list = cfg.warns[u.id] ?? [];
    if (no > list.length) return fail(i, 'Böyle bir uyarı yok.');
    const [w] = list.splice(no - 1, 1);
    if (!list.length) delete cfg.warns[u.id];
    save();
    await done(i, { title: '🧽 Uyarı silindi', desc: `**Kişi:** ${u}\n**Silinen:** ${w.reason}\n**Yetkili:** ${i.user}` });
  },

  async duyuru(i) {
    const ch = i.options.getChannel('kanal');
    const baslik = i.options.getString('baslik') ?? 'Duyuru';
    const mesaj = i.options.getString('mesaj').replace(/\\n/g, '\n');
    const cfg = cfgOf(i.guild.id);
    const tag = { everyone: '@everyone', here: '@here', ekip: cfg.roles.ekip ? `<@&${cfg.roles.ekip}>` : '' }[i.options.getString('etiket')] || undefined;
    await ch.send({ content: tag, embeds: [emb(`📢 ${baslik}`, mesaj, C.info)] });
    await i.reply({ content: `✅ Duyuru ${ch} kanalına gönderildi.`, flags: E });
  },

  async anket(i) {
    const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
    const opts = ['secenek1', 'secenek2', 'secenek3', 'secenek4'].map((n) => i.options.getString(n)).filter(Boolean);
    const e = emb(`📊 ${i.options.getString('soru')}`, opts.map((o, n) => `${nums[n]} ${o}`).join('\n\n'), C.info)
      .setFooter({ text: `Anketi açan: ${i.user.username}` });
    await i.reply({ embeds: [e] });
    const msg = await i.fetchReply();
    for (let n = 0; n < opts.length; n++) await msg.react(nums[n]).catch(() => {});
  },

  async cekilis(i) {
    const cfg = cfgOf(i.guild.id);
    const sub = i.options.getSubcommand();
    if (sub === 'baslat') {
      const g = {
        channelId: i.channel.id, prize: i.options.getString('odul'),
        endsAt: Date.now() + i.options.getInteger('sure') * 60000,
        winners: i.options.getInteger('kazanan') ?? 1, entries: [], ended: false, hostId: i.user.id,
      };
      const msg = await i.channel.send({
        embeds: [gwEmbed(g)],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('gw_join').setLabel('Katıl / Ayrıl').setEmoji('🎉').setStyle(ButtonStyle.Success),
        )],
      });
      cfg.giveaways[msg.id] = g; save();
      scheduleGiveaway(i.guild, msg.id);
      return i.reply({ content: `✅ Çekiliş başlatıldı. Mesaj ID: **${msg.id}**`, flags: E });
    }
    const id = i.options.getString('mesaj_id').trim();
    const g = cfg.giveaways[id];
    if (!g) return fail(i, 'Bu ID ile çekiliş bulunamadı.');
    if (sub === 'bitir') {
      if (g.ended) return fail(i, 'Bu çekiliş zaten bitti.');
      await i.deferReply({ flags: E });
      await endGiveaway(i.guild, id);
      return i.editReply('✅ Çekiliş bitirildi.');
    }
    if (!g.ended) return fail(i, 'Çekiliş henüz bitmedi.');
    await i.deferReply({ flags: E });
    await endGiveaway(i.guild, id, true);
    return i.editReply('✅ Yeni kazanan seçildi.');
  },

  async otomod(i) {
    await i.deferReply({ flags: E });
    const g = i.guild;
    const existing = await g.autoModerationRules.fetch();
    const defs = [
      { name: 'Rob Run - Davet Linki Engeli', triggerType: AutoModerationRuleTriggerType.Keyword,
        triggerMetadata: { regexPatterns: ['(discord\\.gg|discord(app)?\\.com/invite)/\\S+'] }, msg: 'Davet linki paylaşmak yasaktır.' },
      { name: 'Rob Run - Spam Engeli', triggerType: AutoModerationRuleTriggerType.Spam, msg: 'Spam yapmak yasaktır.' },
      { name: 'Rob Run - Toplu Etiket Engeli', triggerType: AutoModerationRuleTriggerType.MentionSpam,
        triggerMetadata: { mentionTotalLimit: 5 }, msg: 'Çok fazla etiket atamazsın.' },
    ];
    const made = []; const failed = [];
    for (const d of defs) {
      if (existing.some((r) => r.name === d.name)) continue;
      try {
        await g.autoModerationRules.create({
          name: d.name, eventType: AutoModerationRuleEventType.MessageSend, triggerType: d.triggerType,
          triggerMetadata: d.triggerMetadata, actions: autoActions(g, d.msg), exemptRoles: exemptRoles(g), enabled: true,
        });
        made.push(d.name);
      } catch (e) { failed.push(`${d.name}: ${e.message}`); }
    }
    await i.editReply(`✅ AutoMod hazır.\n**Yeni kurulan:** ${made.length ? made.join(', ') : 'Yok (hepsi zaten kurulu)'}${failed.length ? `\n❌ **Hata:** ${failed.join(' | ')}` : ''}\n\nLider ve Yetkili rolleri bu kurallardan muaf. Yasaklı kelime eklemek için \`/yasakli-kelime ekle\` kullan.`);
  },

  async 'yasakli-kelime'(i) {
    await i.deferReply({ flags: E });
    const rules = await i.guild.autoModerationRules.fetch();
    const list = [...(rules.find((r) => r.name === BAD_RULE)?.triggerMetadata.keywordFilter ?? [])];
    const sub = i.options.getSubcommand();
    if (sub === 'liste') return i.editReply(list.length ? `🚫 **Yasaklı kelimeler:**\n${list.map((w) => `• ${w}`).join('\n')}` : 'Yasaklı kelime listesi boş.');
    const kelime = i.options.getString('kelime').toLowerCase().trim();
    if (sub === 'ekle') {
      if (list.includes(kelime)) return i.editReply('❌ Bu kelime zaten listede.');
      list.push(kelime);
      await syncBadwords(i.guild, list);
      return i.editReply(`✅ **${kelime}** yasaklı listesine eklendi.`);
    }
    if (!list.includes(kelime)) return i.editReply('❌ Bu kelime listede yok.');
    await syncBadwords(i.guild, list.filter((w) => w !== kelime));
    return i.editReply(`✅ **${kelime}** listeden çıkarıldı.`);
  },

  /* Moderasyon */
  async ban(i) {
    const user = i.options.getUser('kullanici');
    const sebep = i.options.getString('sebep') ?? 'Sebep belirtilmedi';
    const gun = i.options.getInteger('mesaj_gun') ?? 0;
    const m = await i.guild.members.fetch(user.id).catch(() => null);
    if (m) {
      const err = hierarchyError(i, m); if (err) return fail(i, err);
      if (!m.bannable) return fail(i, 'Bot bu kişiyi banlayamıyor (rol sıralamasını kontrol et).');
    } else if (user.id === i.user.id) return fail(i, 'Kendini banlayamazsın.');
    await i.guild.members.ban(user, { reason: `${i.user.tag}: ${sebep}`, deleteMessageSeconds: gun * 86400 });
    await done(i, { title: '🔨 Ban', color: C.err, desc: `**Kişi:** ${user.tag}\n**Yetkili:** ${i.user}\n**Sebep:** ${sebep}` });
  },

  async unban(i) {
    const id = i.options.getString('id').trim();
    await i.guild.members.unban(id).catch(() => null);
    await done(i, { title: '♻️ Ban kaldırıldı', desc: `**ID:** ${id}\n**Yetkili:** ${i.user}` });
  },

  async kick(i) {
    const t = i.options.getMember('kullanici');
    const sebep = i.options.getString('sebep') ?? 'Sebep belirtilmedi';
    if (!t) return fail(i, 'Kullanıcı sunucuda değil.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    if (!t.kickable) return fail(i, 'Bot bu kişiyi atamıyor (rol sıralamasını kontrol et).');
    await t.kick(`${i.user.tag}: ${sebep}`);
    await done(i, { title: '👢 Kick', color: C.warn, desc: `**Kişi:** ${t.user.tag}\n**Yetkili:** ${i.user}\n**Sebep:** ${sebep}` });
  },

  async sustur(i) {
    const t = i.options.getMember('kullanici');
    const dk = i.options.getInteger('sure');
    const sebep = i.options.getString('sebep') ?? 'Sebep belirtilmedi';
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    if (!t.moderatable) return fail(i, 'Bot bu kişiyi susturamıyor.');
    await t.timeout(dk * 60000, `${i.user.tag}: ${sebep}`);
    await done(i, { title: '🔇 Susturuldu', color: C.warn, desc: `**Kişi:** ${t}\n**Süre:** ${dk} dk\n**Yetkili:** ${i.user}\n**Sebep:** ${sebep}` });
  },

  async 'susturma-kaldir'(i) {
    const t = i.options.getMember('kullanici');
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    await t.timeout(null);
    await done(i, { title: '🔊 Susturma kaldırıldı', desc: `**Kişi:** ${t}\n**Yetkili:** ${i.user}` });
  },

  async temizle(i) {
    const msgs = await i.channel.bulkDelete(i.options.getInteger('sayi'), true);
    await i.reply({ content: `🧹 ${msgs.size} mesaj silindi. (14 günden eski mesajlar silinemez)`, flags: E });
  },

  async uyar(i) {
    const t = i.options.getMember('kullanici');
    const sebep = i.options.getString('sebep');
    if (!t) return fail(i, 'Kullanıcı bulunamadı.');
    const err = hierarchyError(i, t); if (err) return fail(i, err);
    const cfg = cfgOf(i.guild.id);
    const list = (cfg.warns[t.id] ??= []);
    list.push({ by: i.user.id, reason: sebep, date: Date.now() }); save();
    let extra = '';
    if (list.length >= 3 && t.moderatable) { await t.timeout(3600000, '3 uyarı').catch(() => {}); extra = '\n⚠️ 3 uyarıya ulaştı, 1 saat susturuldu.'; }
    await done(i, { title: '⚠️ Uyarı', color: C.warn, desc: `**Kişi:** ${t}\n**Sebep:** ${sebep}\n**Toplam uyarı:** ${list.length}\n**Yetkili:** ${i.user}${extra}` });
  },

  async uyarilar(i) {
    const u = i.options.getUser('kullanici');
    const list = cfgOf(i.guild.id).warns[u.id] ?? [];
    const text = list.length
      ? list.map((w, n) => `**${n + 1}.** ${w.reason} — <@${w.by}> (<t:${Math.floor(w.date / 1000)}:R>)`).join('\n')
      : 'Uyarı yok.';
    await i.reply({ embeds: [emb(`⚠️ ${u.tag} uyarıları`, text, C.warn)], flags: E });
  },

  async 'uyari-temizle'(i) {
    const u = i.options.getUser('kullanici');
    delete cfgOf(i.guild.id).warns[u.id]; save();
    await done(i, { title: '🧽 Uyarılar temizlendi', desc: `**Kişi:** ${u}\n**Yetkili:** ${i.user}` });
  },

  async kilitle(i) {
    const ch = i.options.getChannel('kanal') ?? i.channel;
    await setLock(i.guild, ch, true);
    await done(i, { title: '🔒 Kanal kilitlendi', color: C.warn, desc: `${ch} yazmaya kapatıldı. Yetkili: ${i.user}` });
  },

  async 'kilit-ac'(i) {
    const ch = i.options.getChannel('kanal') ?? i.channel;
    await setLock(i.guild, ch, false);
    await done(i, { title: '🔓 Kanal açıldı', desc: `${ch} yazmaya açıldı. Yetkili: ${i.user}` });
  },

  async yavasmod(i) {
    const s = i.options.getInteger('saniye');
    await i.channel.setRateLimitPerUser(s);
    await i.reply(s ? `🐢 Yavaş mod: **${s} sn**` : '⚡ Yavaş mod kapatıldı.');
  },
};

/* ───────────────────────── Olaylar ───────────────────────── */
const registerGuild = (g) => g.commands.set(commands).catch((e) => console.error(`[${g.name}] komut hatası:`, e.message));

async function cleanupRooms(g) {
  const cfg = cfgOf(g.id);
  for (const id of Object.keys(cfg.rooms)) {
    const ch = g.channels.cache.get(id);
    if (!ch) delete cfg.rooms[id];
    else if (ch.members.size === 0) { await ch.delete().catch(() => {}); delete cfg.rooms[id]; }
  }
  save();
}

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ ${c.user.tag} aktif`);
  c.user.setActivity('Hidden Developer', { type: ActivityType.Playing });
  for (const g of c.guilds.cache.values()) { await registerGuild(g); await cleanupRooms(g); await g.members.fetch().catch(() => {}); scheduleStats(g); rescheduleGiveaways(g); }
});
client.on(Events.GuildCreate, registerGuild);

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (!i.guild) return;
    if (i.isChatInputCommand()) return await handlers[i.commandName]?.(i);
    if (i.isButton() && i.customId === 'ticket_open') return await openTicket(i);
    if (i.isButton() && i.customId === 'ticket_close') return await closeTicket(i);
    if (i.isButton() && i.customId === 'gw_join') return await joinGiveaway(i);
  } catch (e) {
    console.error(e);
    const msg = '❌ Bir hata oluştu. Bot rolünün diğer rollerden yukarıda olduğundan emin ol.';
    if (i.deferred || i.replied) i.editReply({ content: msg }).catch(() => {});
    else i.reply({ content: msg, flags: E }).catch(() => {});
  }
});

client.on(Events.GuildMemberAdd, async (m) => {
  scheduleStats(m.guild);
  if (m.user.bot) return;
  const cfg = cfgOf(m.guild.id);
  if (cfg.roles.kayitsiz) await m.roles.add(cfg.roles.kayitsiz).catch(() => {});
  const yeni = Date.now() - m.user.createdTimestamp < 7 * 86400000;
  await log(m.guild, 'girisLog', emb('📥 Üye katıldı',
    `${m} (${m.user.username})\n**Hesap:** <t:${Math.floor(m.user.createdTimestamp / 1000)}:R>${yeni ? '\n⚠️ **Yeni hesap! (7 günden genç)**' : ''}`, yeni ? C.warn : C.ok));
  const ch = m.guild.channels.cache.get(cfg.channels.kayitSohbet);
  if (ch) ch.send({
    content: `${m}`,
    embeds: [emb('👋 Rob Run\'a hoş geldin!', 'Kayıt olmak için **Kayıt Bekleme** ses kanalına gir veya burada bir yetkiliyi bekle. Yetkili seni `/kayıtet` ile kayıt edecek.')],
  }).catch(() => {});
});

client.on(Events.GuildMemberRemove, async (m) => {
  scheduleStats(m.guild);
  if (m.user.bot) return;
  const roles = m.roles?.cache.filter((r) => r.id !== m.guild.id).map((r) => r.name).join(', ') || 'Bilinmiyor';
  await log(m.guild, 'girisLog', emb('📤 Üye ayrıldı', `${m.user.username} (${m.id})\n**Rolleri:** ${roles}`, C.err));
});

// Özel ses odaları (Oda Oluştur'a girince oda açılır, boşalınca silinir)
client.on(Events.VoiceStateUpdate, async (o, n) => {
  try {
    const cfg = cfgOf(n.guild.id);
    if (n.channelId && n.channelId === cfg.channels.createVoice) {
      const room = await n.guild.channels.create({
        name: `🔊 ${n.member.displayName}`.slice(0, 90), type: ChannelType.GuildVoice, parent: n.channel.parentId,
      });
      cfg.rooms[room.id] = n.member.id; save();
      await n.member.voice.setChannel(room).catch(async () => {
        await room.delete().catch(() => {}); delete cfg.rooms[room.id]; save();
      });
    }
    if (o.channelId && cfg.rooms[o.channelId] && o.channel && o.channel.members.size === 0) {
      delete cfg.rooms[o.channelId]; save();
      await o.channel.delete().catch(() => {});
    }
  } catch (e) { console.error('Ses hatası:', e.message); }
});

client.login(process.env.DISCORD_TOKEN);
