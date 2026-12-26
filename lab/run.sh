#!/bin/bash
# Temporary: the icon this branch compiles, as macOS 26 draws it beside the iconset's.
. lab/common.sh; exec > >(tee "$out/log.txt") 2>&1
sw_vers -productVersion; xcodebuild -version | head -1
bun -e 'const { compileIcon } = await import(`${process.cwd()}/scripts/app-icon.ts`); compileIcon();'
car=native/macos/build/icon/Assets.car; shasum -a 256 $car; list $car | grep Stack
iconutil -c icns -o "$out/AppIcon.icns" icon.iconset; app before "" ""; app final "$car" AppIcon
shot=$RUNNER_TEMP/shot; xcrun swiftc -O lab/shot.swift -o "$shot"; "$shot" "$out/sys" "$out"/apps/{before,final}.app | grep "^before\|^final"
dock() { # name app
  defaults write com.apple.dock persistent-apps -array; defaults write com.apple.dock persistent-others -array
  for a in /System/Applications/Notes.app /System/Applications/Music.app "$2" /System/Applications/Messages.app /System/Applications/Podcasts.app; do
    defaults write com.apple.dock persistent-apps -array-add "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$a</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>"; done
  defaults write com.apple.dock tilesize -int 96; defaults write com.apple.dock show-recents -bool false
  killall Dock; sleep 5; lim 30 screencapture -x "$out/dock-$1.png"; echo "dock $1: $?"
}
dock light-before "$out/apps/before.app"; dock light-after "$out/apps/final.app"
for theme in RegularDark TintedLight TintedDark; do
  defaults write -g AppleIconAppearanceTheme -string $theme; killall iconservicesagent 2>/dev/null; sleep 3
  "$shot" "$out/sys-$theme" "$out"/apps/{before,final}.app > /dev/null
  dock "$theme-before" "$out/apps/before.app"; dock "$theme-after" "$out/apps/final.app"
done
