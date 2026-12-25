#!/bin/bash
# Tests voice notes for the iPhone on a Mac with Xcode: records on a simulator with a known sound in
# the microphone's place and measures what is missing from the notes, opens sound files of every kind,
# fetches the models and writes a spoken sentence down, and builds it all for a real iPhone. Needs CMake.
# usage: test.sh <folder for the results>
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
plugin=$here/../..
root=$(cd "$plugin/../../../../.." && pwd)
export IPHONEOS_DEPLOYMENT_TARGET=15.0
# The simulator runs on the Mac's own processor.
sim=aarch64-apple-ios-sim
[[ $(uname -m) == x86_64 ]] && sim=x86_64-apple-ios
rustup target add aarch64-apple-ios $sim

# Each becomes one object, as in the app (src-tauri/apple_prelink.rs): both bring a copy of Rust's
# library.
rustc --edition 2024 -o "$out/prelink" "$here/prelink.rs"
library() {
  local target=$1 crate=$2 name=$3 prefix=$4
  (cd "$plugin/$crate" && cargo rustc --lib --release --locked --crate-type staticlib --target "$target")
  mkdir -p "$here/lib"
  "$out/prelink" "$plugin/$crate/target/$target/release/lib$name.a" "$name" "$here/lib" "$target" \
    $(grep -ohE "${prefix}_[a-z_]+\(" "$here/Sources/CIeumVoice/include/$prefix.h" | sort -u | tr -d "(")
}
libraries() {
  library "$1" voice ieum_voice_mobile ieum_voice
  library "$1" hear ieum_voice_hear ieum_hear
}

# Every part runs, also when one before it failed. The script fails at the end.
failed=()
part() {
  local name=$1 code
  shift
  echo "== $name"
  set +e
  (
    set -euo pipefail
    "$@"
  )
  code=$?
  set -e
  if [[ $code != 0 ]]; then
    echo "== FAILED: $name"
    failed+=("$name")
  fi
}

# Nearly twice as fast as without; the plugin's build.rs sets the same for the app.
export TRANSCRIBE_CMAKE_ARGS=-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16
on_this_mac() {
  cd "$1"
  shift
  env -u IPHONEOS_DEPLOYMENT_TARGET cargo test --locked "$@"
}
core=$root/packages/voice-recorder/native
part "the loop in Rust on this Mac" on_this_mac "$plugin/voice"
part "writing down in Rust on this Mac" on_this_mac "$plugin/hear"
# The app on a computer does not use this decoder. The tests ask for it, because it is the iPhone's.
part "sound files on this Mac, with the decoder of the system" \
  on_this_mac "$core" -p ieum-voice-core --lib --test aac --test formats -- --nocapture --test-threads=2

echo "== something to hear"
say -v Samantha -o "$out/said.wav" --data-format=LEI16@22050 \
  "The quick brown fox jumps over the lazy dog. This is the first note that I have ever dictated on a telephone."
said_ms=$(afinfo "$out/said.wav" | awk '/estimated duration/ { printf "%d", $3 * 1000 }')
echo "$said_ms ms"
udid=${IEUM_SIMULATOR:-$(xcrun simctl list devices available -j |
  python3 -c 'import json,sys; print([d["udid"] for r,l in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in l if d["name"].startswith("iPhone")][-1])')}

sound_files() {
  xcrun simctl bootstatus "$udid" -b
  cd "$core"
  env "CARGO_TARGET_$(tr a-z- A-Z_ <<< "$sim")_RUNNER=xcrun simctl spawn $udid" \
    cargo test --locked --target $sim -p ieum-voice-core --test aac --test formats -- \
    --nocapture --test-threads=2
}
part "sound files on a simulator" sound_files

notes=$out/notes
rm -rf "$notes" && mkdir -p "$notes"
# Pulling the earphones out takes another way now and then: 30 times, each in its own run with at most
# 60 s, one line each as it ends. Each note is kept (pulled, pulled-2, ...) and measured below.
pulled() {
  libraries $sim
  cd "$here"
  local derived=$out/derived i log run waited bad=0
  xcodebuild build-for-testing -scheme IeumVoice -destination "platform=iOS Simulator,id=$udid" \
    -derivedDataPath "$derived" > "$out/xcodebuild-pulled-build.log" 2>&1 ||
    { grep -E "error:" "$out/xcodebuild-pulled-build.log" | head -20; return 1; }
  for i in $(seq 1 30); do
    log=$out/xcodebuild-pulled-$i.log
    TEST_RUNNER_IEUM_VOICE_OUT=$notes xcodebuild test-without-building -scheme IeumVoice \
      -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$derived" \
      -only-testing:IeumVoiceTests/VoiceServiceTests/testGoesOnSharingAfterAnyOtherBreak \
      > "$log" 2>&1 &
    run=$! waited=0
    while kill -0 "$run" 2>/dev/null && [[ $waited -lt 60 ]]; do
      sleep 1
      waited=$((waited + 1))
    done
    if kill -0 "$run" 2>/dev/null; then
      echo "pulled $i: still running after 60 s"
      grep -E "error:|Test Case" "$log" | tail -10 || true
      xcrun simctl spawn "$udid" log show --last 70s --style compact \
        --predicate "subsystem == 'com.ieumoffice.mobile'" 2>/dev/null | tail -30 || true
      pkill -P "$run" 2>/dev/null || true
      kill "$run" 2>/dev/null || true
      wait "$run" 2>/dev/null || true
      bad=1
      continue
    fi
    wait "$run" 2>/dev/null || true
    if grep -qE "\*\* TEST (EXECUTE )?SUCCEEDED \*\*" "$log"; then
      echo "pulled $i: passed in about $waited s"
    else
      echo "pulled $i: failed after about $waited s"
      grep -E "error:" "$log" | cut -c1-1500 | head -5 || true
      bad=1
    fi
  done
  return $bad
}
part "the earphones pulled out, 30 times" pulled

recordings() {
  libraries $sim
  cd "$here"
  xcodebuild -list 2>&1 | tail -8
  TEST_RUNNER_IEUM_HEAR_SOUND=$out/said.wav TEST_RUNNER_IEUM_HEAR_MS=$said_ms \
    TEST_RUNNER_IEUM_VOICE_OUT=$notes xcodebuild test -scheme IeumVoice \
    -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$out/derived" \
    2>&1 | tee "$out/xcodebuild-test.log" | grep -E "error:|warning: .*IeumVoice|Test Case|Executed|^heard:|\*\* TEST|failed" || true
  grep -q "\*\* TEST SUCCEEDED \*\*" "$out/xcodebuild-test.log"
}
part "the recorder on a simulator" recordings
part "what is missing from the notes" "$here/measure.sh" "$notes"

real_iphone() {
  libraries aarch64-apple-ios
  cd "$here"
  for configuration in Debug Release; do
    xcodebuild build -scheme IeumVoice -configuration $configuration \
      -destination "generic/platform=iOS" -derivedDataPath "$out/derived" \
      CODE_SIGNING_ALLOWED=NO 2>&1 | tee "$out/xcodebuild-$configuration.log" |
      grep -E "error:|\*\* BUILD" || true
    grep -q "\*\* BUILD SUCCEEDED \*\*" "$out/xcodebuild-$configuration.log"
  done
}
part "a real iPhone, build only" real_iphone

if [[ ${#failed[@]} -gt 0 ]]; then
  printf '== FAILED: %s\n' "${failed[@]}"
  exit 1
fi
echo "== done"
