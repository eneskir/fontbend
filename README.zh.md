# Fontbend

[English](README.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [Türkçe](README.tr.md) | 简体中文 | [Русский](README.ru.md) | [Bahasa Indonesia](README.id.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

在浏览器中运行的免费开源字体制作工具。用滑块修改 500 多款开源字体中的任意一款，并连同许可证一起下载。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/shape-en-dark.png">
  <img src=".github/pictures/shape-en-light.png" alt="用 Fraunces 排出的 Slow Sunday，字重滑块已超出字体自身的上限">
</picture>

也可以自己画，逐点绘制或使用画笔。点击照片里的一个字母，Fontbend 就会把它描出来。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/draw-en-dark.png">
  <img src=".github/pictures/draw-en-light.png" alt="在绘制视图中打开的字母 a 及其控制点">
</picture>

也可以交给 AI。连接电脑上的 Claude Code、Codex 或其他 AI 应用，在页面上看着它修改。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/connect-en-dark.png">
  <img src=".github/pictures/connect-en-light.png" alt="“连接 AI”窗口和要复制的消息">
</picture>

在招牌上看到喜欢的字？把图片交给 Fontbend，它会找出最接近的字体。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/pictures/find-en-dark.png">
  <img src=".github/pictures/find-en-light.png" alt="写有 Harbour 的图片和最接近的字体，第一个是 Oswald">
</picture>

- 每款字体都有字重、宽度、倾斜、衬线、柔和度和字母高度滑块，可超出字体自身的范围
- 描边、镂空字、阴影等效果，可用一种或两种颜色
- 重复出现时会变化的字母，就像手写一样
- 把你的手写变成字体：打印表格、填写、拍照
- 为没有西里尔字母或希腊字母的字体补上，取自另一款字体并调整匹配
- 可打开 TTF、OTF、WOFF、WOFF2、UFO、Glyphs 和 Type 1 文件，文件不会离开你的电脑
- 字体检查会找出缺少的字母和不均匀的间距并修正
- 可下载 TTF、WOFF2、OTF、UFO，以及供绘图仪和激光机使用的单线字体
- 下载前会说明这款字体能不能出售，不能时会推荐最接近的可售字体
- 网站用的 CSS 可按语言拆分：英文页面只加载 Inter 的 33 KB，而不是 116 KB
- 展示字体的图片或 PDF

网站支持上面列出的所有语言。除英语和土耳其语外，其余均为机器翻译，尚未经人校对，对应的 README 也是如此。欢迎通过[翻译表单](../../issues/new?template=2-translation.yml)提交修正。

Fontbend 的网址是 [fontbend.com](https://fontbend.com)，Windows 用户也可以在 Microsoft Store 获取。

[![Download from the Microsoft Store](https://get.microsoft.com/images/en-us%20dark.svg)](https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full)

## 命令行、MCP 与开发

[英文 README](README.md#for-ai-agents-and-other-tools) 介绍了 AI 或脚本如何不打开网站就制作字体、链接格式、`catalog.json`，以及如何在自己的电脑上运行 Fontbend。

## 许可证

- 代码：[MIT 许可证](LICENSE)。
- 你从零画出的字体归你所有，可以出售。[用 Fontbend 制作的字体](fonts/)也可以出售，原样或修改后都行。
- 由 SIL Open Font License 字体修改而来的字体仍沿用该许可证，不能单独出售。只取用其中一个字形也是如此。
- Fontbend 的名称和标志不在 MIT 许可证范围内：[TRADEMARKS.md](TRADEMARKS.md)。
