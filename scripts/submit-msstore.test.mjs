import assert from 'node:assert/strict'
import { test } from 'node:test'
import { submit } from './submit-msstore.mjs'

function fixture(overrides = {}) {
  const calls = []
  const app = {
    id: '9N4S71CQXZWH',
    packageIdentityName: 'Junil.243559DCD0E51',
    lastPublishedApplicationSubmission: { id: '100' },
    ...overrides.app,
  }
  const original = {
    id: '100',
    pricing: { priceId: 'Free' },
    listings: { 'ko-kr': { title: '이음오피스' } },
    applicationPackages: [
      { fileName: 'first.msix', fileStatus: 'Uploaded', architecture: 'X64', version: '0.13.7.0' },
    ],
    ...overrides.original,
  }
  const draft = {
    ...structuredClone(original),
    id: '101',
    fileUploadUrl: 'https://example.blob.core.windows.net/upload',
  }
  const api = async (method, path, data) => {
    const key = (method + ' ' + path).trim()
    calls.push(key)
    switch (key) {
      case 'GET':
        return app
      case 'GET /submissions/100':
        return original
      case 'POST /submissions':
        return draft
      case 'PUT /submissions/101':
        return data
      case 'POST /submissions/101/commit':
        return
      case 'GET /submissions/101/status':
        return { status: overrides.status ?? 'PreProcessing' }
      default:
        assert.fail('Unexpected API call ' + key)
    }
  }
  const upload = async (url) => {
    assert.equal(url.href, draft.fileUploadUrl)
    calls.push('upload')
    if (overrides.failUpload) throw new Error('Upload failed')
  }
  return { calls, original, draft, run: (version) => submit(api, upload, version, async () => {}) }
}

test('connection check reads the published version without creating a draft', async () => {
  const { calls, run } = fixture()
  await run()
  assert.deepEqual(calls, ['GET', 'GET /submissions/100'])
})

test('only replaces the single x64 MSIX, retaining listings and pricing', async () => {
  const { calls, run, original, draft } = fixture()
  await run('0.14.2.0')
  assert.deepEqual(calls, [
    'GET',
    'GET /submissions/100',
    'POST /submissions',
    'PUT /submissions/101',
    'upload',
    'POST /submissions/101/commit',
    'GET /submissions/101/status',
  ])
  assert.deepEqual(draft.applicationPackages, [
    { ...original.applicationPackages[0], fileStatus: 'PendingDelete' },
    { fileName: 'IeumOffice-0.14.2.0-x64.msix', fileStatus: 'PendingUpload' },
  ])
  assert.deepEqual(draft.listings, original.listings)
  assert.deepEqual(draft.pricing, original.pricing)
  assert.equal(draft.targetPublishMode, 'Immediate')
})

for (const [name, overrides, version] of [
  ['pending submission', { app: { pendingApplicationSubmission: { id: '102' } } }, '0.14.2.0'],
  ['wrong product', { app: { packageIdentityName: 'other' } }, '0.14.2.0'],
  ['unexpected package set', { original: { applicationPackages: [] } }, '0.14.2.0'],
  ['same version', {}, '0.13.7.0'],
  ['older version', {}, '0.9.2.0'],
  ['beta', {}, '0.14.2-beta.1'],
]) {
  test('no write for ' + name, async () => {
    const { calls, run } = fixture(overrides)
    await assert.rejects(run(version))
    assert.ok(calls.every((key) => key.startsWith('GET')))
  })
}

test('failed upload leaves draft uncommitted', async () => {
  const { calls, run } = fixture({ failUpload: true })
  await assert.rejects(run('0.14.2.0'), /Upload failed/)
  assert.equal(calls.at(-1), 'upload')
})

test('a failed commit does not report successful submission', async () => {
  const { run } = fixture({ status: 'CommitFailed' })
  await assert.rejects(run('0.14.2.0'), /CommitFailed/)
})
