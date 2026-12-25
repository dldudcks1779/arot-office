import { openAsBlob } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const appId = '9N4S71CQXZWH'
const endpoint = 'https://manage.devcenter.microsoft.com/v1.0/my/applications/' + appId

async function request(url, options, label) {
  // Never print a SAS upload URL or the token endpoint's response.
  const response = await fetch(url, { ...options, redirect: 'error' }).catch(() => {
    throw new Error(label + ': network failure')
  })
  if (!response.ok) throw new Error(label + ': HTTP ' + response.status)
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

async function authenticate(env) {
  const tenant = env.MSSTORE_TENANT_ID
  const client = env.MSSTORE_CLIENT_ID
  if (![tenant, client].every((id) => /^[a-f0-9-]{36}$/i.test(id)))
    throw new Error('Configure MSSTORE_TENANT_ID and MSSTORE_CLIENT_ID')
  const url = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  url.searchParams.set('audience', 'api://AzureADTokenExchange')
  const { value } = await request(
    url,
    {
      headers: { Authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
    },
    'GitHub OIDC',
  )
  const token = await request(
    'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token',
    {
      method: 'POST',
      body: new URLSearchParams({
        client_id: client,
        scope: 'https://manage.devcenter.microsoft.com/.default',
        grant_type: 'client_credentials',
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: value,
      }),
    },
    'Microsoft Entra',
  )
  if (!token?.access_token) throw new Error('Missing Store access token')
  return token.access_token
}

function currentPackage(submission) {
  const packages = submission.applicationPackages
  const item = packages?.[0]
  if (
    packages?.length !== 1 ||
    !/\.msix$/i.test(item.fileName) ||
    item.fileStatus !== 'Uploaded' ||
    !/^x64$/i.test(item.architecture) ||
    !/^\d+\.\d+\.\d+\.\d+$/.test(item.version)
  ) {
    throw new Error('Expected one published x64 MSIX. Review the packages in Partner Center.')
  }
  return item
}

export async function submit(api, upload, version, wait = delay) {
  const app = await api('GET', '')
  if (app.id !== appId || app.packageIdentityName !== 'Junil.243559DCD0E51')
    throw new Error('Unexpected Store product')
  if (app.pendingApplicationSubmission)
    throw new Error('Pending submission exists. Check Partner Center before retrying.')
  const published = app.lastPublishedApplicationSubmission?.id
  if (!/^\d+$/.test(published)) throw new Error('Missing published submission')
  const previous = currentPackage(await api('GET', '/submissions/' + published))
  console.log('Microsoft Store version:', previous.version)
  if (!version) return
  if (
    !/^\d+\.\d+\.\d+\.0$/.test(version) ||
    version.localeCompare(previous.version, 'en', { numeric: true }) <= 0
  ) {
    throw new Error('Expected an increase over the published MSIX version')
  }

  // Only edit the new submission returned by this POST. Never reuse or delete a draft.
  const draft = await api('POST', '/submissions')
  if (!/^\d+$/.test(draft.id) || draft.id === published) throw new Error('Invalid draft ID')
  const path = '/submissions/' + draft.id
  console.log('Store submission:', draft.id)
  const old = currentPackage(draft)
  if (old.version !== previous.version)
    throw new Error('Published package changed during submission')
  old.fileStatus = 'PendingDelete'
  draft.applicationPackages.push({
    fileName: 'IeumOffice-' + version + '-x64.msix',
    fileStatus: 'PendingUpload',
  })
  draft.targetPublishMode = 'Immediate'
  delete draft.targetPublishDate
  const updated = await api('PUT', path, draft)
  if (updated.id !== draft.id) throw new Error('Unexpected updated submission ID')
  const url = new URL(updated.fileUploadUrl || draft.fileUploadUrl)
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.blob.core.windows.net'))
    throw new Error('Unexpected upload host')
  await upload(url)
  await api('POST', path + '/commit')
  for (let i = 0; i < 40; i++) {
    await wait(15000)
    const { status } = await api('GET', path + '/status')
    if (
      [
        'PreProcessing',
        'Certification',
        'Release',
        'Publishing',
        'Published',
        'InCertification',
        'InPublishing',
      ].includes(status)
    ) {
      console.log('Store accepted the submission:', status)
      return
    }
    if (!['CommitStarted', 'PendingCommit', 'CommitPending'].includes(status))
      throw new Error('Check submission status in Partner Center: ' + status)
  }
  throw new Error('Commit still pending. Check Partner Center before retrying.')
}

async function main() {
  const tag = process.argv[2]
  if (tag !== '--check' && !/^v\d+\.\d+\.\d+$/.test(tag))
    throw new Error('Expected a stable release tag or --check')
  const version = tag === '--check' ? null : tag.slice(1) + '.0'
  const body = version ? await openAsBlob('store.zip') : null
  const token = await authenticate(process.env)
  await submit(
    (method, path, data) =>
      request(
        endpoint + path,
        {
          method,
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: data && JSON.stringify(data),
        },
        method + ' ' + path,
      ),
    (url) =>
      request(
        url,
        {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'x-ms-version': '2021-12-02',
            'Content-Type': 'application/zip',
          },
          body,
        },
        'Upload MSIX archive',
      ),
    version,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
