# Temporary: shared by the two jobs.
set -u
out=$PWD/lab-out; mkdir -p "$out/apps" "$out/cars"
lim() { perl -e 'alarm shift; exec @ARGV or die' "$@"; }
actool() { # out icon... -- extra
  local o=$1; shift; mkdir -p "$o"
  lim 120 xcrun actool "$@" --compile "$o" --platform macosx --target-device mac --minimum-deployment-target 14.0 \
    --app-icon AppIcon --include-all-app-icons --output-partial-info-plist "$o/partial.plist" \
    --output-format human-readable-text --notices --warnings --errors --enable-on-demand-resources NO --development-region en > "$o/log.txt" 2>&1
  local code=$?; grep -v "^dyld\[" "$o/log.txt" | head -${LINES_SHOWN:-12} | cut -c1-240; echo "  -> exit $code: $*"; return $code
}
list() { xcrun assetutil --info "$1" 2>/dev/null | python3 -c "
import json,sys
for e in json.load(sys.stdin):
  if e.get('AssetType') in ('Icon Image','IconImageStack','MultiSized Image'): print('   ',{k:v for k,v in e.items() if k in ('AssetType','Name','PixelHeight','Appearance','Scale','SizeOnDisk','Idiom')})"; }
app() { # name car|"" iconName|""
  local a="$out/apps/$1.app"; mkdir -p "$a/Contents/MacOS" "$a/Contents/Resources"
  cp "$out/AppIcon.icns" "$a/Contents/Resources/AppIcon.icns"
  printf '#!/bin/sh\nsleep 1\n' > "$a/Contents/MacOS/launcher"; chmod +x "$a/Contents/MacOS/launcher"
  if [ -n "$2" ]; then cp "$2" "$a/Contents/Resources/Assets.car"; fi
  local key=""; if [ -n "$3" ]; then key="<key>CFBundleIconName</key><string>$3</string>"; fi
  cat > "$a/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>launcher</string><key>CFBundleIdentifier</key><string>lab2.duvet.$1</string><key>CFBundleName</key><string>$1</string><key>CFBundleVersion</key><string>1</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleIconFile</key><string>AppIcon</string>$key</dict></plist>
P
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$a"
}
