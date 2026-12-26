const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatShortDateLabel(dateStr) {
  if (!dateStr || dateStr.length < 10) return dateStr || '';
  const [, m, d] = dateStr.split('-');
  const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${MONTH_SHORT[mIdx]} ${Number(d)}`;
}

function getMondayKey(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getTime() + diffToMon * 86_400_000);
  return monday.toISOString().slice(0, 10);
}

/**
 * Aggregates daily actual + forecast rows into clean Monday-start weekly buckets
 * for readable 3-month + forecast line charts.
 */
export function aggregateWeeklyTimeline(dailyRows = []) {
  if (!Array.isArray(dailyRows) || dailyRows.length === 0) return { rows: [], todayLabel: null };

  const weeks = new Map();
  for (const row of dailyRows) {
    if (!row?.date) continue;
    const wk = getMondayKey(row.date);
    if (!weeks.has(wk)) {
      weeks.set(wk, {
        date: wk,
        label: formatShortDateLabel(wk),
        actualSum: 0,
        actualDays: 0,
        futureSum: 0,
        futureDays: 0,
        rangeLow: 0,
        rangeHigh: 0,
        hasToday: false,
      });
    }
    const bucket = weeks.get(wk);
    if (row.isToday) bucket.hasToday = true;

    if (!row.isFuture && row.actualDaily !== null && row.actualDaily !== undefined) {
      bucket.actualSum += Number(row.actualDaily || 0);
      bucket.actualDays += 1;
    }
    if (row.isFuture && row.forecastDaily !== null && row.forecastDaily !== undefined) {
      bucket.futureSum += Number(row.forecastDaily || 0);
      bucket.futureDays += 1;
      if (Array.isArray(row.forecastRange)) {
        bucket.rangeLow += Number(row.forecastRange[0] || 0);
        bucket.rangeHigh += Number(row.forecastRange[1] || 0);
      } else {
        bucket.rangeLow += Number(row.forecastDaily || 0);
        bucket.rangeHigh += Number(row.forecastDaily || 0);
      }
    }
  }

  const list = Array.from(weeks.values()).sort((a, b) => a.date.localeCompare(b.date));
  const lastActualIdx = list.reduce((acc, w, idx) => (w.actualDays > 0 ? idx : acc), -1);
  let todayLabel = null;

  const rows = list.map((w, idx) => {
    const hasActual = w.actualDays > 0;
    const hasFuture = w.futureDays > 0;
    const isAnchorWeek = idx === lastActualIdx;
    if (w.hasToday || isAnchorWeek) {
      todayLabel = w.label;
    }

    const actualWeekly = hasActual ? Number(w.actualSum.toFixed(2)) : null;
    let forecastWeekly = null;
    let forecastRange = null;

    if (hasFuture && hasActual) {
      // Current partial week: project full-week total seamlessly from actual-so-far + remaining days
      forecastWeekly = Number((w.actualSum + w.futureSum).toFixed(2));
      forecastRange = [
        Number((w.actualSum + w.rangeLow).toFixed(2)),
        Number((w.actualSum + w.rangeHigh).toFixed(2)),
      ];
    } else if (hasFuture) {
      forecastWeekly = Number(w.futureSum.toFixed(2));
      forecastRange = [Number(w.rangeLow.toFixed(2)), Number(w.rangeHigh.toFixed(2))];
    } else if (isAnchorWeek && hasActual) {
      forecastWeekly = actualWeekly;
      forecastRange = [actualWeekly, actualWeekly];
    }

    return {
      date: w.date,
      label: w.label,
      actualDaily: actualWeekly,
      forecastDaily: forecastWeekly,
      forecastRange,
      actualDays: w.actualDays,
      futureDays: w.futureDays,
      isFuture: !hasActual && hasFuture,
      isToday: w.hasToday || isAnchorWeek,
      isWeekly: true,
    };
  });

  // Ensure the previous completed week also anchors the dashed line if the current week is partial
  if (lastActualIdx > 0 && list[lastActualIdx]?.futureDays > 0) {
    const prev = rows[lastActualIdx - 1];
    if (prev && prev.actualDaily !== null && prev.forecastDaily === null) {
      prev.forecastDaily = prev.actualDaily;
      prev.forecastRange = [prev.actualDaily, prev.actualDaily];
    }
  }

  return { rows, todayLabel };
}

/**
 * Aggregates daily product spend into weekly buckets for 3M comparison lines.
 */
export function aggregateWeeklyByProduct(dailyRows = [], productKeys = ['LeadX', 'Voiz', 'Kollect', 'PYNG', 'Security', 'Extras']) {
  if (!Array.isArray(dailyRows) || dailyRows.length === 0) return [];
  const weeks = new Map();

  for (const row of dailyRows) {
    if (!row?.date) continue;
    const wk = getMondayKey(row.date);
    if (!weeks.has(wk)) {
      const init = { date: wk, label: formatShortDateLabel(wk), total: 0, days: 0 };
      for (const k of productKeys) init[k] = 0;
      weeks.set(wk, init);
    }
    const b = weeks.get(wk);
    b.total = Number((b.total + Number(row.total || 0)).toFixed(2));
    b.days += 1;
    for (const k of productKeys) {
      b[k] = Number((b[k] + Number(row[k] || 0)).toFixed(2));
    }
  }

  return Array.from(weeks.values()).sort((a, b) => a.date.localeCompare(b.date));
}
