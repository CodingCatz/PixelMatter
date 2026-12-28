# PixelMatter 像素質感

[English](README.md) · 繁體中文 · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

用說的，或給一張參考圖，讓 AI 畫出**能繼續編輯**的像素素材。每個部位的質感是一顆可以細調的「材質球」，也能拖零件、逐格手修。Claude Code、Codex、Gemini CLI、Cursor、GitHub Copilot、claude.ai 都能用。

![編輯器：左邊成品庫、中間成品、右邊材質球](assets/studio-zh.png)

## 安裝

最簡單：把這句話貼給你的 AI。

```text
請安裝這個技能：https://github.com/CodingCatz/PixelMatter （技能在 skills/pixel-matter）
```

或自己下指令。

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

**Cursor、GitHub Copilot 與其他**支援 Agent Skills 的 AI 工具

```bash
npx skills add CodingCatz/PixelMatter
```

**claude.ai**：下載 [pixel-matter.zip](https://github.com/CodingCatz/PixelMatter/raw/main/pixel-matter.zip)，不用解壓縮，在技能設定頁上傳，並開啟「程式碼執行與檔案建立」。

裝好後開一個新對話。需要 [Node.js](https://nodejs.org) 18.17 以上；要量參考圖或檢查成品時，另外需要 Python 3 和 `pip install numpy pillow`。

## 使用

直接跟 AI 說：

- 「畫一把像素黃金鑰匙，握柄鑲紅寶石」
- 「照這張照片畫成像素（附上照片）」
- 「把握柄換成生鏽的鐵」
- 「打開 PixelMatter」

不透過 AI 也能開編輯器：連點 `skills/pixel-matter/scripts` 裡的 `studio.cmd`（Windows）或 `studio.command`（Mac、Linux）。成品存在使用者資料夾的 `PixelMatter`。

編輯器的打字框會呼叫你電腦上已登入的 Claude Code 或 Codex，用量與費用算在你自己的帳號；環境變數裡設了 API 金鑰時，可能會用金鑰計費。兩個都沒裝也能用，送出會改成複製指令。

## 語言

編輯器有繁體中文、簡體中文、英文、日文、韓文，預設跟著瀏覽器，右上角可切換。翻譯還沒有請母語者校過，歡迎到 Issues 回報用詞。

## 授權

[MIT](LICENSE)。用它做出來的圖是你的。
