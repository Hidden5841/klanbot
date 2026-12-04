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
  AttachmentBuilder, ActivityType,
} = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, entersState, VoiceConnectionStatus } = require('@discordjs/voice');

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
  for (const k of ['roles', 'channels', 'warns', 'rooms', 'stats']) db[id][k] ??= {};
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
    { name: '📊 ━ LOGLAR', allow: staff, adopt: true, channels: [
      { type: 'text', name: '🔨・mod-log', key: 'modLog' },
      { type: 'text', name: '📝・kayıt-log', key: 'kayitLog' },
      { type: 'text', name: '🎫・ticket-log', key: 'ticketLog' },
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
      let ch = guild.channels.cache.find((c) => c.parentId === category.id && c.type === type && c.name === wanted);
      let isNew = false;
      if (!ch && cat.adopt) {
        ch = guild.channels.cache.find((c) => c.type === type && c.name === wanted && legacyCats.has(c.parentId));
        if (ch) await ch.setParent(category.id, { lockPermissions: true });
      }
      if (!ch) {
        ch = await guild.channels.create({ name: def.name, type, parent: category.id, userLimit: def.limit });
        isNew = true; created++;
        for (const k of def.lock ?? []) await ch.permissionOverwrites.edit(R[k], { SendMessages: false });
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
    .addSubcommand((s) => s.setName('ac').setDescription('Oda kilidini aç')),

  S('ses-sabitle', 'Botu seçtiğin ses kanalına sabitler (7/24 kalır)').setDefaultMemberPermissions(P.Administrator)
    .addChannelOption((o) => o.setName('kanal').setDescription('Ses kanalı').addChannelTypes(ChannelType.GuildVoice).setRequired(true)),
  S('ses-birak', 'Botu ses kanalından çıkarır').setDefaultMemberPermissions(P.Administrator),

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

  async 'ses-sabitle'(i) {
    const ch = i.options.getChannel('kanal');
    if (!ch.permissionsFor(i.guild.members.me).has([P.ViewChannel, P.Connect]))
      return fail(i, 'Botun bu kanalı görme veya girme yetkisi yok.');
    await i.deferReply({ flags: E });
    cfgOf(i.guild.id).stayVoice = ch.id; save();
    await joinStay(i.guild);
    await i.editReply(`✅ Bot ${ch} kanalına sabitlendi. Kanaldan atılsa veya yeniden başlasa bile geri girer.`);
  },

  async 'ses-birak'(i) {
    delete cfgOf(i.guild.id).stayVoice; save();
    getVoiceConnection(i.guild.id)?.destroy();
    await i.reply({ content: '✅ Bot ses kanalından çıkarıldı.', flags: E });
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

/* ───────────────────────── 7/24 Ses Kanalı ───────────────────────── */
async function joinStay(guild) {
  const id = cfgOf(guild.id).stayVoice;
  const ch = id && guild.channels.cache.get(id);
  if (!ch) return;
  getVoiceConnection(guild.id)?.destroy();

  const conn = joinVoiceChannel({
    channelId: ch.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true, selfMute: true,
  });
  conn.on('error', (e) => console.error('Ses bağlantı hatası:', e.message));

  // Kanaldan atılırsa / bağlantı koparsa otomatik geri girer
  conn.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(conn, VoiceConnectionStatus.Signalling, 5000),
        entersState(conn, VoiceConnectionStatus.Connecting, 5000),
      ]);
    } catch {
      if (conn.state.status !== VoiceConnectionStatus.Destroyed) conn.destroy();
      if (cfgOf(guild.id).stayVoice) setTimeout(() => joinStay(guild), 5000);
    }
  });

  try {
    await entersState(conn, VoiceConnectionStatus.Ready, 30000);
    console.log(`🔊 Ses kanalına girdi: ${guild.name} / ${ch.name}`);
  } catch {
    console.error(`Ses kanalına bağlanılamadı (${ch.name}), 15 sn sonra tekrar denenecek.`);
    if (conn.state.status !== VoiceConnectionStatus.Destroyed) conn.destroy();
    if (cfgOf(guild.id).stayVoice) setTimeout(() => joinStay(guild), 15000);
  }
}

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
  for (const g of c.guilds.cache.values()) { await registerGuild(g); await cleanupRooms(g); joinStay(g); }
});
client.on(Events.GuildCreate, registerGuild);

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (!i.guild) return;
    if (i.isChatInputCommand()) return await handlers[i.commandName]?.(i);
    if (i.isButton() && i.customId === 'ticket_open') return await openTicket(i);
    if (i.isButton() && i.customId === 'ticket_close') return await closeTicket(i);
  } catch (e) {
    console.error(e);
    const msg = '❌ Bir hata oluştu. Bot rolünün diğer rollerden yukarıda olduğundan emin ol.';
    if (i.deferred || i.replied) i.editReply({ content: msg }).catch(() => {});
    else i.reply({ content: msg, flags: E }).catch(() => {});
  }
});

client.on(Events.GuildMemberAdd, async (m) => {
  if (m.user.bot) return;
  const cfg = cfgOf(m.guild.id);
  if (cfg.roles.kayitsiz) await m.roles.add(cfg.roles.kayitsiz).catch(() => {});
  const ch = m.guild.channels.cache.get(cfg.channels.kayitSohbet);
  if (ch) ch.send({
    content: `${m}`,
    embeds: [emb('👋 Rob Run\'a hoş geldin!', 'Kayıt olmak için **Kayıt Bekleme** ses kanalına gir veya burada bir yetkiliyi bekle. Yetkili seni `/kayıtet` ile kayıt edecek.')],
  }).catch(() => {});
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
