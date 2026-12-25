# Sourced by the Package step of .github/workflows/mac-build.yml and of the
# mac-desktop workflow in codemagic.yaml (decision 0196). Needs MAC_CSC_LINK
# (the .p12 in Base64), MAC_CSC_KEY_PASSWORD and RUNNER_TEMP.
#
# Not CSC_LINK: electron-builder 26.15.3 unlocks the temporary keychain it
# makes with the .p12 password instead of the keychain's own
# (app-builder-lib codeSign/macCodeSign.js importCerts, set-key-partition-list
# -k <p12 password>), so every CI Mac fails with "SecKeychainUnlock: The user
# name or passphrase you entered is not correct". This makes the keychain
# here and gives electron-builder CSC_KEYCHAIN and CSC_NAME instead.
# The caller deletes $mac_keychain when the step ends.

mac_keychain="$RUNNER_TEMP/ieum-devid.keychain-db"
mac_keychain_password="$(openssl rand -base64 24)"
mac_p12="$RUNNER_TEMP/ieum-devid.p12"
security delete-keychain "$mac_keychain" 2>/dev/null || true
security create-keychain -p "$mac_keychain_password" "$mac_keychain"
security set-keychain-settings -lut 21600 "$mac_keychain"
security unlock-keychain -p "$mac_keychain_password" "$mac_keychain"
(umask 077 && printf '%s' "$MAC_CSC_LINK" | base64 --decode > "$mac_p12")
security import "$mac_p12" -k "$mac_keychain" -P "$MAC_CSC_KEY_PASSWORD" \
  -T /usr/bin/codesign -T /usr/bin/productbuild
rm -f "$mac_p12"
security set-key-partition-list -S apple-tool:,apple: -s -k "$mac_keychain_password" "$mac_keychain" >/dev/null
# codesign looks in the user's search list; keep the keychains already there
# shellcheck disable=SC2046
security list-keychains -d user -s "$mac_keychain" $(security list-keychains -d user | tr -d '"')
security find-identity -v -p codesigning "$mac_keychain"
unset mac_keychain_password mac_p12 CSC_LINK CSC_KEY_PASSWORD
# electron-builder adds the "Developer ID Application: " prefix itself
export CSC_KEYCHAIN="$mac_keychain" CSC_NAME="Junil Park (7WD2WB9YBH)"
