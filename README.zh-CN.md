# PixelMatter 像素质感

[English](README.md) · [繁體中文](README.zh-TW.md) · 简体中文 · [日本語](README.ja.md) · [한국어](README.ko.md)

用说的，或给一张参考图，让 AI 画出**能继续编辑**的像素素材。每个部位的质感是一颗可以细调的“材质球”，也能拖动零件、逐格手修。Claude Code、Codex、Gemini CLI、Cursor、GitHub Copilot、claude.ai 都能用。

![编辑器：左边成品库、中间成品、右边材质球](assets/studio-zh.png)

## 安装

最简单：把这句话粘贴给你的 AI。

```text
请安装这个技能：https://github.com/CodingCatz/PixelMatter （技能在 skills/pixel-matter）
```

或自己运行命令。

**Claude Code**

```bash
claude plugin marketplace add CodingCatz/PixelMatter
claude plugin install pixel-matter@pixel-matter
```

**Codex**

```bash
codex plugin marketplace add CodingCatz/PixelMatter
codex plugin add pixel-matter@pixel-matter
```

**Gemini CLI**

```bash
gemini skills install https://github.com/CodingCatz/PixelMatter.git --path skills/pixel-matter
```

**Cursor、GitHub Copilot 和其他**支持 Agent Skills 的 AI 工具

```bash
npx skills add CodingCatz/PixelMatter
```

**claude.ai**：下载 [pixel-matter.zip](https://github.com/CodingCatz/PixelMatter/raw/main/pixel-matter.zip)，不用解压，在技能设置页上传，并开启代码执行与文件创建。

装好后开一个新对话。需要 [Node.js](https://nodejs.org) 18.17 以上；要测量参考图或检查成品时，另外需要 Python 3 和 `pip install numpy pillow`。

## 使用

直接跟 AI 说：

- “画一把像素黄金钥匙，握柄镶红宝石”
- “照这张照片画成像素（附上照片）”
- “把握柄换成生锈的铁”
- “打开 PixelMatter”

不通过 AI 也能开编辑器：双击 `skills/pixel-matter/scripts` 里的 `studio.cmd`（Windows）或 `studio.command`（Mac、Linux）。成品保存在用户文件夹的 `PixelMatter`。

编辑器的输入框会调用你电脑上已登录的 Claude Code 或 Codex，用量与费用算在你自己的账号；环境变量里设了 API 密钥时，可能会用密钥计费。两个都没装也能用，送出会改成复制指令。

## 语言

编辑器有简体中文、繁体中文、英文、日文、韩文，默认跟随浏览器，右上角可切换。翻译还没有请母语者校对，欢迎到 Issues 反馈用词。

## 许可

[MIT](LICENSE)。用它做出来的图是你的。
