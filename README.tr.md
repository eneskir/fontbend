# Fontbend

[English](README.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | Türkçe | [简体中文](README.zh.md) | [Русский](README.ru.md) | [Bahasa Indonesia](README.id.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

Tarayıcıda çalışan ücretsiz, açık kaynaklı bir font yapıcı. 500'den fazla açık fonttan birini sürgülerle değiştir, lisansıyla birlikte indir.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-tr-dark.png">
  <img src=".github/pictures/shape-tr-light.png" alt="Fraunces ile yazılmış Pazar Sabahı, Kalınlık sürgüsü fontun kendi sınırını geçmiş">
</picture>

Ya da kendi harflerini nokta nokta veya fırçayla çiz. Yazı fotoğrafındaki bir harfe tıklayınca o harf çizilir.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-tr-dark.png">
  <img src=".github/pictures/draw-tr-light.png" alt="Çiz görünümünde noktalarıyla açılmış a harfi">
</picture>

Ya da işi yapay zekaya bırak. Bilgisayarındaki Claude Code, Codex ya da başka bir yapay zeka uygulamasını bağla, yaptığı değişiklikleri sayfanda izle.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/connect-tr-dark.png">
  <img src=".github/pictures/connect-tr-light.png" alt="Kopyalanacak mesajıyla Yapay zeka bağla penceresi">
</picture>

Bir tabelada beğendiğin bir yazı mı var? Resmini ver, Fontbend en yakın fontları bulsun.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-tr-dark.png">
  <img src=".github/pictures/find-tr-light.png" alt="Harbour yazan bir resim ve ona en yakın fontlar, en başta Oswald">
</picture>

- Her fontta kalınlık, genişlik, eğim, tırnak, yumuşaklık ve harf yüksekliği sürgüleri, fontun kendi sınırlarının da ötesinde
- Kontur, şablon ve gölge gibi efektler, tek ya da iki renkli
- El yazısındaki gibi, tekrar ettikçe değişen harfler
- Yazdırıp doldurduğun ve fotoğrafını çektiğin bir sayfadan kendi el yazının fontu
- Kiril ya da Yunan alfabesi olmayan fonta başka bir fonttan uyarlanmış harfler
- TTF, OTF, WOFF, WOFF2, UFO, Glyphs ve Type 1 dosyalarını açar, dosyaların bilgisayarından çıkmaz
- Eksik harfleri ve düzensiz aralıkları bulup düzelten font kontrolü
- TTF, WOFF2, OTF ve UFO indirme, çiziciler ve lazerler için de tek çizgili font
- İndirmeden önce fontun satılıp satılamayacağını söyler, satılamıyorsa satabileceğin en yakın fontu önerir
- Web siteleri için dillere bölünebilen CSS: İngilizce bir sayfa Inter'in 116 KB'ı yerine 33 KB'ını yükler
- Fontu gösteren bir resim ya da PDF

Site yukarıda sayılan dillerin hepsinde. Türkçe ve İngilizce dışındakiler makine çevirisi, henüz kimse gözden geçirmedi; README'leri de öyle. Düzeltmeleri [çeviri formuyla](../../issues/new?template=2-translation.yml) gönderebilirsin.

Fontbend [fontbend.com](https://fontbend.com) adresinde çalışıyor; Windows için Microsoft Store'da da var.

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## Yapay zeka ajanları ve diğer araçlar için

Bir yapay zeka ya da betik, siteyi açmadan font yapabilir. [fontbend.mjs](https://fontbend.com/fontbend.mjs) Node.js 22 ve üstünde çalışan tek dosyadır, kurulum istemez:

```sh
node fontbend.mjs new liman.json --like narrow
node fontbend.mjs look liman.json --letters Hag
node fontbend.mjs check liman.json
node fontbend.mjs make liman.json
```

`liman.json` fontu yazı olarak tutar: başlanan alfabe ya da açık font ile üstüne çizilen harfler. `look` resmini çıkarır, `check` aksayan yerleri söyler, `make` fontu ve projesini kaydeder. Projeyi fontbend.com'da açıp değiştirebilirsin, `take` değişikliklerini `liman.json` dosyasına yazar. `hand`, yazdırdığın el yazısı sayfasının fotoğraflarını harflere çevirir.

Bir yapay zekanın fontbend.com'da açık olan fontun üzerinde çalışması için Chrome, Edge ya da Brave'de sol alttaki **Yapay zeka bağla** düğmesine bas. Çıkan mesaja tıklayıp kopyala ve bilgisayarındaki Claude Code, Codex ya da başka bir yapay zeka uygulamasına yapıştır. Yaptığı değişiklikler sayfanda hemen görünür, seninkiler de ona ulaşır.

`node fontbend.mjs help` bütün komutları ve harflerin nasıl yazıldığını anlatır. `node fontbend.mjs mcp <klasör>` komutları Model Context Protocol araçları olarak sunar. Bir yapay zeka uygulamasının MCP ayarlarına, dosyanın yolu ve fontların için bir klasörle şöyle eklenir:

```json
{
  "mcpServers": {
    "fontbend": {
      "command": "node",
      "args": ["C:/Araclar/fontbend.mjs", "mcp", "C:/Fontlarim"]
    }
  }
}
```

fontbend.com kökünde `/llms.txt` ve `/catalog.json` dosyalarını da sunar. İkisi de her derlemede depodaki `app/src/catalog.json`, `app/src/own.json` ve `app/src/library.json` dosyalarından üretilir.

- `llms.txt`: Fontbend'in ne olduğu, bu depodaki fontların hangi işe yaradığı, eksenleri ve deneme bağlantıları, ardından diğer fontların kimlikleri.
- `catalog.json`: her font ve eksenleri, `schemaVersion` 1. Alanları [README.md](README.md) dosyasında anlatılıyor (İngilizce).

Ayar bağlantısı uygulamanın adresiyle başlar, ardından `#v=1&f=<font kimliği>` gelir. Varsayılandan oynatılan her eksen için `&<eksen etiketi>=<değer>` eklenir. İsteğe bağlı `&opt=` açılan OpenType özelliklerini virgülle sayar (fontun kendi `ss01`-`ss20`, `cv01`-`cv99`, `zero`, `onum`, `tnum`, `smcp` özellikleri). İsteğe bağlı `&mix=` başka katalog fontlarından alınan harfleri söyler (`<kimlik>.<harfler>`, virgülle, örneğin `fraunces.ag,playfair.R`; katalogdan çıkmış bir fonttan alınan harf fontun kendi harfi olarak kalır). Sonda iki zorunlu parça vardır. `&sub=` kalan karakterleri söyler: `all` (bütün glifler), `western-turkish` (Batı Avrupa ve Türkçe), `western` (Windows-1252'nin çizdikleri, ğ, ı ve ş yok), `basic` (yazdırılabilir ASCII) ya da `text` (yanında `&subt=` ile en çok 200 karakter). `&out=` dosyaları söyler: `ttf`, `woff2`, `otf`, `ufo`, `line` (çizici ve lazer için tek çizgi); birden çoğu virgülle. Eksenin erişimi dışındaki değer ucuna çekilir, fontta olmayan eksen atlanır. Bağlantı fontu bu ayarlarla açar, bir şey indirmez. Diğer ayarlar [README.md](README.md) dosyasında (İngilizce). Örnek: `/#v=1&f=fraunces&wdth=90&wght=820&sub=all&out=ttf,woff2`.

## Bilgisayarında çalıştır

Node.js 22.12 ya da üstü gerekir. Deponun kök klasöründe önce `npm ci --ignore-scripts`, sonra `npm run dev` çalıştır ve yazdığı adresi aç. `npm test` testleri çalıştırır, `npm run build` uygulamayı `dist/` klasörüne yazar.

## Nasıl geliştiriliyor

Fontbend'i Enes Kır tasarlıyor ve her değişikliği onaylıyor. Kodu Claude Code, Codex ve diğer yapay zeka ajanları yazıyor.

## Lisans

- Kod: [MIT Lisansı](LICENSE).
- Fontlar: her font kendi lisansını korur. Lisanslar [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) dosyasında yer alıyor. Sıfırdan çizdiğin font senindir ve satabilirsin. Fontbend ile yapılmış 78 fontu da ([fonts/](fonts/)) olduğu gibi ya da değiştirip satabilirsin: lisansları [MIT No Attribution](fonts/LICENSE). SIL Open Font License'lı bir fonttan yaptığın ya da içine öyle bir fonttan harf aldığın font aynı lisansı taşır ve tek başına satılamaz. Katalogdaki fontların saklı adı yok. Açtığın font dosyası adını saklı tutuyorsa Fontbend senden yeni bir ad ister.
- Fontbend adının ve logosunun kullanımını MIT Lisansı değil, [TRADEMARKS.md](TRADEMARKS.md) belirliyor.

## Katkı

Hata bildirimlerini, çeviri düzeltmelerini ve fikirlerini [issue formlarıyla](https://github.com/eneskir/fontbend/issues/new/choose) gönderebilirsin. Dışarıdan pull request şimdilik kabul edilmiyor. Katkı kuralları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında (İngilizce). Bir güvenlik sorunu bulursan [SECURITY.md](SECURITY.md) dosyasına bak.
