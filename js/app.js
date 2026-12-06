// ============================================================
// app.js — UI
// ============================================================

const CURRENT_MONTH_KEY = 'salary_current_month'

let state = Storage.load()
let currentMonth = localStorage.getItem(CURRENT_MONTH_KEY) || formatMonthKey(new Date())
let showRemainingWithTax = false

// ---------- Утилиты ----------
function formatMonthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function isoDate(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString('ru-RU', { month: 'long', year: 'numeric' })
}
function shiftMonth(key, delta) {
  const [y, m] = key.split('-').map(Number)
  return formatMonthKey(new Date(y, m - 1 + delta, 1))
}
function setCurrentMonth(key) {
  currentMonth = key
  localStorage.setItem(CURRENT_MONTH_KEY, key)
}
function ensureMonth(key) {
  if (!state.months[key]) {
    state.months[key] = {
      grossSalary: null, vacationRate: null,
      days: [], officialPayments: [], unofficialPayments: []
    }
  }
  return state.months[key]
}
function saveAndRender() { Storage.save(state); render() }
function saveOnly() { Storage.save(state) }

function fmt(n) {
  return (n ?? 0).toLocaleString('ru-RU', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  })
}
function fmtHours(n) {
  if (n == null) return '0'
  const r = Math.round((n + Number.EPSILON) * 100) / 100
  return Number.isInteger(r) ? String(r) : String(r).replace('.', ',')
}
function parseNum(str) {
  if (str == null) return NaN
  const s = String(str).trim().replace(',', '.').replace(/\s/g, '')
  if (s === '') return NaN
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v
    else if (k === 'style') node.style.cssText = v
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v)
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
  }
  return node
}
function todayISO() { return isoDate(new Date()) }

function collapsibleSection(key, title, contentFrag) {
  const collapsed = state.settings.uiCollapsed?.[key] || false
  const section = el('section', { class: 'collapsible' + (collapsed ? ' collapsed' : '') })

  const header = el('div', { class: 'collapsible-header' },
    el('h2', {}, title),
    el('button', {
      class: 'collapse-toggle',
      title: collapsed ? 'Развернуть' : 'Свернуть',
      onclick: () => {
        if (!state.settings.uiCollapsed) state.settings.uiCollapsed = {}
        state.settings.uiCollapsed[key] = !state.settings.uiCollapsed[key]
        saveAndRender()
      }
    }, collapsed ? '▸' : '▾')
  )
  section.appendChild(header)

  if (!collapsed) {
    const body = el('div', { class: 'collapsible-body' })
    body.appendChild(contentFrag)
    section.appendChild(body)
  }

  return section
}

function wrapSection(frag) {
  const s = document.createElement('section')
  s.appendChild(frag)
  return s
}

// ---------- Наследование ----------
function resolveMonthlyField(monthKey, field, fallback) {
  if (state.months[monthKey]?.[field] != null) return state.months[monthKey][field]
  let [y, m] = monthKey.split('-').map(Number)
  for (let i = 0; i < 24; i++) {
    m--; if (m === 0) { m = 12; y-- }
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (state.months[key]?.[field] != null) return state.months[key][field]
  }
  return fallback
}
function inheritedFromLabel(monthKey, field) {
  let [y, m] = monthKey.split('-').map(Number)
  for (let i = 0; i < 24; i++) {
    m--; if (m === 0) { m = 12; y-- }
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (state.months[key]?.[field] != null) return key
  }
  return null
}

// ---------- Рабочие дни ----------
function countWorkDays(year, month, holidays) {
  let count = 0
  const d = new Date(year, month - 1, 1)
  while (d.getMonth() === month - 1) {
    const dow = d.getDay()
    const iso = isoDate(d)
    if (dow !== 0 && dow !== 6 && !holidays[iso]) count++
    d.setDate(d.getDate() + 1)
  }
  return count
}

// ---------- Главный рендер ----------
function render() {
  const month = ensureMonth(currentMonth)
  const grossSalary = resolveMonthlyField(currentMonth, 'grossSalary', state.settings.grossSalary)
  const vacationRate = resolveMonthlyField(currentMonth, 'vacationRate', state.settings.vacationRate)
  const [y, m] = currentMonth.split('-').map(Number)
  const workDays = countWorkDays(y, m, state.holidays)

  const result = calculateMonth({
    days: month.days, trips: state.trips, settings: state.settings,
    officialPayments: month.officialPayments,
    unofficialPayments: month.unofficialPayments,
    workDaysInMonth: workDays,
    grossSalary, vacationRate
  })

  document.getElementById('month-label').textContent = monthLabel(currentMonth)
  document.getElementById('calendar-block').replaceChildren(renderCalendar(month, result, workDays))
  document.getElementById('side-block').replaceChildren(
    collapsibleSection('pdfSettings', 'Настройки PDF', renderPdfSettings()),
    collapsibleSection('monthSettings', 'Настройки месяца', renderSettings(month, grossSalary, vacationRate)),
    collapsibleSection('payments', 'Выплаты', renderPayments(month)),
    wrapSection(renderSummary(result, workDays))
  )
}

