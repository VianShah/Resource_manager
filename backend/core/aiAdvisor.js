/**
 * Predictive FinOps Analytics & Pluggable LLM Advisor.
 * - Computes time-series forecast series (actual MTD + predicted remaining days with confidence band)
 * - Detects daily spend anomalies using rolling z-score deviation
 * - Identifies fleet savings opportunities (Graviton migration, stopped EBS cleanup, untagged governance)
 * - Supports optional future LLM augmentation via LLM_ENABLED=true + LLM_PROVIDER=openai|anthropic|bedrock
 */

import { forecastSeries } from './insights.js';

function computeForecastSeries(costData) {
  const dailySpend = costData?.dailySpend || [];
  const daysElapsed = Math.max(1, costData?.daysElapsed || dailySpend.length || 1);
  const daysInMonth = Math.max(daysElapsed, costData?.daysInMonth || 30);
  const mtdTotal = Number(costData?.mtdTotal || 0);
  const forecastedTotal = Number(costData?.forecastedTotal || mtdTotal);

  if (dailySpend.length === 0) return [];

  const values = dailySpend.map((d) => Number(d.total || 0));
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / Math.max(1, values.length);
  const stdDev = Math.sqrt(variance);

  // Determine implied remaining daily slope so future trajectory lands cleanly on forecastedTotal
  const remainingDays = Math.max(1, daysInMonth - daysElapsed);
  const remainingSpend = Math.max(0, forecastedTotal - mtdTotal);
  const projectedDailyRate =
    daysInMonth > daysElapsed ? remainingSpend / remainingDays : mean;

  const series = [];
  let cumulativeActual = 0;

  // Actual days (Day 1 -> today)
  dailySpend.forEach((day, idx) => {
    const val = Number(day.total || 0);
    cumulativeActual = Number((cumulativeActual + val).toFixed(2));
    const isLastActual = idx === dailySpend.length - 1;
    series.push({
      label: day.label || day.date?.slice(5) || `D${idx + 1}`,
      date: day.date,
      actualDaily: val,
      actualCumulative: cumulativeActual,
      // Anchor forecast line on the final actual point so lines join seamlessly
      predictedCumulative: isLastActual ? cumulativeActual : null,
      predictedRange: isLastActual ? [cumulativeActual, cumulativeActual] : null,
      isFuture: false,
    });
  });

  // Derive month prefix from periodStart (YYYY-MM)
  const monthPrefix = (costData?.periodStart || new Date().toISOString().slice(0, 7)).slice(0, 7);
  let cumulativePredicted = cumulativeActual;

  for (let dayNum = daysElapsed + 1; dayNum <= daysInMonth; dayNum++) {
    const step = dayNum - daysElapsed;
    const dateStr = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
    cumulativePredicted = Number((cumulativePredicted + projectedDailyRate).toFixed(2));
    // Confidence band widens gently with sqrt(step)
    const margin = Number((stdDev * Math.sqrt(step) * 0.65).toFixed(2));
    const lower = Number(Math.max(cumulativeActual, cumulativePredicted - margin).toFixed(2));
    const upper = Number((cumulativePredicted + margin).toFixed(2));

    series.push({
      label: dateStr.slice(5),
      date: dateStr,
      actualDaily: null,
      actualCumulative: null,
      predictedCumulative: cumulativePredicted,
      predictedRange: [lower, upper],
      isFuture: true,
    });
  }

  return series;
}

