// ============================================================
// calc.js — расчёт зарплаты.
// Деньги: floor2 (вниз до копеек). Часы: round2 (до сотых).
// ============================================================

function floor2(x) { return Math.floor((x + 1e-9) * 100) / 100 }
function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100 }
function sumAmounts(arr) { return arr.reduce((s, p) => s + (p.amount || 0), 0) }

const OT_THRESHOLD_TOLERANCE = 0.25

function calcDayDetails(day, ctx) {
  const { hourlyBase, trips, vacationRate, settings } = ctx
  const hours = round2(day.hours || 0)

  if (day.type === 'workday') {
    const threshold = 8
    let otHours
    if (day.overtimeHoursOverride != null) {
      otHours = round2(Math.min(Math.max(0, day.overtimeHoursOverride), hours))
    } else {
      const otRaw = round2(Math.max(0, hours - threshold))
      otHours = otRaw > OT_THRESHOLD_TOLERANCE ? otRaw : 0
    }
    const normalHours = round2(hours - otHours)

    const normal = floor2(normalHours * hourlyBase)
    let otRate = 0
    if (otHours > 0) {
      otRate = day.overtimeRateOverride != null
        ? floor2(day.overtimeRateOverride)
        : floor2(hourlyBase * settings.overtimeWeekdayCoeff)
    }
    const overtimePay = floor2(otHours * otRate)
    return {
      total: floor2(normal + overtimePay),
      normal, normalHours,
      overtimeHours: otHours, overtimeRate: otRate, overtimePay
    }
  }

  if (day.type === 'weekend_work') {
    const rate = day.hourlyRateOverride != null
      ? floor2(day.hourlyRateOverride)
      : floor2(hourlyBase * settings.weekendCoeff)
    const pay = floor2(hours * rate)
    return {
      total: pay, normal: pay, normalHours: hours,
      overtimeHours: 0, overtimeRate: 0, overtimePay: 0,
      hourlyRate: rate
    }
  }

  if (day.type === 'trip') {
    const trip = trips.find(t => t.id === day.tripId)
    const price = (day.dayRateOverride != null)
      ? day.dayRateOverride
      : (trip?.pricePerDay ?? settings.tripDefaultPrice)
    const threshold = settings.tripOvertimeThreshold

    let otHours
    if (day.overtimeHoursOverride != null) {
      otHours = round2(Math.min(Math.max(0, day.overtimeHoursOverride), hours))
    } else {
      const otRaw = round2(Math.max(0, hours - threshold))
      otHours = otRaw > OT_THRESHOLD_TOLERANCE ? otRaw : 0
    }

    let otRate = 0
    if (otHours > 0) {
      otRate = day.overtimeRateOverride != null
        ? floor2(day.overtimeRateOverride)
        : floor2((price / threshold) * settings.overtimeTripCoeff)
    }
    const base = floor2(price)
    const overtimePay = floor2(otHours * otRate)
    return {
      total: floor2(base + overtimePay),
      normal: base,
      normalHours: round2(hours - otHours),
      overtimeHours: otHours, overtimeRate: otRate, overtimePay
    }
  }

  if (day.type === 'vacation') {
    const rate = day.vacationRateOverride ?? vacationRate
    const pay = floor2(rate)
    return {
      total: pay, normal: pay, normalHours: 0,
      overtimeHours: 0, overtimeRate: 0, overtimePay: 0
    }
  }

  return {
    total: 0, normal: 0, normalHours: 0,
    overtimeHours: 0, overtimeRate: 0, overtimePay: 0
  }
}

function calcDayPay(day, ctx) { return calcDayDetails(day, ctx).total }

function getMonthRemaining(monthKey, state) {
  const month = state.months[monthKey]
  if (!month) return 0

  const grossSalary = resolveMonthlyField(monthKey, 'grossSalary', state.settings.grossSalary)
  const vacationRate = resolveMonthlyField(monthKey, 'vacationRate', state.settings.vacationRate)
  const [y, m] = monthKey.split('-').map(Number)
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

function calculateMonth(input) {
  const { days, trips, settings, officialPayments, unofficialPayments,
          workDaysInMonth, grossSalary, vacationRate } = input
  const ndflRate = settings.ndflRate

  const dailyBase  = floor2(grossSalary / workDaysInMonth)
  const hourlyBase = floor2(dailyBase / 8)
  const ctx = { dailyBase, hourlyBase, trips, vacationRate, settings }

  let planGross = 0
  let totalHours = 0
  for (const d of days) {
    planGross = floor2(planGross + calcDayPay(d, ctx))
    if (d.type === 'workday' || d.type === 'weekend_work' || d.type === 'trip') {
      totalHours = round2(totalHours + (d.hours || 0))
    }
  }

  const officialTakeHome   = floor2(sumAmounts(officialPayments))
  const officialGross      = floor2(officialTakeHome / (1 - ndflRate))
  const ndfl               = floor2(officialGross * ndflRate)
  const unofficialReceived = floor2(sumAmounts(unofficialPayments))
  const receivedGross      = floor2(officialGross + unofficialReceived)
  const remainingGross     = floor2(planGross - receivedGross)
  const remainingWithTax   = floor2(remainingGross * (1 - ndflRate))

  return {
    dailyBase, hourlyBase, planGross, totalHours,
    officialTakeHome, officialGross, ndfl, unofficialReceived,
    receivedGross, remainingGross, remainingWithTax
  }
}

if (typeof module !== 'undefined') {
  module.exports = { floor2, round2, calcDayDetails, calcDayPay, calculateMonth }
}