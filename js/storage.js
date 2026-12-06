// storage.js — localStorage + автосинхронизация с Google Drive

const STORAGE_KEY = 'salary_app_v1'

const DEFAULT_DATA = {
  version: 2,
  updatedAt: null,
  settings: {
    grossSalary: 65000,
    vacationRate: 2200,
    ndflRate: 0.13,
    overtimeWeekdayCoeff: 1.5,
    weekendCoeff: 1.5,
    overtimeTripCoeff: 1.5,
    tripDefaultPrice: 4000,
    tripOvertimeThreshold: 10,
    employeeName: '',
    pdfColumns: 3,
    uiCollapsed: {
      pdfSettings: false,
      monthSettings: false,
      payments: false
    }
  },
  holidays: {},
  trips: [],
  months: {}
}

const Storage = {
  _syncTimer: null,
  _syncInFlight: false,

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)

      if (!raw) {
        const fresh = structuredClone(DEFAULT_DATA)
        if (typeof RU_HOLIDAYS !== 'undefined') {
          fresh.holidays = { ...RU_HOLIDAYS }
        }
        return fresh
      }

      const data = JSON.parse(raw)
      const merged = {
        ...structuredClone(DEFAULT_DATA),
        ...data,
        settings: { ...DEFAULT_DATA.settings, ...(data.settings || {}) }
      }

      if (!merged.holidays || Object.keys(merged.holidays).length === 0) {
        if (typeof RU_HOLIDAYS !== 'undefined') {
          merged.holidays = { ...RU_HOLIDAYS }
        }
      }

      return merged
    } catch (e) {
      console.error('load failed', e)
      const fresh = structuredClone(DEFAULT_DATA)
      if (typeof RU_HOLIDAYS !== 'undefined') fresh.holidays = { ...RU_HOLIDAYS }
      return fresh
    }
  },

  save(data) {
    data.updatedAt = new Date().toISOString()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    this._scheduleSync(data)
    return data
  },

  reset() {
    localStorage.removeItem(STORAGE_KEY)
  },

  _scheduleSync(data) {
    if (typeof Drive === 'undefined' || !Drive.isReady() || !Drive.isAuthorized()) return
    clearTimeout(this._syncTimer)
    this._syncTimer = setTimeout(() => this._doUpload(data), 2000)
  },

  async _doUpload(data) {
    if (this._syncInFlight) return
    this._syncInFlight = true
    try {
      await Drive.upload(data)
      if (typeof onSyncStatus === 'function') onSyncStatus('ok')
    } catch (e) {
      console.warn('auto-sync failed', e)
      if (typeof onSyncStatus === 'function') onSyncStatus('error', e)
    } finally {
      this._syncInFlight = false
    }
  },

  async syncNow(localData) {
    if (!Drive.isReady()) throw new Error('Google SDK не загружен — подождите или проверьте интернет')
    if (!Drive.isAuthorized()) await Drive.requestToken('consent')

    const remote = await Drive.download()
    if (!remote) {
      await Drive.upload(localData)
      return { direction: 'upload', data: localData }
    }

    const localTime = localData.updatedAt ? new Date(localData.updatedAt).getTime() : 0
    const remoteTime = remote.updatedAt ? new Date(remote.updatedAt).getTime() : 0

    if (remoteTime > localTime) return { direction: 'download', data: remote }
    if (localTime > remoteTime) {
      await Drive.upload(localData)
      return { direction: 'upload', data: localData }
    }
    return { direction: 'equal', data: localData }
  }
}