function computeTimelineSeries(costData, now = new Date()) {
  const all =
    Array.isArray(costData?.historicalDailySpend) && costData.historicalDailySpend.length > 0
      ? costData.historicalDailySpend
      : costData?.dailySpend || [];
  // AWS days are UTC and the current day is still being posted: never chart it as actual.
  const todayUtc = now.toISOString().slice(0, 10);
  const historical = all.filter((d) => d.date && d.date < todayUtc);
  if (historical.length === 0) return [];

  const series = historical.map((day, idx) => {
    const isLastActual = idx === historical.length - 1;
    const val = Number(day.total || 0);
    return {
      date: day.date,
      label: day.date.slice(5),
      actualDaily: val,
      forecastDaily: isLastActual ? val : null,
      forecastRange: isLastActual ? [val, val] : null,
      isFuture: false,
      isToday: isLastActual,
    };
  });

  // Weekday-adjusted level + damped trend from the last 28 complete days (same model as the MCP forecast tool).
  const fc = forecastSeries(
    historical.map((d) => ({ date: d.date, value: Number(d.total || 0) })),
    { horizon: 21 }
  );
  for (const d of fc.days) {
    series.push({
      date: d.date,
      label: d.date.slice(5),
      actualDaily: null,
      forecastDaily: d.likely,
      forecastRange: [d.low, d.high],
      isFuture: true,
      isToday: false,
    });
  }
  return series;
}

/** Next 7 days vs the 7 complete days before: how much spend is expected to rise or fall. */
export function computeRecommendedTrend(costData, now = new Date()) {
  const todayUtc = now.toISOString().slice(0, 10);
  const all = costData?.historicalDailySpend?.length ? costData.historicalDailySpend : costData?.dailySpend || [];
  const hist = all.filter((d) => d.date && d.date < todayUtc).map((d) => ({ date: d.date, value: Number(d.total || 0) }));
  if (hist.length < 14) return { direction: 'flat', note: 'Under 14 complete days of history: no trend call (VERIFY).' };
  const prior = hist.slice(-7).reduce((s, p) => s + p.value, 0);
  const fc = forecastSeries(hist, { horizon: 7 });
  const next = fc.next.likely;
  const pctChange = prior > 0 ? Math.round(((next - prior) / prior) * 1000) / 10 : 0;
  const direction = pctChange > 5 ? 'rise' : pctChange < -5 ? 'fall' : 'flat';
  return {
    direction,
    pctChange,
    priorWeekUsd: Math.round(prior * 100) / 100,
    nextWeekUsd: next,
    nextWeekLowUsd: fc.next.low,
    nextWeekHighUsd: fc.next.high,
    method: fc.method,
    note:
      direction === 'rise'
        ? 'Spend expected to rise. Check for new or resized resources before the week starts.'
        : direction === 'fall'
          ? 'Spend expected to fall. Estimate only: confirm stopped resources are intended.'
          : 'Spend expected to stay level.',
  };
}

function detectAnomalies(costData) {
  const dailySpend = costData?.dailySpend || [];
  if (dailySpend.length < 4) return [];

  const values = dailySpend.map((d) => Number(d.total || 0));
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance);

  const anomalies = [];
  for (const day of dailySpend) {
    const total = Number(day.total || 0);
    const zScore = stdDev > 0.5 ? (total - mean) / stdDev : 0;
    const pctAboveMean = mean > 0 ? ((total - mean) / mean) * 100 : 0;

    if ((zScore >= 1.35 || pctAboveMean >= 38) && total - mean >= 5) {
      const topServiceEntry = Object.entries(day.services || {}).sort((a, b) => b[1] - a[1])[0];
      anomalies.push({
        date: day.date,
        label: day.label || day.date.slice(5),
        amount: Number(total.toFixed(2)),
        baseline: Number(mean.toFixed(2)),
        deltaUsd: Number((total - mean).toFixed(2)),
        pctAbove: Math.round(pctAboveMean),
        zScore: Number(zScore.toFixed(2)),
        topService: topServiceEntry ? topServiceEntry[0] : 'Multiple Services',
        severity: zScore >= 2.0 || pctAboveMean >= 75 ? 'high' : 'medium',
      });
    }
  }

  return anomalies.sort((a, b) => b.deltaUsd - a.deltaUsd).slice(0, 4);
}

