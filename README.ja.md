# Fontbend

[English](README.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Türkçe](README.tr.md) | [简体中文](README.zh.md) | [Русский](README.ru.md) | [Bahasa Indonesia](README.id.md) | 日本語 | [한국어](README.ko.md)

ブラウザで使える、無料でオープンソースのフォント作成ツールです。500以上のオープンフォントから一つ選び、スライダーで変えて、ライセンスと一緒にダウンロードできます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-en-dark.png">
  <img src=".github/pictures/shape-en-light.png" alt="Frauncesで組んだSlow Sunday。太さのスライダーがフォント本来の上限を超えている">
</picture>

点を打って、またはブラシで、自分で描くこともできます。写真の中の文字をクリックすると、その輪郭をなぞります。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-en-dark.png">
  <img src=".github/pictures/draw-en-light.png" alt="「描く」画面で開いた文字aとその点">
</picture>

AIに任せることもできます。パソコンのClaude CodeやCodexなどのAIアプリを接続すると、変更がページにその場で表示されます。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/connect-en-dark.png">
  <img src=".github/pictures/connect-en-light.png" alt="コピーするメッセージが表示された「AIを接続」のウィンドウ">
</picture>

看板で気に入った文字を見つけたら、その画像を渡してください。いちばん近いフォントを探します。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-en-dark.png">
  <img src=".github/pictures/find-en-light.png" alt="Harbourと書かれた画像と近いフォント。一番目はOswald">
</picture>

- どのフォントにも太さ、幅、傾き、セリフ、丸み、文字の高さのスライダーがあり、本来の範囲を超えて動かせます
- アウトライン、ステンシル、影などの効果を1色または2色で
- 手書きのように、繰り返すたびに形が変わる文字
- 用紙を印刷して書き込み、写真を撮れば、自分の手書きがフォントに
- キリル文字やギリシャ文字がないフォントに、別のフォントから合わせて追加
- TTF、OTF、WOFF、WOFF2、UFO、Glyphs、Type 1のファイルを開けます。ファイルがパソコンの外に出ることはありません
- 足りない文字や不ぞろいな間隔を見つけて直すフォントチェック
- TTF、WOFF2、OTF、UFOのほか、プロッターやレーザー用の一本線フォントもダウンロード可能
- 販売できるフォントかどうかをダウンロード前に表示し、できない場合は販売できる近いフォントを提案
- 言語ごとに分けられるウェブサイト用CSS。英語のページなら、Interの116 KBではなく33 KBだけを読み込みます
- フォントを見せる画像やPDF

サイトは上に並ぶすべての言語に対応しています。英語とトルコ語以外は、READMEも含めて、まだ誰も確認していない機械翻訳です。修正は[翻訳フォーム](../../issues/new?template=2-translation.yml)からお寄せください。

Fontbendは[fontbend.com](https://fontbend.com)で使えます。Windows版はMicrosoft Storeにあります。

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## コマンドライン、MCP、開発

サイトを開かずにAIやスクリプトでフォントを作る方法、リンクの形式、`catalog.json`、自分のパソコンでの動かし方は[英語のREADME](README.md#for-ai-agents-and-other-tools)にあります。

## ライセンス

- コード：[MITライセンス](LICENSE)。
- ゼロから描いたフォントはあなたのもので、販売もできます。[Fontbendで作られたフォント](fonts/)も、そのままでも変更しても販売できます。
- SIL Open Font Licenseのフォントから作ったフォントは同じライセンスのままで、単体では販売できません。1文字だけ取り入れた場合も同じです。
- Fontbendの名前とロゴはMITライセンスの対象外です：[TRADEMARKS.md](TRADEMARKS.md)。