// ---------- Настройки PDF ----------
function renderPdfSettings() {
  const frag = document.createDocumentFragment()

  // ФИО
  frag.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Фамилия и инициалы'),
    el('input', {
      type: 'text',
      placeholder: 'Иванов И.И.',
      value: state.settings.employeeName || '',
      oninput: (e) => { state.settings.employeeName = e.target.value; saveOnly() },
      onchange: () => saveAndRender()
    }),
    el('div', { class: 'hint' }, 'Будет отображаться в PDF')
  ))

  // Количество колонок в PDF
  frag.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Колонок в PDF'),
    el('select', {
      onchange: (e) => {
        state.settings.pdfColumns = Number(e.target.value) || 3
        saveAndRender()
      }
    },
      el('option', { value: '1', selected: state.settings.pdfColumns === 1 }, '1 колонка'),
      el('option', { value: '2', selected: state.settings.pdfColumns === 2 }, '2 колонки'),
      el('option', { value: '3', selected: state.settings.pdfColumns === 3 }, '3 колонки')
    )
  ))

  return frag
}

// ---------- Блок настроек ----------
function renderSettings(month, grossSalary, vacationRate) {
  const frag = document.createDocumentFragment()
  frag.appendChild(el('h2', {}, 'Настройки месяца'))

  const gInherit = inheritedFromLabel(currentMonth, 'grossSalary')
  const vInherit = inheritedFromLabel(currentMonth, 'vacationRate')

  const grid = el('div', { class: 'settings-grid' })

  grid.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Оклад (gross), ₽'),
    moneyInput({
      value: month.grossSalary,
      placeholder: String(grossSalary),
      nullable: true,
      onInput: (v) => { month.grossSalary = v; saveOnly() },
      onChange: () => saveAndRender()
    }),
    el('div', { class: 'hint' },
      month.grossSalary == null
        ? (gInherit
            ? `наследуется: ${fmt(resolveMonthlyField(currentMonth,'grossSalary',state.settings.grossSalary))} ₽ из ${gInherit}`
            : `по умолчанию: ${fmt(state.settings.grossSalary)} ₽`)
        : el('button', { class: 'link-btn',
            onclick: () => { month.grossSalary = null; saveAndRender() } }, 'сбросить к наследованию')
    )
  ))

  grid.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Ставка отпускного дня, ₽'),
    moneyInput({
      value: month.vacationRate,
      placeholder: String(vacationRate),
      nullable: true,
      onInput: (v) => { month.vacationRate = v; saveOnly() },
      onChange: () => saveAndRender()
    }),
    el('div', { class: 'hint' },
      month.vacationRate == null
        ? (vInherit
            ? `наследуется: ${fmt(resolveMonthlyField(currentMonth,'vacationRate',state.settings.vacationRate))} ₽ из ${vInherit}`
            : `по умолчанию: ${fmt(state.settings.vacationRate)} ₽`)
        : el('button', { class: 'link-btn',
            onclick: () => { month.vacationRate = null; saveAndRender() } }, 'сбросить к наследованию')
    )
  ))

  frag.appendChild(grid)
  frag.appendChild(renderHolidaysEditor())
  return frag
}

// ---------- Редактор праздников ----------
function renderHolidaysEditor() {
  const box = el('details', { class: 'holidays-editor' })
  box.appendChild(el('summary', {}, 'Праздники месяца'))

  const prefix = `${currentMonth}-`
  const monthHolidays = Object.entries(state.holidays)
    .filter(([iso]) => iso.startsWith(prefix))
    .sort(([a], [b]) => a.localeCompare(b))

  if (!monthHolidays.length) {
    box.appendChild(el('div', { class: 'hint', style: 'margin-top:8px' }, 'Нет праздников в этом месяце'))
  } else {
    monthHolidays.forEach(([iso, name]) => {
      const dateLabel = new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
      box.appendChild(el('div', { class: 'holiday-row' },
        el('span', { class: 'holiday-date' }, dateLabel),
        el('input', {
          type: 'text', value: name, placeholder: 'Название',
          oninput: (e) => { state.holidays[iso] = e.target.value; saveOnly() },
          onchange: () => saveAndRender()
        }),
        el('button', {
          class: 'link-btn danger',
          onclick: () => { delete state.holidays[iso]; saveAndRender() }
        }, '✕')
      ))
    })
  }

  const dateInput = el('input', { type: 'date', value: `${currentMonth}-01` })
  const nameInput = el('input', { type: 'text', placeholder: 'Название (необязательно)' })
  box.appendChild(el('div', { class: 'holiday-add' },
    dateInput,
    nameInput,
    el('button', {
      class: 'btn btn-primary',
      onclick: () => {
        const iso = dateInput.value
        if (!iso) return
        if (!iso.startsWith(prefix)) setCurrentMonth(iso.slice(0, 7))
        state.holidays[iso] = nameInput.value.trim() || 'Праздник'
        saveAndRender()
      }
    }, '+ Добавить')
  ))

  return box
}