function computeRecommendations(resources = [], costData = null) {
  const recommendations = [];

  // 1. Intel x86 -> Graviton ARM migration savings estimate (~20% compute savings)
  const x86Running = resources.filter(
    (r) =>
      r.service === 'ec2' &&
      ['running'].includes(String(r.status).toLowerCase()) &&
      /^(t3|t3a|c6i|c6a|m6i)\./.test(String(r.type || ''))
  );
  if (x86Running.length > 0) {
    const monthlySum = x86Running.reduce((s, r) => s + Number(r.estimatedMonthlyUsd || 0), 0);
    const estSavings = Number((monthlySum * 0.2).toFixed(2));
    recommendations.push({
      id: 'rec-graviton',
      category: 'Right-Sizing',
      title: `Migrate ${x86Running.length} running x86 EC2 instance${x86Running.length > 1 ? 's' : ''} to AWS Graviton`,
      detail: `Workloads on ${x86Running.map((r) => r.type).slice(0, 3).join(', ')} can typically cut compute spend ~20% on t4g/c7g/m7g families.`,
      monthlySavingsUsd: estSavings,
      resourceId: x86Running[0].id,
      impact: 'medium',
    });
  }

  // 2. Stopped EC2 instances incurring EBS storage charges
  const stoppedEc2 = resources.filter(
    (r) => r.service === 'ec2' && String(r.status).toLowerCase() === 'stopped'
  );
  if (stoppedEc2.length > 0) {
    const storageWaste = Number(
      stoppedEc2.reduce((s, r) => s + Number(r.estimatedMonthlyUsd || 2.4), 0).toFixed(2)
    );
    recommendations.push({
      id: 'rec-stopped-ebs',
      category: 'Idle Storage',
      title: `Audit ${stoppedEc2.length} stopped EC2 instance${stoppedEc2.length > 1 ? 's' : ''} retaining EBS volumes`,
      detail: 'Stopped instances continue incurring EBS volume & snapshot charges. Snapshot and terminate stale dev/staging nodes.',
      monthlySavingsUsd: storageWaste,
      resourceId: stoppedEc2[0].id,
      impact: 'low',
    });
  }

  // 3. Untagged resources lacking cost-allocation governance
  const untagged = resources.filter((r) => r.untagged);
  if (untagged.length > 0) {
    recommendations.push({
      id: 'rec-untagged',
      category: 'FinOps Governance',
      title: `Tag ${untagged.length} untagged AWS resource${untagged.length > 1 ? 's' : ''} for cost allocation`,
      detail: 'Apply Environment, Team, and CostCenter tags so Cost Explorer attribution maps cleanly across teams.',
      monthlySavingsUsd: 0,
      resourceId: untagged[0].id,
      impact: 'medium',
    });
  }

  // 4. Multi-AZ or non-prod RDS optimization
  const nonProdRds = resources.filter(
    (r) =>
      r.service === 'rds' &&
      String(r.status).toLowerCase() === 'available' &&
      /dev|qa|staging|test/i.test(`${r.name} ${r.tags?.Environment || ''}`)
  );
  if (nonProdRds.length > 0) {
    const rdsSpend = nonProdRds.reduce((s, r) => s + Number(r.estimatedMonthlyUsd || 0), 0);
    recommendations.push({
      id: 'rec-rds-schedule',
      category: 'Schedule Optimization',
      title: `Auto-pause ${nonProdRds.length} non-prod RDS instance${nonProdRds.length > 1 ? 's' : ''} off-hours`,
      detail: 'Stopping dev/QA databases overnight & weekends (~60% off-hours) cuts compute cost without deleting storage.',
      monthlySavingsUsd: Number((rdsSpend * 0.45).toFixed(2)),
      resourceId: nonProdRds[0].id,
      impact: 'high',
    });
  }

  // 5. Top billing driver insight (e.g. Bedrock, EC2-Other, RDS)
  const topDriver = costData?.serviceBreakdown?.[0];
  if (topDriver && topDriver.cost > 20) {
    recommendations.push({
      id: 'rec-top-driver',
      category: 'Spend Driver Focus',
      title: `Monitor ${topDriver.service} (${topDriver.sharePercent}% of MTD spend)`,
      detail: `${topDriver.service} accounts for $${topDriver.cost.toFixed(2)} MTD (~$${((topDriver.cost / Math.max(1, costData?.daysElapsed || 1)) * (costData?.daysInMonth || 30)).toFixed(2)}/mo projected). Set a Cost Anomaly monitor if not already active.`,
      monthlySavingsUsd: 0,
      resourceId: null,
      impact: 'high',
    });
  }

  return recommendations;
}

