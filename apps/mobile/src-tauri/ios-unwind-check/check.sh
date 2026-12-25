#!/bin/bash
# Links the app's libraries as the iPhone app does and has each of them panic, on a simulator (see
# src/lib.rs). Needs Xcode and CMake. usage: check.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
plugin=$here/../plugins/tauri-plugin-ieum-mobile
export IPHONEOS_DEPLOYMENT_TARGET=15.0
target=aarch64-apple-ios-sim arch=arm64
[[ $(uname -m) == x86_64 ]] && target=x86_64-apple-ios arch=x86_64
rustup target add $target

xcodebuild -version
(cd "$here" && cargo build --release --locked --lib --target $target)
xcrun -sdk iphonesimulator clang -target $arch-apple-ios15.0-simulator -fobjc-arc -dead_strip \
  -I "$plugin/ios/Voice/Sources/CIeumVoice/include" "$here/main.m" \
  "$here/target/$target/release/libios_unwind_check.a" \
  -lc++ -framework Foundation -framework Accelerate -framework AudioToolbox -o "$out/ios-unwind-check"
# Older linkers write more than fit without a word, and then nothing is caught where it should be.
count=$(xcrun llvm-objdump --macho --unwind-info "$out/ios-unwind-check" |
  awk '/Number of personality functions/ { print $NF }')
echo "personality routines: $count"
[[ $((count)) == 3 ]]

# The detector of speech, from the pinned place in hear/src/models.rs.
detector=$plugin/hear/src/models.rs
value() { sed -n "/^pub const DETECT/,/^};/s/^ *$1: \"\(.*\)\",/\1/p" "$detector"; }
model=$out/detect.gguf
curl -fsSL --retry 3 -o "$model" "https://huggingface.co/handy-computer/$(value place)/$(value file)" ||
  curl -fsSL --retry 3 -o "$model" "$(grep -oE 'https://github.com/[^"]*voice-models-1' "$detector" | head -1)/$(value file)"
echo "$(value sha256)  $model" | shasum -a 256 -c

udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}
xcrun simctl bootstatus "$udid" -b
rm -rf "$out/data" && mkdir "$out/data"
code=0
xcrun simctl spawn "$udid" "$out/ios-unwind-check" "$out/data" "$model" \
  > "$out/said.log" 2> "$out/errors.log" || code=$?
cat "$out/said.log"
echo "== what it said of its errors"
cat "$out/errors.log"
[[ $code == 0 ]] && grep -qx "everything was caught" "$out/said.log"
grep -q "threw during teardown .*TRANSCRIBE_TEST_TEARDOWN_THROW" "$out/errors.log"
echo "== done"
