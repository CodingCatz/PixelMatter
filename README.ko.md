# PixelMatter

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · 한국어

말로 설명하거나 참고 이미지를 주면 AI가 **계속 편집할 수 있는** 도트 소재를 그립니다. 부위마다 세밀하게 조정할 수 있는 머티리얼이 있고, 파트를 끌거나 도트 하나하나를 고칠 수도 있습니다. Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot, claude.ai에서 사용할 수 있습니다.

![편집기: 왼쪽 라이브러리, 가운데 작품, 오른쪽 머티리얼](assets/studio.png)

## 설치

가장 쉬운 방법: 이 문장을 AI에 붙여넣으세요.

```text
이 스킬을 설치해 주세요: https://github.com/CodingCatz/PixelMatter (스킬은 skills/pixel-matter에 있습니다)
```

직접 명령을 실행하려면.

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

**Cursor, GitHub Copilot 등** Agent Skills를 지원하는 AI 도구

```bash
npx skills add CodingCatz/PixelMatter
```

**claude.ai**: [pixel-matter.zip](https://github.com/CodingCatz/PixelMatter/raw/main/pixel-matter.zip)을 다운로드해 압축을 풀지 않고 스킬 설정 페이지에 업로드한 뒤 코드 실행과 파일 생성을 켜세요.

설치한 뒤 새 대화를 시작하세요. [Node.js](https://nodejs.org) 18.17 이상이 필요합니다. 참고 이미지 측정이나 작품 검사에는 Python 3과 `pip install numpy pillow`도 필요합니다.

## 사용

AI에게 그대로 말하면 됩니다.

- "손잡이에 루비가 박힌 황금 열쇠를 도트로 그려 줘"
- "이 사진을 도트로 그려 줘 (사진 첨부)"
- "손잡이를 녹슨 철로 바꿔 줘"
- "PixelMatter 열어 줘"

AI 없이도 편집기를 열 수 있습니다. `skills/pixel-matter/scripts`의 `studio.cmd`(Windows) 또는 `studio.command`(Mac, Linux)를 더블클릭하세요. 작품은 홈 폴더의 `PixelMatter`에 저장됩니다.

편집기의 입력창은 컴퓨터에 로그인된 Claude Code나 Codex를 호출하며, 사용량과 비용은 본인 계정에 청구됩니다. 환경 변수에 API 키가 있으면 그 키로 청구될 수 있습니다. 둘 다 없으면 보내기가 지시문 복사로 동작합니다.

## 언어

편집기는 한국어, 영어, 번체 중국어, 간체 중국어, 일본어를 지원하며 브라우저 언어를 따릅니다. 오른쪽 위에서 바꿀 수 있습니다. 번역은 아직 원어민 검수를 받지 않았으니 어색한 표현은 Issues에 알려 주세요.

## 라이선스

[MIT](LICENSE). 만든 이미지는 여러분의 것입니다.
