<div align="center">
  <h1>AtrisShare</h1>
  <p><strong>AI destekli YouTube Video ve Shorts Stüdyosu — yerel öncelikli, açık kaynaklı ve kontrol sende.</strong></p>
  <p>
    <a href="README.md">English</a> ·
    <a href="README.tr.md"><strong>Türkçe</strong></a> ·
    <a href="https://atrishub.com">AtrisHub</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/sürüm-v2-rose" alt="AtrisShare v2" />
    <img src="https://img.shields.io/badge/masaüstü-Tauri%202-24C8DB" alt="Tauri 2" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GNU General Public License v3.0" /></a>
  </p>
</div>

## Genel Bakış

**AtrisShare v2**, AI destekli **YouTube Video ve Shorts** üretimi için geliştirilmiş, açık kaynaklı (GPL-3.0), yerel öncelikli bir **Tauri 2** masaüstü uygulamasıdır. Birden fazla YouTube kanalını ve yerel çalışma alanını ayrı alanlarda yönetin, videoları içe aktarın, orijinali bozmadan `v1 / v2 / v3` versiyonlarıyla kurgulayın, sağ üstten AI motoru ve modelini anında değiştirin, canlı önizleme ile başlık/kapak/etiket paketini hazırlayın ve işleri paralel **Akıllı İş Kuyruğu** üzerinden yürütün.

- **Çoklu YouTube Kanal Merkezi** — Bağlı YouTube OAuth kanallarını veya çevrimdışı yerel alanları ayrı çalışma alanlarında yönetin; izin rozetlerini (Okuma / Analitik / Yükleme / Kapak) ve çalışma klasörünü tek ekrandan takip edin.
- **Tam Ekran Stüdyo Çalışma Alanı** — 4 adımlı akış (**1. Medya → 2. Stüdyo & Timeline → 3. Başlık & Kapak → 4. Yayınla**), 16:9 ve 9:16 Shorts önizleme, timeline kesitleri, MP4 render alma ve tam **Koyu / Açık** tema desteği.
- **Orijinali Bozmayan Video & Shorts Versiyonlama** — Hızlı düzenleme etiketleri (Daha Sıkı Kanca, Hızlı Tempo, Altyazı Vurgusu, Ses Dengele, 9:16 Odakla), oynatma anını işaretleme ve `v1 / v2 / v3` versiyon geçmişi arasında anında geçiş.
- **Sağ Üst AI Motor & Model Seçici** — Tüm ekranlarda anında uygulanan AI seçimi: **Otomatik**, **Yerel Motor**, **AGY CLI**, **Codex CLI** ve **OpenCode CLI**.
- **YouTube Paketi ve Akıllı Paralel Kuyruk** — SEO başlık, açıklama, etiketler, Shorts işareti, görünürlük ve thumbnail düzenlemesiyle canlı YouTube önizlemesi. Ağır FFmpeg render ve AI kurgu işleri, eşzamanlı slot sayısı (`1–4`) ayarlanabilen **Akıllı İş Kuyruğu** üzerinde çalışır.
- **Türkçe / İngilizce ve İnsan Onaylı Yayın** — Tam **TR / EN** arayüz. YouTube OAuth/PKCE ve yayınlama işlemleri açık insan onayıyla ve yerel kimlik kasasıyla (Windows DPAPI) yürütülür.

## Ekran Görüntüleri

### Çoklu YouTube Kanal Merkezi
Bağlı kanalları ve yerel çalışma alanlarını ayrı alanlarda yönetin, doğrudan tam ekran stüdyoya girin.

![AtrisShare v2 Çoklu Kanal Merkezi (Koyu Tema)](docs/screenshots/channel-hub-dark.png)

### Kanal Taslakları ve Çalışma Alanı
Düzenleme veya paketleme öncesinde her kanala ait video ve Shorts taslaklarını görüntüleyin.

![AtrisShare v2 Kanal Taslakları (Koyu Tema)](docs/screenshots/channel-drafts-dark.png)

### Tam Ekran Stüdyo Çalışma Alanı (Koyu ve Açık Tema)
Timeline üzerinde kesitler oluşturun, 16:9 / 9:16 Shorts kadrajı değiştirin, AI kurgu önerileri alın ve MP4 çıktısı üretin — koyu ve açık temada tam uyum.

| Koyu Tema | Açık Tema |
| :---: | :---: |
| ![Stüdyo Çalışma Alanı Koyu](docs/screenshots/studio-workbench-dark.png) | ![Stüdyo Çalışma Alanı Açık](docs/screenshots/studio-workbench-light.png) |

### Video ve Shorts Versiyonlama (`v1 / v2 / v3`)
Hızlı düzenleme çipleri, zaman damgası işaretleme ve versiyon geçmişi ile farklı kurgu sürümleri arasında anında geçiş yapın.

