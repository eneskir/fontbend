# Fontbend

[English](README.md) | Türkçe

Tarayıcıda çalışan ücretsiz, açık kaynaklı bir font yapıcı. Yaklaşık 450 açık fonttan birini seç, sürgülerle biçim ver, hangi dilleri desteklediğine bak ve lisansıyla birlikte indir. Sürgüler fontun kalınlığını, genişliğini ve eğimini değiştirir, levha tırnak ekler ya da tırnaklı bir fontun tırnaklarını gövdesine katlar ve köşelerini yuvarlar.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-tr-dark.png">
  <img src=".github/pictures/shape-tr-light.png" alt="Fraunces ile yazılmış Pazar Sabahı, Kalınlık sürgüsü fontun kendi sınırını geçmiş">
</picture>

Çiz görünümünde her harfi nokta nokta değiştirir ya da kalemle, fırçayla sıfırdan bir alfabe çizersin. Harfin altına bir eskiz ya da yazı fotoğrafı koyup içindeki harfe tıklayınca o harf çizilir. Bütün alfabeyi sekiz sürgüyle de yapabilirsin.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-tr-dark.png">
  <img src=".github/pictures/draw-tr-light.png" alt="Çiz görünümünde noktalarıyla açılmış a harfi">
</picture>

Efektler her harfi kontur olarak çizer, gölge üstüne oturtur ya da dilimlere ayırır; tek renkli ya da iki renkli olabilirler. Harfler tekrar ettikçe biçim değiştirebilir; örneğin "elli"deki iki l, el yazısındaki gibi birbirinden farklı olur. Eş genişlikli bir font `->` ve `!=` gibi kod işaretlerini birleştirebilir, terminalin çerçeve ve bloklarını da alır. Kiril ya da Yunan alfabesi olmayan bir fonta bu alfabeler eklenebilir: eksik harfler katalogdaki başka bir fonttan gelir, fontun boyuna, kalınlığına ve genişliğine uydurulur.

Kendi dosyalarını da açar: TTF, OTF, WOFF ve WOFF2 fontlar, UFO ve Glyphs kaynakları, eski PostScript Type 1 fontlar, içinde font olan zip dosyaları. Dosyaların bilgisayarından çıkmaz. Tek kalınlığı olan bir font da en inceden en kalına giden bir Kalınlık sürgüsü alır. Font kontrolü, kullanırken ortaya çıkan kusurları bulup düzeltir: eksik harfler, harf çifti aralığının olmaması, düğmede aşağıda duran yazı. Eksik aksanlı harfleri fontun kendi harflerinden kurar. Fontbend bir fontta göze batan harf çiftlerini de, örneğin fazla açık kalmış bir LW'yi, bulup düzeltir. İndirdiğin her fontta, küçük yazının Windows'ta net görünmesini sağlayan talimatlar vardır.

Bir tabelada ya da logoda beğendiğin bir yazı mı var? Resmini ver, ne yazdığını söyle. Fontbend 333 fontu arasından en yakınlarını bulur, sürgülerini de ona göre ayarlar.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-tr-dark.png">
  <img src=".github/pictures/find-tr-light.png" alt="Harbour yazan bir resim ve ona en yakın fontlar, en başta Oswald">
</picture>

Web sitesi için indirilen zip'te fontun yanında CSS ve bir deneme sayfası da var. Font dillere bölünebilir: o zaman İngilizce bir sayfa Inter'in 116 KB'ı yerine 33 KB'ını yükler. Font yüklenirken sayfada genişliği ve yüksekliği ona göre ayarlanmış bir sistem fontu görünür, yani yazı yerinden oynamaz.

Çizici, lazer ve kesim makineleri harfin kenarını dolaşır, yazı içi boş çıkar. Onlar için tek çizgili font da indirilir: her kol, ortasından geçen tek bir çizgi olur (TTF ve SVG font).

Aynı pencereden paylaşım için resim (PNG ya da SVG) ve fontu müşteriye ya da matbaaya gösteren bir PDF de alınır: yazdığın metin 96 puntodan 6 puntoya, akan metin, öteki kalınlıklar ve karakter tablosu.

