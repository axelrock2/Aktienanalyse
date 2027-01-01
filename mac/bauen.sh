#!/bin/zsh
# Baut "Aktien-Cockpit.app". Braucht nur die Command Line Tools (xcode-select --install).
#   mac/bauen.sh [Zielordner]      Vorgabe: ~/Applications
set -euo pipefail
hier=${0:A:h}; ziel=${1:-$HOME/Applications}; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
app="$tmp/Aktien-Cockpit.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$ziel"
cp "$hier/stimme.py" "$app/Contents/Resources/"
swiftc -O -swift-version 5 -target arm64-apple-macosx14.0 "$hier/main.swift" -o "$app/Contents/MacOS/Aktien-Cockpit" & a=$!
{ swiftc "$hier/icon.swift" -o "$tmp/icon" && "$tmp/icon" "$tmp/i.iconset" && iconutil -c icns "$tmp/i.iconset" -o "$app/Contents/Resources/AppIcon.icns" } & b=$!
wait $a; wait $b
cat > "$app/Contents/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Aktien-Cockpit</string>
<key>CFBundleDisplayName</key><string>Aktien-Cockpit</string>
<key>CFBundleIdentifier</key><string>io.github.axelrock2.aktiencockpit</string>
<key>CFBundleExecutable</key><string>Aktien-Cockpit</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.3</string>
<key>CFBundleVersion</key><string>4</string>
<key>CFBundleDevelopmentRegion</key><string>de</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
codesign --force --sign - "$app"
rm -rf "$ziel/Aktien-Cockpit.app"
ditto "$app" "$ziel/Aktien-Cockpit.app"
echo "Fertig: $ziel/Aktien-Cockpit.app"
