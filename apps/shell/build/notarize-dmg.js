// electron-builder afterAllArtifactBuild: notarize + staple the dmg itself
// (the .app inside was already notarized before the dmg was built).
//
// Credentials, in priority order:
//   1. APPLE_API_KEY (path to the .p8) + APPLE_API_KEY_ID +
//      APPLE_API_ISSUER                          — release CI (decision 0196),
//                                                  the same key electron-builder
//                                                  notarizes the app with
//   2. APPLE_KEYCHAIN_PROFILE                    — local builds (dist:mac)
//   3. APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD +
//      APPLE_TEAM_ID
// Only a Developer ID build (GENOFFICE_MAC_SIGN=1) is notarized; an ad hoc
// signed build cannot pass notarization, so it is skipped like a build
// without credentials.
const { execFileSync } = require('child_process')

exports.default = function (result) {
  if (process.platform !== 'darwin') return []
  if (process.env.GENOFFICE_MAC_SIGN !== '1') return []
  const {
    APPLE_API_KEY,
    APPLE_API_KEY_ID,
    APPLE_API_ISSUER,
    APPLE_KEYCHAIN_PROFILE,
    APPLE_ID,
    APPLE_APP_SPECIFIC_PASSWORD,
    APPLE_TEAM_ID,
  } = process.env
  let credArgs
  if (APPLE_API_KEY && APPLE_API_KEY_ID && APPLE_API_ISSUER) {
    credArgs = ['--key', APPLE_API_KEY, '--key-id', APPLE_API_KEY_ID, '--issuer', APPLE_API_ISSUER]
  } else if (APPLE_KEYCHAIN_PROFILE) {
    credArgs = ['--keychain-profile', APPLE_KEYCHAIN_PROFILE]
  } else if (APPLE_ID && APPLE_APP_SPECIFIC_PASSWORD && APPLE_TEAM_ID) {
    credArgs = [
      '--apple-id', APPLE_ID,
      '--password', APPLE_APP_SPECIFIC_PASSWORD,
      '--team-id', APPLE_TEAM_ID
    ]
  } else {
    // a Developer ID build that cannot be notarized would still warn on first open
    throw new Error('[notarize] GENOFFICE_MAC_SIGN=1 but no Apple notarization credentials')
  }
  for (const file of result.artifactPaths.filter((p) => p.endsWith('.dmg'))) {
    execFileSync('xcrun', ['notarytool', 'submit', file, ...credArgs, '--wait'], {
      stdio: 'inherit'
    })
    execFileSync('xcrun', ['stapler', 'staple', file], { stdio: 'inherit' })
  }
  return []
}
