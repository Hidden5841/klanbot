# Rob Run Discord Botu

## Kurulum

1. **Bot oluştur:** https://discord.com/developers/applications → New Application → Bot sekmesi → Token'ı kopyala.
2. **Intent aç:** Bot sekmesinde **SERVER MEMBERS INTENT** seçeneğini aç (zorunlu).
3. **Sunucuya ekle:** OAuth2 → URL Generator → scope: `bot` + `applications.commands`, yetki: `Administrator`.
4. **Bot rolünü yukarı çek:** Sunucu Ayarları → Roller → botun rolünü en üste sürükle. (Bot kendi rolünün altındaki rolleri yönetebilir.)
5. Proje klasöründe `.env` dosyası oluştur (aşağıdaki örnek) ve çalıştır:

```
DISCORD_TOKEN=buraya_bot_tokeni
```

```bash
npm install
npm start
```

6. Discord'da yönetici olarak **`/kurulum`** yaz. Roller, kategoriler, kanallar, ticket paneli ve log kanalları otomatik oluşur.
   Tekrar çalıştırırsan var olanları atlar, sadece eksikleri oluşturur.

> Not: `/kurulum` sonrası kendine **👑 Lider** rolünü ver. Daha önce eski sürümü kurduysan eski rolleri (Kurucu, Moderatör vb.) elle sil ve `data.json` dosyasını sil.

## Roller
👑 Lider · 🛡️ Yetkili · 🔥 Ekip · ❔ Kayıtsız

## Oluşan Kategoriler
- 📝 KAYIT (sadece kayıtsızlar ve Lider/Yetkili görür) — kayıt kurallarını bot yazar
- 📢 BİLGİ (kuralları bot yazar) · 💬 SOHBET · 🔊 SES KANALLARI · 🎫 DESTEK (Klan Destek paneli)
- 📂 TICKETLAR (sadece Lider/Yetkili)
- 📊 LOGLAR (mod-log, kayıt-log, ticket-log — sadece Lider/Yetkili)

> Eski sürümden kalan "ROB RUN EKİP" ve "YETKİLİ" kategorileri `/kurulum` çalışınca otomatik silinir, log kanalları LOGLAR kategorisine taşınır.

## Komutlar

| Grup | Komut |
|---|---|
| Kurulum | `/kurulum [tip]` |
| Kayıt | `/kayıtet @kişi` |
| Ticket | `/ticket-panel`, `/ticket-ekle` + butonlar |
| Ses | `/oda isim`, `/oda limit`, `/oda kilit`, `/oda ac` |
| Moderasyon | `/ban`, `/unban`, `/kick`, `/sustur`, `/susturma-kaldir`, `/temizle`, `/uyar`, `/uyarilar`, `/uyari-temizle`, `/kilitle`, `/kilit-ac`, `/yavasmod` |

## Nasıl Çalışır?
- **Kayıt:** Sunucuya giren herkes otomatik **Kayıtsız** rolü alır ve sadece KAYIT kategorisini görür. Lider/Yetkili `/kayıtet @kişi` yazınca Kayıtsız rolü alınır, **Ekip** rolü otomatik verilir.
- **Özel ses odası:** "➕ Oda Oluştur" kanalına girince kişiye özel oda açılır, boşalınca silinir.
- **Ticket:** Butona basan kişiye özel kanal açılır; kapatılırken yazışma dökümü `ticket-log` kanalına .txt olarak gönderilir.
- **Uyarı:** 3 uyarıda otomatik 1 saat susturma.
- Veriler `data.json` dosyasında tutulur.