![Stüdyo Versiyonlama v1 v2 v3](docs/screenshots/studio-revisions-dark.png)

### Sağ Üst AI Motor & Model Seçici
Üst menüdeki seçiciden aktif AI motorunu (`Otomatik`, `Yerel Motor`, `AGY CLI`, `Codex CLI`, `OpenCode CLI`) ve modeli tüm ekranlar için anında değiştirin.

![AI Motor ve Model Seçici](docs/screenshots/ai-selector-dark.png)

### YouTube Paketi ve Akıllı Paralel Kuyruk
Canlı YouTube önizlemesi eşliğinde başlık, açıklama, etiket, thumbnail ve görünürlük ayarlarını düzenlerken paralel render ve AI işlerini Akıllı İş Kuyruğu çekmecesinden izleyin.

![YouTube Paketi ve Akıllı Kuyruk](docs/screenshots/package-queue-dark.png)

## Başlangıç

### Gereksinimler

- **Node.js 22 LTS** ([`.nvmrc`](.nvmrc)) ve **npm 10+**
- Native masaüstü derlemesi için (`tauri:dev` / `tauri:build`): **Rust stable**, Tauri 2 platform gereksinimleri ve Windows'ta **WebView2** + **Microsoft C++ Build Tools**.
- Medya araçları (**FFmpeg / FFprobe**), sistemde `PATH` üzerinde varsa yeniden kullanılır; yoksa Windows/Linux x64 üzerinde SHA-256 doğrulamasıyla çalışma veri klasörüne otomatik hazırlanır.

### Komutlar

```bash
npm install                          # Bağımlılıkları yükle
npm run dev                          # Tarayıcı geliştirme sunucusu (http://127.0.0.1:1438)
npm run tauri:dev                    # Native Tauri 2 masaüstü uygulamasını başlat
npm run typecheck                    # Kök ve masaüstü için TypeScript kontrolü
npm run build                        # Core servisler ve masaüstü arayüz derlemesi
node --test tests/v2-studio.test.mjs # AtrisShare v2 Stüdyo testlerini çalıştır
```

## Proje Yapısı

```text
apps/
  desktop/
    src/views/              ChannelHubView, ChannelDraftsView, StudioView
    src/components/         Topbar, AiSelectorPopover, QueueDrawer, SettingsDrawer, Modals
    src/styles/             Tasarım tokenları ve Koyu/Açık temalar
    src-tauri/              Tauri 2 native kabuğu, ikonlar ve medya içe aktarma komutları
  preview-cli/              Özellik/durum manifestosu
services/
  local-api/src/v2/         v2 rotaları, veri katmanı, çalışma alanı, AI motoru, kuyruk ve YouTube merkezi
  mcp-server/               Kapsamlı stdio MCP sunucusu
packages/
  domain/                   Ortak sözleşmeler ve şemalar
  media-engine/             Yönetilen FFmpeg/FFprobe, proxy, dışa aktarma ve transkripsiyon
  ai-bridge/                İzole AI CLI köprüsü
  storage/                  SQLite depoları ve DPAPI kimlik kasası
tests/
  v2-studio.test.mjs        AtrisShare v2 Stüdyo test paketi
docs/
  screenshots/              Doğrulanmış Playwright arayüz ekran görüntüleri
```

## Belgeler ve Bağlantılar

- [Mimari ve güven sınırları](docs/ARCHITECTURE.md)
- [YouTube OAuth ve yayın rehberi](docs/YOUTUBE.md)
- [Yerel çalışma alanı ve API](docs/LOCAL-WORKSPACE.md)
- [Paketleme ve manuel GitHub release](docs/PACKAGING.md)
- [Otomatik güncellemeler](docs/UPDATES.md)
- [Yol haritası](docs/ROADMAP.md)
- [Katkı rehberi](CONTRIBUTING.md)
- [Güvenlik politikası](SECURITY.md)
- [Değişiklik günlüğü](CHANGELOG.md)

## Atris Ekosistemi

Diğer Atris uygulamalarını **[atrishub.com](https://atrishub.com)** adresinde keşfedebilirsiniz.
AtrisShare bağımsız ve açık kaynaklı bir depodur; yerel olarak çalıştırmak için AtrisHub hesabı gerekmez.

## Lisans

[GNU General Public License v3.0 (GPL-3.0)](LICENSE) ile lisanslanmıştır. Üçüncü taraf bildirimleri için [NOTICE](NOTICE) dosyasına bakın.
Üçüncü taraf AI CLI araçları, platform API'leri, medya varlıkları ve paketlenen çalışma zamanı bağımlılıkları kendi lisans ve koşullarına tabidir.