export function getLlmAdapterStatus() {
  const enabled = process.env.LLM_ENABLED === 'true';
  const provider = (process.env.LLM_PROVIDER || 'builtin').toLowerCase();
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasBedrockModel = Boolean(process.env.BEDROCK_MODEL_ID);

  return {
    enabled,
    provider,
    configured:
      (provider === 'openai' && hasOpenAi) ||
      (provider === 'anthropic' && hasAnthropic) ||
      (provider === 'bedrock' && hasBedrockModel),
    supportedProviders: ['bedrock', 'openai', 'anthropic', 'builtin'],
    mode: enabled ? `llm-${provider}` : 'predictive-statistical-engine',
  };
}

export function buildFinOpsInsights({ resources = [], costData = null } = {}) {
  const forecastSeries = computeForecastSeries(costData);
  const timelineSeries = computeTimelineSeries(costData);
  const recommendedTrend = computeRecommendedTrend(costData);
  const anomalies = detectAnomalies(costData);
  const recommendations = computeRecommendations(resources, costData);
  const savingsOpportunityUsd = Number(
    recommendations.reduce((sum, r) => sum + Number(r.monthlySavingsUsd || 0), 0).toFixed(2)
  );

  // Weekday vs Weekend burn comparison
  const dailySpend = costData?.dailySpend || [];
  let weekdaySum = 0;
  let weekdayCount = 0;
  let weekendSum = 0;
  let weekendCount = 0;
  for (const day of dailySpend) {
    const dt = new Date(`${day.date}T00:00:00Z`);
    const wd = dt.getUTCDay();
    if (wd === 0 || wd === 6) {
      weekendSum += Number(day.total || 0);
      weekendCount += 1;
    } else {
      weekdaySum += Number(day.total || 0);
      weekdayCount += 1;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    forecastSeries,
    timelineSeries,
    recommendedTrend,
    anomalies,
    recommendations,
    savingsOpportunityUsd,
    burnPattern: {
      weekdayAvg: weekdayCount > 0 ? Number((weekdaySum / weekdayCount).toFixed(2)) : 0,
      weekendAvg: weekendCount > 0 ? Number((weekendSum / weekendCount).toFixed(2)) : 0,
    },
    llmStatus: getLlmAdapterStatus(),
  };
}

async function queryOptionalExternalLlm({ prompt, contextSummary }) {
  const status = getLlmAdapterStatus();
  if (!status.enabled) return null;

  if (status.provider === 'openai' && process.env.OPENAI_API_KEY) {
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content:
              'You are CloudPulse FinOps AI. Answer concisely using ONLY the provided live AWS cost and resource telemetry.',
          },
          {
            role: 'user',
            content: `AWS Context:\n${JSON.stringify(contextSummary)}\n\nUser Question: ${prompt}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (resp.ok) {
      const json = await resp.json();
      const text = json?.choices?.[0]?.message?.content;
      if (text) return { answer: text, source: `openai:${model}` };
    }
  }

  if (status.provider === 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    const model = process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest';
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 450,
        system:
          'You are CloudPulse FinOps AI. Answer concisely using ONLY the provided live AWS cost and resource telemetry.',
        messages: [
          {
            role: 'user',
            content: `AWS Context:\n${JSON.stringify(contextSummary)}\n\nUser Question: ${prompt}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (resp.ok) {
      const json = await resp.json();
      const text = json?.content?.[0]?.text;
      if (text) return { answer: text, source: `anthropic:${model}` };
    }
  }

  return null;
}

export async function answerFinOpsQuestion({ prompt, resources = [], costData = null } = {}) {
  const insights = buildFinOpsInsights({ resources, costData });
  const q = String(prompt || '').trim().toLowerCase();

  const contextSummary = {
    mtdTotal: costData?.mtdTotal ?? 0,
    forecastedTotal: costData?.forecastedTotal ?? 0,
    remainingForecast: costData?.remainingForecast ?? 0,
    dailyAverage: costData?.dailyAverage ?? 0,
    daysElapsed: costData?.daysElapsed ?? 0,
    daysInMonth: costData?.daysInMonth ?? 30,
    topServices: (costData?.serviceBreakdown || []).slice(0, 6),
    resourceCount: resources.length,
    anomalies: insights.anomalies,
    recommendations: insights.recommendations,
    savingsOpportunityUsd: insights.savingsOpportunityUsd,
  };

  // Use external LLM if explicitly enabled & configured; fall back seamlessly to grounded engine
  try {
    const external = await queryOptionalExternalLlm({ prompt, contextSummary });
    if (external) {
      return {
        ...external,
        insightsUsed: true,
        timestamp: new Date().toISOString(),
      };
    }
  } catch {
    // Graceful fallback to deterministic predictive FinOps engine
  }

  const mtd = Number(costData?.mtdTotal || 0).toFixed(2);
  const eom = Number(costData?.forecastedTotal || 0).toFixed(2);
  const rem = Number(costData?.remainingForecast || 0).toFixed(2);
  const top3 = (costData?.serviceBreakdown || [])
    .slice(0, 3)
    .map((s) => `${s.service} ($${s.cost.toFixed(2)}, ${s.sharePercent}%)`)
    .join('; ');

  let answer;
  if (q.includes('predict') || q.includes('forecast') || q.includes('future') || q.includes('end')) {
    answer = `Used till date: $${mtd} over ${contextSummary.daysElapsed} days (avg $${Number(costData?.dailyAverage || 0).toFixed(2)}/day). Remaining ${Math.max(0, contextSummary.daysInMonth - contextSummary.daysElapsed)} days are projected to add +$${rem}, landing near $${eom} EOM (${costData?.forecastSource || 'forecast'}). Weekday burn averages $${insights.burnPattern.weekdayAvg}/day vs $${insights.burnPattern.weekendAvg}/day on weekends.`;
  } else if (q.includes('idle') || q.includes('saving') || q.includes('optimi') || q.includes('waste')) {
    const recLines = insights.recommendations
      .slice(0, 3)
      .map((r) => `• ${r.title}${r.monthlySavingsUsd > 0 ? ` (~$${r.monthlySavingsUsd}/mo)` : ''}`)
      .join('\n');
    answer = `Estimated monthly savings potential: $${insights.savingsOpportunityUsd.toFixed(2)}/mo across ${resources.length} discovered resources.\n${recLines || 'No immediate idle waste flagged.'}`;
  } else if (q.includes('anomal') || q.includes('spike')) {
    answer =
      insights.anomalies.length > 0
        ? `Detected ${insights.anomalies.length} daily spend spike(s): ${insights.anomalies
            .map((a) => `${a.date} ($${a.amount}, +${a.pctAbove}% above avg — top: ${a.topService})`)
            .join('; ')}.`
        : `No statistically significant daily spend spikes detected this month (average $${Number(costData?.dailyAverage || 0).toFixed(2)}/day).`;
  } else if (q.includes('tag') || q.includes('govern')) {
    const untagged = resources.filter((r) => r.untagged);
    answer =
      untagged.length > 0
        ? `Found ${untagged.length} untagged resource(s) out of ${resources.length}: ${untagged
            .slice(0, 5)
            .map((r) => `${r.name} (${r.service.toUpperCase()})`)
            .join(', ')}. Adding Environment/Team/CostCenter tags improves FinOps attribution.`
        : `All ${resources.length} discovered resources currently have tags attached.`;
  } else {
    answer = `MTD Spend: $${mtd} · EOM Forecast: $${eom} (+$${rem} remaining). Top cost drivers: ${top3 || 'N/A'}. Active inventory: ${resources.length} resources with ~$${insights.savingsOpportunityUsd.toFixed(2)}/mo estimated optimization potential.`;
  }

  return {
    answer,
    source: 'predictive-engine (LLM adapter ready)',
    insightsUsed: true,
    timestamp: new Date().toISOString(),
  };
}
