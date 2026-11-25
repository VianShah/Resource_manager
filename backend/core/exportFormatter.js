function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Formats filtered AWS resources and optional cost summary as RFC 4180 CSV.
 */
export function formatResourcesCsv(resources = [], costData = null) {
  const headers = ['Service', 'Name', 'ResourceId', 'Type', 'Region', 'Status', 'LaunchTime', 'Tags'];
  const rows = [headers.join(',')];

  for (const res of resources) {
    const tagString = Object.entries(res.tags || {})
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    rows.push(
      [
        res.serviceName || res.service,
        res.name,
        res.id,
        res.type,
        res.region,
        res.status,
        res.launchTime || '',
        tagString,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  if (costData) {
    rows.push('');
    rows.push('CostSummary,PeriodStart,PeriodEnd,MtdTotalUSD,ForecastedEomUSD');
    rows.push(
      [
        'AWS Cost Explorer',
        costData.periodStart,
        costData.periodEnd,
        costData.mtdTotal,
        costData.forecastedTotal,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\r\n');
}
