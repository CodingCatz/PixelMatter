#!/bin/sh
# macOS／Linux：連點開啟 PixelMatter
command -v node >/dev/null || { echo "需要先安裝 Node.js：https://nodejs.org"; exit 1; }
exec node "$(dirname "$0")/studio.js" "$@"
