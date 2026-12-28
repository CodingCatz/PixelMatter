# PixelMatter

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · 日本語 · [한국어](README.ko.md)

言葉や参考画像から、AI が**あとから編集できる**ドット絵素材を描きます。部位ごとの質感は細かく調整できる「マテリアル」で、パーツのドラッグや1ドット単位の修正もできます。Claude Code、Codex、Gemini CLI、Cursor、GitHub Copilot、claude.ai で使えます。

![エディター：左にライブラリ、中央に作品、右にマテリアル](assets/studio.png)

## インストール

一番簡単な方法：この文を AI に貼り付けます。

```text
このスキルをインストールしてください：https://github.com/CodingCatz/PixelMatter （スキルは skills/pixel-matter にあります）
```

自分でコマンドを実行する場合。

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

**Cursor、GitHub Copilot など**、Agent Skills に対応した AI ツール

```bash
npx skills add CodingCatz/PixelMatter
```

**claude.ai**：[pixel-matter.zip](https://github.com/CodingCatz/PixelMatter/raw/main/pixel-matter.zip) をダウンロードし、展開せずにスキル設定ページでアップロードして、コード実行とファイル作成を有効にします。

インストール後は新しい会話を始めてください。[Node.js](https://nodejs.org) 18.17 以上が必要です。参考画像の計測や作品のチェックには Python 3 と `pip install numpy pillow` も必要です。

## 使い方

AI にそのまま伝えます。

- 「持ち手にルビーが付いた金の鍵をドット絵で描いて」
- 「この写真をドット絵にして（写真を添付）」
- 「持ち手を錆びた鉄にして」
- 「PixelMatter を開いて」

AI を使わずにエディターを開くこともできます。`skills/pixel-matter/scripts` の `studio.cmd`（Windows）か `studio.command`（Mac、Linux）をダブルクリックします。作品はホームフォルダの `PixelMatter` に保存されます。

エディターの入力欄は、パソコンでログイン中の Claude Code か Codex を呼び出し、利用量と料金はご自身のアカウントに付きます。環境変数に API キーがある場合は、そのキーに課金されることがあります。どちらも無い場合、送信ボタンは指示のコピーになります。

## 言語

エディターは日本語、英語、繁体字中国語、簡体字中国語、韓国語に対応し、ブラウザの言語に合わせて表示します。右上で切り替えられます。翻訳はまだ母語話者の確認を受けていません。おかしな表現は Issues で教えてください。

## ライセンス

[MIT](LICENSE)。作った画像はあなたのものです。
