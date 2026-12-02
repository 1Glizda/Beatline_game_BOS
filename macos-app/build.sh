#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SRC_DIR="$ROOT_DIR/macos-app"
APP_DIR="$ROOT_DIR/BeatLine Control Tower.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
ICONSET_DIR="$SRC_DIR/.tmp_AppIcon.iconset"

echo "Building BeatLine Control Tower.app..."
rm -rf "$APP_DIR" "$ICONSET_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR" "$ICONSET_DIR"

# 1. Generate native macOS .icns app icon
swift "$SRC_DIR/gen_icon.swift" "$SRC_DIR/.tmp_icon_1024.png"
sips -z 16 16     "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_16x16.png" >/dev/null
sips -z 32 32     "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_16x16@2x.png" >/dev/null
sips -z 32 32     "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_32x32.png" >/dev/null
sips -z 64 64     "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_32x32@2x.png" >/dev/null
sips -z 128 128   "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_128x128.png" >/dev/null
sips -z 256 256   "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
sips -z 256 256   "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_256x256.png" >/dev/null
sips -z 512 512   "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
sips -z 512 512   "$SRC_DIR/.tmp_icon_1024.png" --out "$ICONSET_DIR/icon_512x512.png" >/dev/null
cp "$SRC_DIR/.tmp_icon_1024.png" "$ICONSET_DIR/icon_512x512@2x.png"
iconutil -c icns "$ICONSET_DIR" -o "$RESOURCES_DIR/AppIcon.icns"
rm -rf "$ICONSET_DIR" "$SRC_DIR/.tmp_icon_1024.png"

# 2. Copy Info.plist
cp "$SRC_DIR/Info.plist" "$CONTENTS_DIR/Info.plist"

# 3. Compile Swift binary (arm64 native macOS)
swiftc -O \
  -framework Cocoa \
  -framework WebKit \
  "$SRC_DIR/main.swift" \
  -o "$MACOS_DIR/BeatLineControlTower"

# 4. Ad-hoc sign bundle for clean local Apple Silicon execution
codesign --force --deep --sign - "$APP_DIR"

echo "Built: $APP_DIR"
