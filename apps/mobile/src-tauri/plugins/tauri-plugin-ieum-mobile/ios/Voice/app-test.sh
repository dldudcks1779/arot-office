#!/bin/bash
# The recorder in the whole app on a simulator: records, is ended by the system, goes on, finishes.
# Builds a debug app whose only page is app-test.html. Needs Node, and `rustup target add
# aarch64-apple-ios-sim` (x86_64-apple-ios on an Intel Mac). usage: app-test.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
mobile=$(cd "$here/../../../../.." && pwd)
app=com.ieumoffice.mobile
cd "$mobile"
mkdir -p src-tauri/gen/web
cp "$here/app-test.html" src-tauri/gen/web/index.html
target=aarch64-sim
[[ $(uname -m) == x86_64 ]] && target=x86_64
[ -d src-tauri/gen/apple ] || npx --yes @tauri-apps/cli@2 ios init --ci
IEUM_IOS_VOICE_TEST=1 node scripts/apply-native-config.mjs ios
# The generated project leaves Intel simulators out. This test builds for the Mac it runs on.
if [[ $target == x86_64 ]]; then
  sed -i '' '/EXCLUDED_ARCHS.*x86_64/d' src-tauri/gen/apple/project.yml \
    src-tauri/gen/apple/*.xcodeproj/project.pbxproj
fi
npx --yes @tauri-apps/cli@2 ios build --debug --target $target --no-sign --ci \
  -c '{"build":{"beforeBuildCommand":"","frontendDist":"gen/web"}}' > "$out/tauri-build.log" 2>&1 ||
  { grep -E "error|undefined|Undefined" "$out/tauri-build.log" | head -40; tail -40 "$out/tauri-build.log"; exit 1; }
bundle=""
while read -r plist; do
  if [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = $app ]; then
    bundle=$(dirname "$plist")
    break
  fi
done < <(find src-tauri/gen/apple/build "$HOME/Library/Developer/Xcode/DerivedData" -maxdepth 9 -path "*.app/Info.plist" 2>/dev/null)
[ -n "$bundle" ] || { echo "no app was built"; exit 1; }
plutil -p "$bundle/Info.plist" | grep -A2 -E "Microphone|BackgroundModes"
ls "$bundle" | grep lproj

udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}
xcrun simctl boot "$udid" 2>/dev/null || true
xcrun simctl bootstatus "$udid" -b > /dev/null
xcrun simctl uninstall "$udid" $app 2>/dev/null || true
xcrun simctl install "$udid" "$bundle"
xcrun simctl privacy "$udid" grant microphone $app
data=$(xcrun simctl get_app_container "$udid" $app data)
voice="$data/Library/Application Support/$app/voice"
mkdir -p "$voice" && touch "$voice/test-sound"

step() {
  xcrun simctl launch "$udid" $app
  sleep "$2"
  xcrun simctl io "$udid" screenshot "$out/step-$1.png" 2>/dev/null || true
}
# Launches for a step and waits, up to two minutes, until the page has left in the sessions folder what
# the step makes (or a failed-<step> folder). A fixed sleep is not enough: on a cold simulator the
# page once showed nothing for the whole 14 s, so the step never asked to record and ran a launch late.
# Counts its own seconds: the runner's clock has jumped by minutes, which ended the wait at once.
until_seen() { # <step> <test>
  local waited=0
  xcrun simctl launch "$udid" $app
  until eval "$2" || ls "$voice/sessions" 2>/dev/null | grep -q "^failed-$1"; do
    if ((++waited > 120)); then
      echo "step $1: the page left nothing in two minutes"
      xcrun simctl io "$udid" screenshot "$out/step-$1.png" 2>/dev/null || true
      echo "== what the recorder has"; ls -lR "$voice" || true
      [ -d "$voice/sessions" ] && cp -R "$voice/sessions" "$out/app-notes"
      echo "== the step the page keeps"
      find "$data/Library" -name "localstorage.sqlite3" -print \
        -exec sqlite3 {} "select key, hex(value) from ItemTable" \; 2>/dev/null || true
      echo "== the app's log"
      xcrun simctl spawn "$udid" log show --last 3m --style compact \
        --predicate "process == 'IeumOffice' AND NOT (subsystem BEGINSWITH 'com.apple.UIKit' \
OR subsystem BEGINSWITH 'com.apple.BackBoard' OR category == 'ProcessSuspension')" 2>/dev/null |
        grep -v "Removing .* notification\|^ *\"\|^ *)$" | tail -250 || true
      exit 1
    fi
    sleep 1
  done
  echo "step $1: seen after about $waited s"
}
until_seen 0 '[ -f "$voice/sessions/app-ended/session.json" ]'
# The page records 4 s more and looks at the state; what it found shows on the screen.
sleep 8
xcrun simctl io "$udid" screenshot "$out/step-0.png" 2>/dev/null || true
xcrun simctl terminate "$udid" $app
until_seen 1 'grep -qs "\"finished\"" "$voice/sessions/all-well/session.json"'
sleep 1
xcrun simctl io "$udid" screenshot "$out/step-1.png" 2>/dev/null || true
xcrun simctl terminate "$udid" $app
echo "== session folders"; ls "$voice/sessions"
rm -rf "$out/app-notes" && cp -R "$voice/sessions" "$out/app-notes"
if ls "$voice/sessions" | grep -q '^failed'; then exit 1; fi
test -f "$voice/sessions/all-well/session.json"
"$here/measure.sh" "$out/app-notes"
pieces=$(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["audio"]))' "$out/app-notes/app-ended/session.json")
test "$pieces" = 2

echo "== the simulator's own microphone (nothing here fails)"
rm "$voice/test-sound"
step 2 14
cat "$voice/sessions/real-microphone/session.json" || true
ls "$voice/sessions"
xcrun simctl spawn "$udid" log show --last 1m --style compact --predicate "process == 'IeumOffice' AND (eventMessage CONTAINS[c] 'AVAudio' OR eventMessage CONTAINS[c] 'exception')" 2>/dev/null | tail -20 || true
find "$HOME/Library/Logs/DiagnosticReports" -name "IeumOffice*" -exec cp {} "$out/" \; 2>/dev/null || true
xcrun simctl terminate "$udid" $app 2>/dev/null || true
echo "== done"
