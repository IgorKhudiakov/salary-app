// ============================================================
// drive.js — синхронизация JSON с Google Drive appDataFolder
// ⚠️ ВСТАВЬТЕ СВОЙ CLIENT_ID НИЖЕ
// ============================================================

const Drive = (function () {
  const CLIENT_ID = '1077152386539-1g2a87php970qr0mc0gpljr77mjutos9.apps.googleusercontent.com'
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
  const FILE_NAME = 'salary.json'
  const API = 'https://www.googleapis.com/drive/v3'
  const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'

  let tokenClient = null
  let accessToken = null
  let tokenExpiresAt = 0
  let fileId = null

  function isReady() {
    return typeof google !== 'undefined' && !!google.accounts && !!google.accounts.oauth2
  }

  function isAuthorized() {
    return !!accessToken && Date.now() < tokenExpiresAt - 60_000
  }

  function init() {
    if (!isReady()) return false
    if (tokenClient) return true
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: () => {}
    })
    return true
  }

  function requestToken(prompt = '') {
    return new Promise((resolve, reject) => {
      if (!tokenClient) {
        if (!init()) { reject(new Error('Google SDK не загружен')); return }
      }
      tokenClient.callback = (resp) => {
        if (resp.error) { reject(new Error(resp.error)); return }
        accessToken = resp.access_token
        tokenExpiresAt = Date.now() + (resp.expires_in || 3600) * 1000
        resolve(accessToken)
      }
      tokenClient.requestAccessToken({ prompt })
    })
  }

  async function ensureToken() {
    if (isAuthorized()) return accessToken
    return requestToken('')
  }

  async function findFile() {
    if (fileId) return fileId
    const token = await ensureToken()
    const url = `${API}/files?spaces=appDataFolder&q=name='${FILE_NAME}'&fields=files(id,name,modifiedTime)`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) throw new Error(`findFile: ${res.status} ${await res.text()}`)
    const data = await res.json()
    fileId = data.files?.[0]?.id ?? null
    return fileId
  }

  async function download() {
    const token = await ensureToken()
    const id = await findFile()
    if (!id) return null
    const res = await fetch(`${API}/files/${id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!res.ok) throw new Error(`download: ${res.status}`)
    return await res.json()
  }

  async function upload(data) {
    const token = await ensureToken()
    const id = await findFile()
    const body = JSON.stringify(data)
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }

    let res
    if (id) {
      res = await fetch(`${UPLOAD_API}/files/${id}?uploadType=media`, {
        method: 'PATCH', headers, body
      })
    } else {
      const metadata = { name: FILE_NAME, parents: ['appDataFolder'] }
      const boundary = '-------' + Math.random().toString(36).slice(2)
      const multipartBody =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: application/json\r\n\r\n` +
        `${body}\r\n` +
        `--${boundary}--`

      res = await fetch(`${UPLOAD_API}/files?uploadType=multipart&fields=id`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartBody
      })
    }

    if (!res.ok) throw new Error(`upload: ${res.status} ${await res.text()}`)
    const json = await res.json()
    if (json.id) fileId = json.id
    return json
  }

  function signOut() {
    if (accessToken && isReady()) {
      google.accounts.oauth2.revoke(accessToken)
    }
    accessToken = null
    tokenExpiresAt = 0
    fileId = null
  }

  return { init, isReady, isAuthorized, requestToken, download, upload, signOut }
})()