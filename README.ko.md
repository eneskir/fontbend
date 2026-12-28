# Fontbend

[English](README.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Türkçe](README.tr.md) | [简体中文](README.zh.md) | [Русский](README.ru.md) | [Bahasa Indonesia](README.id.md) | [日本語](README.ja.md) | 한국어

브라우저에서 쓰는 무료 오픈 소스 글꼴 제작 도구입니다. 500개가 넘는 오픈 글꼴 중 하나를 슬라이더로 바꾸고 라이선스와 함께 내려받으세요.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-en-dark.png">
  <img src=".github/pictures/shape-en-light.png" alt="Fraunces로 쓴 Slow Sunday, 굵기 슬라이더가 글꼴 자체의 한계를 넘은 모습">
</picture>

점을 찍거나 브러시로 직접 그릴 수도 있습니다. 글씨 사진에서 글자를 클릭하면 그 글자를 따라 그려 줍니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-en-dark.png">
  <img src=".github/pictures/draw-en-light.png" alt="그리기 화면에 점과 함께 열린 글자 a">
</picture>

AI에게 맡길 수도 있습니다. 컴퓨터의 Claude Code, Codex 같은 AI 앱을 연결하면 바뀌는 모습이 페이지에 바로 보입니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/connect-en-dark.png">
  <img src=".github/pictures/connect-en-light.png" alt="복사할 메시지가 있는 AI 연결 창">
</picture>

간판에서 마음에 드는 글씨를 봤나요? 사진을 주면 Fontbend가 가장 비슷한 글꼴을 찾아 줍니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-en-dark.png">
  <img src=".github/pictures/find-en-light.png" alt="Harbour라고 쓰인 이미지와 가장 비슷한 글꼴, 첫 번째는 Oswald">
</picture>

- 모든 글꼴에서 굵기, 너비, 기울기, 세리프, 부드러움, 글자 높이를 슬라이더로 조절하고 글꼴 자체의 한계도 넘을 수 있습니다
- 외곽선, 스텐실, 그림자 같은 효과를 한두 가지 색으로
- 손글씨처럼 반복될 때마다 달라지는 글자
- 종이를 인쇄해 채우고 사진을 찍으면 내 손글씨가 글꼴로
- 키릴 문자나 그리스 문자가 없는 글꼴에 다른 글꼴의 글자를 맞춰 추가
- TTF, OTF, WOFF, WOFF2, UFO, Glyphs, Type 1 파일을 열며 파일은 컴퓨터 밖으로 나가지 않습니다
- 빠진 글자와 고르지 않은 간격을 찾아 고치는 글꼴 검사
- TTF, WOFF2, OTF, UFO와 플로터·레이저용 한 줄 글꼴 내려받기
- 내려받기 전에 팔 수 있는 글꼴인지 알려 주고, 아니면 팔 수 있는 가장 비슷한 글꼴을 추천
- 언어별로 나눈 웹사이트용 CSS: 영어 페이지는 Inter의 116 KB 대신 33 KB만 불러옵니다
- 글꼴을 보여 주는 이미지나 PDF

사이트는 위에 나열된 모든 언어로 제공됩니다. 영어와 튀르키예어를 뺀 나머지는 README까지 아직 아무도 확인하지 않은 기계 번역입니다. [번역 양식](../../issues/new?template=2-translation.yml)으로 고칠 점을 보내 주세요.

Fontbend는 [fontbend.com](https://fontbend.com)에서 쓸 수 있고, Windows용은 Microsoft Store에도 있습니다.

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## 명령줄, MCP, 개발

사이트를 열지 않고 AI나 스크립트로 글꼴을 만드는 방법, 링크 형식, `catalog.json`, 내 컴퓨터에서 실행하는 방법은 [영어 README](README.md#for-ai-agents-and-other-tools)에 있습니다.

## 라이선스

- 코드: [MIT 라이선스](LICENSE).
- 처음부터 직접 그린 글꼴은 내 것이며 팔 수 있습니다. [Fontbend로 만든 글꼴](fonts/)도 그대로 또는 바꿔서 팔 수 있습니다.
- SIL Open Font License 글꼴로 만든 글꼴은 같은 라이선스를 따르며 단독으로 팔 수 없습니다. 그런 글꼴에서 한 글자만 가져와도 마찬가지입니다.
- Fontbend 이름과 로고는 MIT 라이선스에 포함되지 않습니다: [TRADEMARKS.md](TRADEMARKS.md).