Arayüz Türkçe ve İngilizce. Almanca, İspanyolca, Fransızca, Endonezce, Portekizce ve Rusça makine çevirisi, henüz kimse gözden geçirmedi. Düzeltmeleri [çeviri formuyla](https://github.com/eneskir/fontbend/issues/new?template=2-translation.yml) gönderebilirsin.

Fontbend [fontbend.com](https://fontbend.com) adresinde çalışıyor; Windows için Microsoft Store'da da var.

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## Yapay zekâ ajanları ve diğer araçlar için

Bir yapay zekâ ya da betik, siteyi açmadan font yapabilir. [fontbend.mjs](https://fontbend.com/fontbend.mjs) Node.js 22 ve üstünde çalışan tek dosyadır, kurulum istemez:

```sh
node fontbend.mjs new liman.json --like narrow
node fontbend.mjs look liman.json --letters Hag
node fontbend.mjs check liman.json
node fontbend.mjs make liman.json
```

`liman.json` fontun kaynağıdır. Sekiz sayıyla kurulan bir alfabeden ya da açık bir fonttan başlar. Yapay zekâ kendi harflerini aynı dosyada, birkaç satır yazıyla bunun üstüne çizer. `look` fontun resmini çıkarır, `check` aksayan yerleri sayılarla söyler, `make` fontu ve Fontbend projesini kaydeder. Projeyi fontbend.com'da açıp noktaları sürükleyebilir ve kaydedebilirsin. `take` bu değişiklikleri `liman.json` dosyasına geri alır ve listeler.

`node fontbend.mjs help` bütün komutları ve harflerin nasıl yazıldığını anlatır. `node fontbend.mjs mcp <klasör>` aynı komutları Model Context Protocol araçları olarak sunar.

fontbend.com kökünde `/llms.txt` ve `/catalog.json` dosyalarını da sunar. İkisi de her derlemede depodaki `app/src/catalog.json` ile `app/src/library.json`'dan üretilir.

- `llms.txt`: Fontbend'in ne olduğu, her fontun hangi işe yaradığı, eksenleri ve denemek için bir ayar bağlantısı.
- `catalog.json`: her font ve eksenleri, `schemaVersion` 1. Alanları [README.md](README.md) dosyasında anlatılıyor (İngilizce).

Ayar bağlantısı uygulamanın adresiyle başlar, ardından `#v=1&f=<font kimliği>` gelir. Varsayılandan oynatılan her eksen için `&<eksen etiketi>=<değer>` eklenir. İsteğe bağlı `&opt=` açılan harf seçeneklerini virgülle sayar (fontun kendi `ss01`-`ss20`, `cv01`-`cv99`, `zero`, `onum`, `tnum` özellikleri). İsteğe bağlı `&mix=` başka katalog fontlarından alınan harfleri söyler (`<kimlik>.<harfler>`, virgülle, örneğin `fraunces.ag,playfair.R`; katalogdan çıkmış bir fonttan alınan harf fontun kendi harfi olarak kalır). Sonda iki zorunlu parça vardır. `&sub=` kalan karakterleri söyler: `all` (bütün glifler), `western` (Windows-1252'nin çizdikleri) ya da `basic` (yazdırılabilir ASCII). `&out=` dosyaları söyler: `ttf`, `woff2`, `otf`, `ufo`, `line` (çizici ve lazer için tek çizgi); birden çoğu virgülle. Eksenin erişimi dışındaki değer ucuna çekilir, fontta olmayan eksen atlanır. Bağlantı fontu bu ayarlarla açar, bir şey indirmez. Örnek: `/#v=1&f=fraunces&wdth=90&wght=820&sub=all&out=ttf,woff2`.

## Bilgisayarında çalıştır

Node.js 22.12 ya da üstü gerekir. Deponun kök klasöründe önce `npm ci --ignore-scripts`, sonra `npm run dev` çalıştır ve yazdığı adresi aç. `npm test` testleri çalıştırır, `npm run build` uygulamayı `dist/` klasörüne yazar.

## Nasıl geliştiriliyor

Fontbend'i Enes Kır tasarlıyor ve her değişikliği onaylıyor. Kodu Claude Code yazıyor.

## Lisans

- Kod: [MIT Lisansı](LICENSE).
- Fontlar: her font kendi lisansını korur. Lisanslar [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) dosyasında yer alıyor. SIL Open Font License'lı bir fonttan yaptığın yeni font da aynı lisansı taşır. Katalogdaki fontların saklı adı yok. Açtığın font dosyası adını saklı tutuyorsa Fontbend senden yeni bir ad ister.
- Fontbend adının ve logosunun kullanımını MIT Lisansı değil, [TRADEMARKS.md](TRADEMARKS.md) belirliyor.

## Katkı

Hata bildirimlerini, çeviri düzeltmelerini ve fikirlerini [issue formlarıyla](https://github.com/eneskir/fontbend/issues/new/choose) gönderebilirsin. Dışarıdan pull request şimdilik kabul edilmiyor. Katkı kuralları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında (İngilizce). Bir güvenlik sorunu bulursan [SECURITY.md](SECURITY.md) dosyasına bak.