// ---------- Календарь ----------
function renderCalendar(month, result, workDays) {
  const frag = document.createDocumentFragment()
  frag.appendChild(el('h2', {}, `Календарь месяца · ${workDays} раб. дн.`))

  const [y, m] = currentMonth.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const daysInMonth = new Date(y, m, 0).getDate()
  const startDow = (first.getDay() + 6) % 7

  const grid = el('div', { class: 'calendar' })
  ;['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(d =>
    grid.appendChild(el('div', { class: 'cal-dow' }, d))
  )

  for (let i = 0; i < startDow; i++) {
    grid.appendChild(el('div', { class: 'cal-day empty' }))
  }

  const today = todayISO()
  const ctx = {
    dailyBase: result.dailyBase,
    hourlyBase: result.hourlyBase,
    trips: state.trips,
    vacationRate: resolveMonthlyField(currentMonth, 'vacationRate', state.settings.vacationRate),
    settings: state.settings
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${currentMonth}-${String(day).padStart(2, '0')}`
    const existing = month.days.find(d => d.date === iso)
    const isHoliday = !!state.holidays[iso]

    const cls = ['cal-day']
    if (iso === today) cls.push('today')
    if (isHoliday) cls.push('holiday')
    if (existing) cls.push('type-' + existing.type)
    else cls.push('type-empty')

    const cell = el('div', { class: cls.join(' '), onclick: () => openDayEditor(iso) })
    cell.appendChild(el('span', { class: 'num' }, String(day)))
    if (isHoliday) {
      cell.appendChild(el('span', { class: 'cal-holiday-mark', title: state.holidays[iso] }, 'празд.'))
    }

    if (existing) {
      const badges = el('div', { class: 'badges' })
      if (existing.type === 'workday' || existing.type === 'weekend_work' || existing.type === 'trip') {
        const d = calcDayDetails(existing, ctx)
        const total = round2(existing.hours || 0)
        if (d.overtimeHours > 0) {
          badges.appendChild(el('span', { class: 'badge' }, fmtHours(d.normalHours)))
          badges.appendChild(el('span', { class: 'badge badge-ot' }, '+' + fmtHours(d.overtimeHours)))
          badges.appendChild(el('span', { class: 'badge badge-total' }, fmtHours(total)))
        } else {
          badges.appendChild(el('span', { class: 'badge badge-total' }, fmtHours(total) + 'ч'))
        }
        if (d.total !== 0) {
          badges.appendChild(el('span', { class: 'badge badge-money' }, fmt(d.total) + ' ₽'))
        }
      } else if (existing.type === 'vacation') {
        badges.appendChild(el('span', { class: 'badge badge-text' }, 'отп'))
        const d = calcDayDetails(existing, ctx)
        if (d.total !== 0) {
          badges.appendChild(el('span', { class: 'badge badge-money' }, fmt(d.total) + ' ₽'))
        }
      } else if (existing.type === 'vacation_unpaid') {
        badges.appendChild(el('span', { class: 'badge badge-text' }, 'б/с'))
      }
      cell.appendChild(badges)
    }

    grid.appendChild(cell)
  }

  frag.appendChild(grid)
  return frag
}

// ---------- Модалка редактора дня ----------
function openDayEditor(iso, draft = null) {
  const month = ensureMonth(currentMonth)
  const existing = month.days.find(d => d.date === iso)

  const dow = new Date(iso + 'T00:00:00').getDay()
  const isWeekend = (dow === 0 || dow === 6)
  const isHoliday = !!state.holidays[iso]
  const defaultType = (isWeekend || isHoliday) ? 'weekend_work' : 'workday'

  const day = draft
    ? { ...draft }
    : existing
      ? { ...existing }
      : { date: iso, type: defaultType, hours: 8, tripId: null,
          vacationRateOverride: null, overtimeRateOverride: null,
          overtimeHoursOverride: null, dayRateOverride: null, hourlyRateOverride: null }

  if (day.type === '') day.type = null

  const root = document.getElementById('modal-root')
  const backdrop = el('div', { class: 'modal-backdrop', onclick: (e) => {
    if (e.target === backdrop) closeModal()
  }})
  const modal = el('div', { class: 'modal' })
  backdrop.appendChild(modal)
  root.replaceChildren(backdrop)

  const close = () => closeModal()
  const dateLabel = new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long'
  })
  modal.appendChild(el('h2', {}, dateLabel))

  modal.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Тип дня'),
    el('select', {
      onchange: (e) => {
        day.type = e.target.value || null
        if (day.type === 'vacation' || day.type === 'vacation_unpaid') day.hours = 0
        if (day.type === 'trip') {
          if (!day.tripId && state.trips[0]) day.tripId = state.trips[0].id
          if (!day.hours) day.hours = state.settings.tripOvertimeThreshold
        }
        if ((day.type === 'workday' || day.type === 'weekend_work') && !day.hours) day.hours = 8
        if (day.type !== 'workday' && day.type !== 'trip') day.overtimeHoursOverride = null
        if (day.type !== 'trip') day.dayRateOverride = null
        if (day.type !== 'weekend_work') day.hourlyRateOverride = null
        openDayEditor(iso, day)
      }
    },
      el('option', { value: 'workday',       selected: day.type === 'workday' },       'Рабочий день'),
      el('option', { value: 'weekend_work',  selected: day.type === 'weekend_work' },  'Работа в выходной'),
      el('option', { value: 'trip',          selected: day.type === 'trip' },          'Командировка'),
      el('option', { value: 'vacation',      selected: day.type === 'vacation' },      'Отпуск (оплачиваемый)'),
      el('option', { value: 'vacation_unpaid', selected: day.type === 'vacation_unpaid' }, 'Отпуск (за свой счёт)'),
      el('option', { value: '',              selected: !day.type },                    '— не задан —')
    )
  ))

  let dayRateInput = null
  let dayRateBox = null
  if (day.type === 'trip') {
    if (state.trips.length) {
      modal.appendChild(el('div', { class: 'field-row' },
        el('label', {}, 'Командировка'),
        el('select', { onchange: (e) => { day.tripId = e.target.value; updatePreview() } },
          ...state.trips.map(t =>
            el('option', { value: t.id, selected: day.tripId === t.id },
              `${t.name} (${fmt(t.pricePerDay)} ₽/день)`)
          ))
      ))
    } else {
      modal.appendChild(el('div', { class: 'hint' },
        'Нет командировок. Добавьте их в настройках.'
      ))
    }

    dayRateInput = el('input', {
      type: 'number', min: '0', step: '0.01',
      value: day.dayRateOverride ?? '',
      placeholder: 'авто',
      oninput: (e) => {
        const raw = e.target.value.trim()
        if (raw === '') day.dayRateOverride = null
        else { const v = parseNum(raw); if (!Number.isNaN(v)) day.dayRateOverride = v }
        updatePreview()
      }
    })
    dayRateBox = el('div', { class: 'field-row' },
      el('label', {}, 'Ставка за день, ₽'),
      dayRateInput,
      el('div', { class: 'hint' },
        el('button', {
          class: 'link-btn', type: 'button',
          onclick: () => {
            day.dayRateOverride = null
            dayRateInput.value = ''
            updatePreview()
          }
        }, 'сбросить к авто')
      )
    )
    modal.appendChild(dayRateBox)
  }

  let hourlyRateInput = null
  let hourlyRateBox = null
  if (day.type === 'weekend_work') {
    hourlyRateInput = el('input', {
      type: 'number', min: '0', step: '0.01',
      value: day.hourlyRateOverride ?? '',
      placeholder: 'авто',
      oninput: (e) => {
        const raw = e.target.value.trim()
        if (raw === '') day.hourlyRateOverride = null
        else { const v = parseNum(raw); if (!Number.isNaN(v)) day.hourlyRateOverride = v }
        updatePreview()
      }
    })
    hourlyRateBox = el('div', { class: 'field-row' },
      el('label', {}, 'Ставка за час, ₽'),
      hourlyRateInput,
      el('div', { class: 'hint' },
        el('button', {
          class: 'link-btn', type: 'button',
          onclick: () => {
            day.hourlyRateOverride = null
            hourlyRateInput.value = ''
            updatePreview()
          }
        }, 'сбросить к авто')
      )
    )
    modal.appendChild(hourlyRateBox)
  }

  const hoursDisabled = !day.type || day.type === 'vacation' || day.type === 'vacation_unpaid'
  const hoursInput = el('input', {
    type: 'number', min: '0', step: '0.5',
    value: day.hours ?? 0,
    disabled: hoursDisabled ? '' : undefined,
    oninput: (e) => {
      const v = parseNum(e.target.value)
      if (!Number.isNaN(v)) { day.hours = v; updatePreview() }
    }
  })
  modal.appendChild(el('div', { class: 'field-row' },
    el('label', {}, 'Отработано часов'), hoursInput
  ))

  const canEditOT = day.type === 'workday' || day.type === 'trip'
  const otHoursInput = el('input', {
    type: 'number', min: '0', step: '0.01',
    value: day.overtimeHoursOverride ?? '',
    placeholder: 'авто',
    oninput: (e) => {
      const raw = e.target.value.trim()
      if (raw === '') day.overtimeHoursOverride = null
      else { const v = parseNum(raw); if (!Number.isNaN(v)) day.overtimeHoursOverride = v }
      updatePreview()
    }
  })
  const otHoursBox = el('div', { class: 'field-row' })
  if (canEditOT) {
    otHoursBox.appendChild(el('label', {}, 'Переработка, ч'))
    otHoursBox.appendChild(otHoursInput)
    otHoursBox.appendChild(el('div', { class: 'hint' },
      el('button', {
        class: 'link-btn', type: 'button',
        onclick: () => {
          day.overtimeHoursOverride = null
          otHoursInput.value = ''
          updatePreview()
        }
      }, 'сбросить к авто')
    ))
  }
  modal.appendChild(otHoursBox)

  const hoursInfoBox = el('div', { style: 'margin:12px 0' })
  modal.appendChild(hoursInfoBox)

  const otRateInput = el('input', {
    type: 'number', min: '0', step: '0.01',
    value: day.overtimeRateOverride ?? '',
    placeholder: 'авто',
    oninput: (e) => {
      const raw = e.target.value.trim()
      if (raw === '') day.overtimeRateOverride = null
      else { const v = parseNum(raw); if (!Number.isNaN(v)) day.overtimeRateOverride = v }
      updatePreview()
    }
  })
  const otRateBox = el('div', { class: 'field-row' },
    el('label', {}, 'Ставка переработки, ₽/час'),
    otRateInput,
    el('div', { class: 'hint' },
      el('button', {
        class: 'link-btn', type: 'button',
        onclick: () => {
          day.overtimeRateOverride = null
          otRateInput.value = ''
          updatePreview()
        }
      }, 'сбросить к авто')
    )
  )
  modal.appendChild(otRateBox)

  const payBox = el('div')
  modal.appendChild(payBox)

  function updatePreview() {
    const ctx = {
      dailyBase: result_dailyBase(),
      hourlyBase: result_hourlyBase(),
      trips: state.trips,
      vacationRate: resolveMonthlyField(currentMonth, 'vacationRate', state.settings.vacationRate),
      settings: state.settings
    }

    if (!day.type) {
      hoursInfoBox.replaceChildren()
      payBox.replaceChildren()
      otRateBox.style.display = 'none'
      otHoursBox.style.display = 'none'
      if (dayRateBox) dayRateBox.style.display = 'none'
      if (hourlyRateBox) hourlyRateBox.style.display = 'none'
      return
    }

    const details = calcDayDetails(day, ctx)
    const canOT = day.type === 'workday' || day.type === 'trip'

    otHoursBox.style.display = canOT ? '' : 'none'

    if (canOT) {
      let autoOT
      if (day.type === 'workday') {
        const raw = round2(Math.max(0, (day.hours || 0) - 8))
        autoOT = raw > 0.25 ? raw : 0
      } else {
        const thr = state.settings.tripOvertimeThreshold
        const raw = round2(Math.max(0, (day.hours || 0) - thr))
        autoOT = raw > 0.25 ? raw : 0
      }
      otHoursInput.placeholder = `авто (${fmtHours(autoOT)})`
    }

    if (day.type === 'trip' && dayRateInput && dayRateBox) {
      const t = state.trips.find(x => x.id === day.tripId)
      const autoPrice = (t?.pricePerDay ?? state.settings.tripDefaultPrice)
      dayRateInput.placeholder = `авто (${fmt(autoPrice)})`
      dayRateBox.style.display = ''
    } else if (dayRateBox) {
      dayRateBox.style.display = 'none'
    }

    if (day.type === 'weekend_work' && hourlyRateInput && hourlyRateBox) {
      const autoRate = floor2(ctx.hourlyBase * state.settings.weekendCoeff)
      hourlyRateInput.placeholder = `авто (${fmt(autoRate)})`
      hourlyRateBox.style.display = ''
    } else if (hourlyRateBox) {
      hourlyRateBox.style.display = 'none'
    }

    const hasOT = details.overtimeHours > 0
    otRateBox.style.display = hasOT ? '' : 'none'
    if (hasOT) {
      const autoRate = day.type === 'trip'
        ? (() => {
            const t = state.trips.find(x => x.id === day.tripId)
            const price = (day.dayRateOverride != null)
              ? day.dayRateOverride
              : (t?.pricePerDay ?? state.settings.tripDefaultPrice)
            return floor2((price / state.settings.tripOvertimeThreshold) * state.settings.overtimeTripCoeff)
          })()
        : floor2(ctx.hourlyBase * state.settings.overtimeWeekdayCoeff)
      otRateInput.placeholder = `авто (${fmt(autoRate)})`
    }

    hoursInfoBox.replaceChildren()
    if (canOT) {
      const totalH = round2(day.hours || 0)
      hoursInfoBox.appendChild(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--text-dim)' },
        el('span', {}, 'Всего часов'), el('span', {}, fmtHours(totalH) + ' ч')))
      if (hasOT) {
        hoursInfoBox.appendChild(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--text-dim)' },
          el('span', {}, 'Из них норма'), el('span', {}, fmtHours(details.normalHours) + ' ч')))
        hoursInfoBox.appendChild(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--warn)' },
          el('span', {}, 'Из них переработка'), el('span', {}, fmtHours(details.overtimeHours) + ' ч')))
      }
    }

    payBox.replaceChildren()
    const rows = []
    rows.push(el('div', { class: 'summary-row total' },
      el('span', {}, 'Оплата за день (gross)'),
      el('span', {}, `${fmt(details.total)} ₽`)
    ))

    if (canOT && hasOT) {
      rows.push(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--text-dim)' },
        el('span', {}, 'Норма'), el('span', {}, `${fmt(details.normal)} ₽`)))
      rows.push(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--warn)' },
        el('span', {}, `Переработка (${fmtHours(details.overtimeHours)} ч × ${fmt(details.overtimeRate)} ₽)`),
        el('span', {}, `${fmt(details.overtimePay)} ₽`)))
    }

    if (day.type === 'weekend_work') {
      rows.push(el('div', { class: 'summary-row', style: 'font-size:13px;color:var(--text-dim)' },
        el('span', {}, `${fmtHours(details.normalHours)} ч × ${fmt(details.hourlyRate)} ₽/час`),
        el('span', {}, `${fmt(details.total)} ₽`)))
    }

    payBox.appendChild(el('div', {}, ...rows))
  }

  updatePreview()

  const actions = el('div', { class: 'modal-actions' })
  if (existing) {
    actions.appendChild(el('button', {
      class: 'btn btn-danger',
      onclick: () => {
        const idx = month.days.findIndex(d => d.date === iso)
        if (idx >= 0) month.days.splice(idx, 1)
        close(); saveAndRender()
      }
    }, 'Удалить'))
  }
  actions.appendChild(el('button', { class: 'btn', onclick: close }, 'Отмена'))
  actions.appendChild(el('button', {
    class: 'btn btn-primary',
    onclick: () => {
      if (!day.type) {
        if (existing) {
          const idx = month.days.findIndex(d => d.date === iso)
          if (idx >= 0) month.days.splice(idx, 1)
        }
        close(); saveAndRender(); return
      }
      const idx = month.days.findIndex(d => d.date === iso)
      if (idx >= 0) month.days[idx] = day
      else month.days.push(day)
      close(); saveAndRender()
    }
  }, 'Сохранить'))
  modal.appendChild(actions)
}

function getPrevMonthRemaining() {
  const prevKey = shiftMonth(currentMonth, -1)
  if (!state.months[prevKey]) return 0
  const month = state.months[prevKey]
  const grossSalary = resolveMonthlyField(prevKey, 'grossSalary', state.settings.grossSalary)
  const vacationRate = resolveMonthlyField(prevKey, 'vacationRate', state.settings.vacationRate)
  const [y, m] = prevKey.split('-').map(Number)
  const workDays = countWorkDays(y, m, state.holidays)
  const result = calculateMonth({
    days: month.days, trips: state.trips, settings: state.settings,
    officialPayments: month.officialPayments,
    unofficialPayments: month.unofficialPayments,
    workDaysInMonth: workDays,
    grossSalary, vacationRate
  })
  return result.remainingGross
}

function result_dailyBase() {
  const [y, m] = currentMonth.split('-').map(Number)
  const wd = countWorkDays(y, m, state.holidays)
  const gs = resolveMonthlyField(currentMonth, 'grossSalary', state.settings.grossSalary)
  return floor2(gs / wd)
}
function result_hourlyBase() { return floor2(result_dailyBase() / 8) }
function closeModal() { document.getElementById('modal-root').replaceChildren() }

// ---------- Выплаты ----------
function renderPayments(month) {
  const frag = document.createDocumentFragment()
  frag.appendChild(el('h2', {}, 'Выплаты'))
  frag.appendChild(renderPaymentList('Официальные (на руки)', month.officialPayments,
    (item) => { month.officialPayments.push(item); saveAndRender() },
    (idx) => { month.officialPayments.splice(idx, 1); saveAndRender() }))
  frag.appendChild(renderPaymentList('Неофициальные', month.unofficialPayments,
    (item) => { month.unofficialPayments.push(item); saveAndRender() },
    (idx) => { month.unofficialPayments.splice(idx, 1); saveAndRender() }))
  return frag
}

function renderPaymentList(title, list, onAdd, onRemove) {
  const block = el('div', { class: 'payment-list' })
  block.appendChild(el('h3', {}, title))
  if (!list.length) {
    block.appendChild(el('div', { class: 'hint' }, 'Нет выплат'))
  } else {
    list.forEach((p, idx) => {
      block.appendChild(el('div', { class: 'payment-row' },
        el('input', { type: 'date', value: p.date || '',
          onchange: (e) => { p.date = e.target.value; saveAndRender() } }),
        moneyInput({
          value: p.amount ?? 0,
          onInput: (v) => { p.amount = v ?? 0; saveOnly() },
          onChange: () => saveAndRender()
        }),
        el('input', { type: 'text', placeholder: 'Комментарий', value: p.comment || '',
          oninput: (e) => { p.comment = e.target.value; saveOnly() },
          onchange: () => saveAndRender() }),
        el('button', { class: 'link-btn danger', onclick: () => onRemove(idx) }, '✕')
      ))
    })
  }
  block.appendChild(el('button', {
    class: 'btn', style: 'margin-top:8px',
    onclick: () => onAdd({ date: todayISO(), amount: 0, comment: '' })
  }, '+ Добавить'))
  return block
}

// ---------- Ввод выплат ----------
function moneyInput({ value, placeholder, nullable = false, onInput, onChange }) {
  const isEmpty = (v) => v == null || v === 0
  return el('input', {
    type: 'text',
    inputmode: 'decimal',
    placeholder: placeholder ?? '0,00',
    value: isEmpty(value) ? '' : fmt(value),
    onfocus: (e) => {
      const v = parseNum(e.target.value)
      if (isEmpty(v) || Number.isNaN(v)) e.target.value = ''
      else e.target.value = String(v).replace('.', ',')
    },
    oninput: (e) => {
      const raw = e.target.value.trim()
      if (raw === '') { onInput(nullable ? null : 0); return }
      const v = parseNum(raw)
      if (!Number.isNaN(v)) onInput(v)
    },
    onblur: (e) => {
      const raw = e.target.value.trim()
      if (raw === '') {
        e.target.value = ''
        onInput(nullable ? null : 0)
      } else {
        const v = parseNum(raw)
        if (!Number.isNaN(v)) {
          e.target.value = isEmpty(v) ? '' : fmt(v)
          onInput(v)
        }
      }
      onChange && onChange()
    },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() }
  })
}

// ---------- Сводка ----------
function renderSummary(r, workDays, prevRemaining) {
  const frag = document.createDocumentFragment()
  frag.appendChild(el('h2', {}, 'Сводка месяца'))
  const row = (label, value, cls = '') =>
    el('div', { class: 'summary-row ' + cls }, el('span', {}, label), el('span', {}, value))

  frag.appendChild(row('План месяца', `${fmt(r.planGross)} ₽`))
  frag.appendChild(row('Рабочих дней в месяце', String(workDays)))
  frag.appendChild(row('Отработано часов', `${fmtHours(r.totalHours)} ч`))
  frag.appendChild(row('Получено официально (на руки)', `${fmt(r.officialTakeHome)} ₽`))
  frag.appendChild(row('  └ начислено', `${fmt(r.officialGross)} ₽`))
  frag.appendChild(row('  └ из них НДФЛ', `${fmt(r.ndfl)} ₽`))
  frag.appendChild(row('Получено неофициально', `${fmt(r.unofficialReceived)} ₽`))
  frag.appendChild(row('Итого получено (до вычета)', `${fmt(r.receivedGross)} ₽`))

  const receivedTakeHome = floor2(r.receivedGross - r.ndfl)
  frag.appendChild(row('Итого получено (после вычета)', `${fmt(receivedTakeHome)} ₽`))

  frag.appendChild(row('К получению',
    `${r.remainingGross < 0 ? '−' : ''}${fmt(Math.abs(r.remainingGross))} ₽`,
    'total' + (r.remainingGross < 0 ? ' negative' : '')))

  frag.appendChild(row('Остаток/задолженность за предыдущий месяц',
    `${prevRemaining < 0 ? '−' : ''}${fmt(Math.abs(prevRemaining))} ₽`,
    prevRemaining < 0 ? 'negative' : ''))

  const totalDue = floor2(r.remainingGross + prevRemaining)
  frag.appendChild(row('Итого к получению',
    `${totalDue < 0 ? '−' : ''}${fmt(Math.abs(totalDue))} ₽`,
    'total' + (totalDue < 0 ? ' negative' : '')))

  frag.appendChild(el('div', { class: 'hint', style: 'margin-top:8px' },
    el('button', {
      class: 'link-btn',
      onclick: () => { showRemainingWithTax = !showRemainingWithTax; render() }
    }, showRemainingWithTax ? 'скрыть расчёт с налогами' : '⚙ показать с налогами')
  ))
  if (showRemainingWithTax) {
    frag.appendChild(row('  └ если бы остаток был официальным', `${fmt(r.remainingWithTax)} ₽ на руки`))
  }

  frag.appendChild(renderBar(r))
  return frag
}

function renderBar(r) {
  const total = Math.max(r.planGross, r.receivedGross, 1)
  const seg = (amount, cls) => {
    const w = Math.max(0, Math.min(100, (amount / total) * 100))
    return el('div', { class: 'bar-seg ' + cls, style: `width:${w}%` })
  }
  const bar = el('div', { class: 'bar' })
  if (r.officialGross > 0) bar.appendChild(seg(r.officialGross, 'bar-official'))
  if (r.unofficialReceived > 0) bar.appendChild(seg(r.unofficialReceived, 'bar-unofficial'))
  if (r.remainingGross > 0) bar.appendChild(seg(r.remainingGross, 'bar-remaining'))

  const legend = el('div', { class: 'legend' },
    el('span', {}, el('i', { class: 'dot bar-official' }), ` офиц. ${fmt(r.officialGross)}`),
    el('span', {}, el('i', { class: 'dot bar-unofficial' }), ` неофиц. ${fmt(r.unofficialReceived)}`),
    el('span', {}, el('i', { class: 'dot bar-remaining' }), ` остаток ${fmt(Math.max(0, r.remainingGross))}`)
  )
  return el('div', {}, bar, legend)
}

// ---------- Выгрузка в PDF -----------
document.getElementById('pdf-btn').addEventListener('click', () => {
  const month = ensureMonth(currentMonth)
  const [y, m] = currentMonth.split('-').map(Number)
  const workDays = countWorkDays(y, m, state.holidays)
  try {
    exportMonthToPdf(currentMonth, state, workDays)
  } catch (e) {
    console.error(e)
    alert('Ошибка формирования PDF: ' + e.message)
  }
})

// ---------- Синхронизация ----------
function onSyncStatus(status, err) {
  const btn = document.getElementById('sync-btn')
  if (!btn) return
  btn.classList.remove('ok', 'error')
  if (status === 'ok') btn.classList.add('ok')
  if (status === 'error') btn.classList.add('error')
}

document.getElementById('sync-btn').addEventListener('click', async () => {
  const btn = document.getElementById('sync-btn')
  btn.classList.add('syncing')
  btn.classList.remove('ok', 'error')
  try {
    if (!Drive.isReady()) {
      alert('Google SDK ещё не загружен. Подождите пару секунд или проверьте интернет.')
      return
    }
    const result = await Storage.syncNow(state)
    if (result.direction === 'download') {
      state = result.data
      Storage.save(state)
      render()
      alert('Данные загружены из облака')
    } else if (result.direction === 'upload') {
      alert('Данные отправлены в облако')
    } else {
      alert('Уже синхронизировано')
    }
    btn.classList.add('ok')
  } catch (e) {
    console.error(e)
    btn.classList.add('error')
    alert('Ошибка синхронизации: ' + e.message)
  } finally {
    btn.classList.remove('syncing')
  }
})

// ---------- Навигация ----------
document.getElementById('prev-month').addEventListener('click', () => {
  setCurrentMonth(shiftMonth(currentMonth, -1)); render()
})
document.getElementById('next-month').addEventListener('click', () => {
  setCurrentMonth(shiftMonth(currentMonth, +1)); render()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal()
})

// ---------- Инициализация Google SDK ----------
window.addEventListener('load', () => {
  if (Drive.isReady()) Drive.init()
})

// ---------- Старт ----------
render()