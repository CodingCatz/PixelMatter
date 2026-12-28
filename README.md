# PixelMatter

English · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

Describe a prop, or give a reference photo, and get pixel art you can **keep editing**. Every area has its own tunable 2D pixel material, and you can drag parts or fix single pixels by hand. Works with Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot and claude.ai.

![The editor: library on the left, sprite in the middle, materials on the right](assets/studio.png)

## Install

Easiest: paste this to your AI.

```text
Install this skill: https://github.com/CodingCatz/PixelMatter (the skill is in skills/pixel-matter)
```

Or run it yourself.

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

**Cursor, GitHub Copilot and other AI tools** that support Agent Skills

```bash
npx skills add CodingCatz/PixelMatter
```

**claude.ai**: download [pixel-matter.zip](https://github.com/CodingCatz/PixelMatter/raw/main/pixel-matter.zip), upload it on the skills settings page without unzipping, and turn on code execution and file creation.

Start a new conversation after installing. You need [Node.js](https://nodejs.org) 18.17 or later. Measuring references and checking sprites also needs Python 3 and `pip install numpy pillow`.

## Use

Just tell your AI:

- "Draw a pixel art golden key with a ruby in the handle"
- "Turn this photo into pixel art (attach the photo)"
- "Make the handle rusty iron"
- "Open PixelMatter"

You can also open the editor without an AI: double-click `studio.cmd` (Windows) or `studio.command` (Mac, Linux) in `skills/pixel-matter/scripts`. Sprites are saved in `PixelMatter` in your home folder.

The text box in the editor calls the Claude Code or Codex you are signed in to on your computer, and usage counts against your own account. If an API key is set in your environment variables, it may be billed to that key. Without either one, Send copies the prompt instead.

## Languages

The editor comes in English, Traditional Chinese, Simplified Chinese, Japanese and Korean. It follows your browser language; switch at the top right. The translations have not been reviewed by native speakers yet, so corrections are welcome in Issues.

## License

[MIT](LICENSE). The images you make are yours.
