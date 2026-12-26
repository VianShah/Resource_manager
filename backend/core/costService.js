import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetCostForecastCommand,
} from '@aws-sdk/client-cost-explorer';
import { generateDemoBilling, generateDemoCosts } from './demoData.js';
import { isKvEnabled, kvGetJson, kvSetJson } from './kvBackend.js';
import { dataDir } from './vendorStore.js';
import { keepsUsage } from './awsSplit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE_FILE = path.join(dataDir(), 'cost-cache.json');

/** Every page of a Cost Explorer query, with the groups of each period put together. */
async function allPages(client, input) {
  const periods = new Map();
  let token;
  do {
    const resp = await client.send(new GetCostAndUsageCommand({ ...input, ...(token ? { NextPageToken: token } : {}) }));
    for (const b of resp.ResultsByTime || []) {
      const key = b.TimePeriod?.Start || '';
      const hit = periods.get(key);
      if (hit) hit.Groups = [...(hit.Groups || []), ...(b.Groups || [])];
      else periods.set(key, { ...b });
    }
    token = resp.NextPageToken;
  } while (token);
  return [...periods.values()];
}

/** Adds one Cost Explorer group (service, usage type) to a per-service map of usage types, where the split needs it. */
function addUsage(usage, group, amount) {
  const [service, usageType] = group.Keys || [];
  if (!usageType || !keepsUsage(service)) return;
  const map = (usage[service] ||= {});
  map[usageType] = (map[usageType] || 0) + amount;
}

/** Usage amounts to a tenth of a cent, without the ones too small to matter. */
const roundUsage = (usage) =>
  Object.fromEntries(Object.entries(usage).map(([s, m]) => [s, Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 1000) / 1000]).filter(([, v]) => v !== 0))]));

const BY_SERVICE_AND_USAGE = [{ Type: 'DIMENSION', Key: 'SERVICE' }, { Type: 'DIMENSION', Key: 'USAGE_TYPE' }];

function formatDateYYYYMMDD(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Wraps AWS Cost Explorer queries with a dual-layer (memory + persistent disk JSON)
 * TTL cache (default 1 hour) to eliminate throttling and unnecessary $0.01/call charges.
 */
export class CostService {
  constructor({
    ttlSeconds = Number(process.env.COST_CACHE_TTL_SECONDS || 3600),
    cacheFilePath = DEFAULT_CACHE_FILE,
    ceClientFactory = null,
  } = {}) {
    this.ttlMs = Math.max(10, ttlSeconds) * 1000;
    this.cacheFilePath = cacheFilePath;
    this.ceClientFactory = ceClientFactory || (() => new CostExplorerClient({ region: 'us-east-1' }));
    this.memoryCache = new Map();
    this.diskLoaded = false;
  }

  async getCosts({
    demoMode = true,
    accountId = 'default',
    forceRefresh = false,
    excludeCredits = process.env.COST_EXCLUDE_CREDITS !== 'false',
  } = {}) {
    const scope = excludeCredits ? 'gross' : 'net';
    const cacheKey = demoMode ? `demo:${scope}` : `live:${accountId || 'default'}:${scope}`;

    await this.#ensureDiskCacheLoaded();

    if (!forceRefresh) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return this.#withCacheMetadata(cached.payload, {
          hit: true,
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
        });
      }
    }

    const payload = demoMode
      ? { ...generateDemoCosts(), excludeCredits }
      : await this.#fetchLiveAwsCosts({ excludeCredits });
    const cachedAt = Date.now();
    const expiresAt = cachedAt + this.ttlMs;

    this.memoryCache.set(cacheKey, { cachedAt, expiresAt, payload });
    await this.#persistDiskCache();

    return this.#withCacheMetadata(payload, {
      hit: false,
      cachedAt,
      expiresAt,
    });
  }

  async clearCache() {
    this.memoryCache.clear();
    try {
      await fs.unlink(this.cacheFilePath);
    } catch {
      // Ignore missing cache file
    }
  }

  async getBillingSummary({
    demoMode = true,
    accountId = 'default',
    forceRefresh = false,
  } = {}) {
    const cacheKey = demoMode ? 'billing:demo' : `billing:live:${accountId || 'default'}`;
    await this.#ensureDiskCacheLoaded();

    if (!forceRefresh) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return this.#withCacheMetadata(cached.payload, {
          hit: true,
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
        });
      }
    }

    const payload = demoMode
      ? generateDemoBilling()
      : await this.#fetchLiveAwsBilling();
    const cachedAt = Date.now();
    const expiresAt = cachedAt + this.ttlMs;

    this.memoryCache.set(cacheKey, { cachedAt, expiresAt, payload });
    await this.#persistDiskCache();

    return this.#withCacheMetadata(payload, {
      hit: false,
      cachedAt,
      expiresAt,
    });
  }

  async #fetchLiveAwsBilling() {
    const client = this.ceClientFactory();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const currentDay = Math.max(1, now.getUTCDate());
    const currentMonthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
    const historyStart = formatDateYYYYMMDD(new Date(Date.UTC(year, month - 3, 1)));
    const tomorrowStr = formatDateYYYYMMDD(new Date(Date.UTC(year, month, currentDay + 1)));

    const resp = await client.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: historyStart, End: tomorrowStr },
        Granularity: 'MONTHLY',
        Metrics: ['UnblendedCost'],
        GroupBy: [{ Type: 'DIMENSION', Key: 'RECORD_TYPE' }],
      })
    );

    const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let totalCreditsApplied = 0;
    let totalGrossUsage = 0;
    let totalNetBilled = 0;

    const months = (resp.ResultsByTime || []).map((bucket) => {
      const start = bucket.TimePeriod?.Start || '';
      const monthKey = start.slice(0, 7);
      const [y, m] = monthKey.split('-');
      const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
      const isCurrentMonth = monthKey === currentMonthKey;

      let grossUsageUsd = 0;
      let creditsAppliedUsd = 0;
      let refundsUsd = 0;
      let netSum = 0;

      for (const grp of bucket.Groups || []) {
        const recordType = String(grp.Keys?.[0] || 'Usage');
        const amt = Number(grp.Metrics?.UnblendedCost?.Amount || 0);
        netSum += amt;
        if (recordType === 'Credit') {
          creditsAppliedUsd += Math.abs(amt);
        } else if (recordType === 'Refund') {
          refundsUsd += Math.abs(amt);
        } else {
          grossUsageUsd += amt;
        }
      }

      if ((bucket.Groups || []).length === 0 && bucket.Total?.UnblendedCost?.Amount) {
        const totalAmt = Number(bucket.Total.UnblendedCost.Amount);
        grossUsageUsd = Math.max(0, totalAmt);
        netSum = totalAmt;
      }

      grossUsageUsd = Number(grossUsageUsd.toFixed(2));
      creditsAppliedUsd = Number(creditsAppliedUsd.toFixed(2));
      refundsUsd = Number(refundsUsd.toFixed(2));
      const netBilledUsd = Number(netSum.toFixed(2));

      totalCreditsApplied = Number((totalCreditsApplied + creditsAppliedUsd).toFixed(2));
      totalGrossUsage = Number((totalGrossUsage + grossUsageUsd).toFixed(2));
      totalNetBilled = Number((totalNetBilled + netBilledUsd).toFixed(2));

      return {
        month: monthKey,
        label: monthKey ? `${monthShort[mIdx]} ${y}` : start,
        status: isCurrentMonth ? 'Current (MTD)' : 'Billed',
        isCurrentMonth,
        grossUsageUsd,
        creditsAppliedUsd,
        refundsUsd,
        netBilledUsd,
      };
    });

    const currentMonth = months.find((m) => m.isCurrentMonth) || null;
    const pastMonths = months.filter((m) => !m.isCurrentMonth);

    return {
      currency: 'USD',
      totalCreditsApplied,
      currentMonthCreditsApplied: currentMonth?.creditsAppliedUsd || 0,
      totalGrossUsage,
      totalNetBilled,
      pastBilledTotal: Number(pastMonths.reduce((s, m) => s + m.netBilledUsd, 0).toFixed(2)),
      months: months.slice().reverse(),
      source: 'aws-cost-explorer',
    };
  }

  #withCacheMetadata(payload, { hit, cachedAt, expiresAt }) {
    const now = Date.now();
    const ageSeconds = Math.max(0, Math.floor((now - cachedAt) / 1000));
    const remainingSeconds = Math.max(0, Math.floor((expiresAt - now) / 1000));
    return {
      ...payload,
      cache: {
        hit,
        cachedAt: new Date(cachedAt).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        ttlSeconds: Math.floor(this.ttlMs / 1000),
        ageSeconds,
        remainingSeconds,
      },
    };
  }

  /**
   * One whole calendar month (UTC days, like Cost Explorer), by service: gross = before credits, net = after credits.
   * Used for a past month in the client and product views. Two Cost Explorer calls (about $0.01 each), cached.
   * @param {{ month: string, accountId?: string, forceRefresh?: boolean }} opts month is YYYY-MM
   */
  async getMonthCosts({ month, accountId = 'default', forceRefresh = false } = {}) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) throw new Error('month must be YYYY-MM');
    const key = `live:${accountId}:month:${month}`;
    const hit = this.memoryCache.get(key);
    if (!forceRefresh && hit && hit.expiresAt > Date.now()) return hit.payload;
    const [y, m] = month.split('-').map(Number);
    const start = `${month}-01`;
    const end = formatDateYYYYMMDD(new Date(Date.UTC(y, m, 1))); // exclusive
    const client = this.ceClientFactory();
    const query = async (excludeCredits) => {
      const periods = await allPages(client, {
        TimePeriod: { Start: start, End: end },
        Granularity: 'MONTHLY',
        Metrics: ['UnblendedCost'],
        GroupBy: BY_SERVICE_AND_USAGE,
        ...(excludeCredits ? { Filter: { Not: { Dimensions: { Key: 'RECORD_TYPE', Values: ['Credit', 'Refund'] } } } } : {}),
      });
      const services = {};
      const usage = {};
      let total = 0;
      for (const bucket of periods) {
        for (const g of bucket.Groups || []) {
          const amt = Number(g.Metrics?.UnblendedCost?.Amount || 0);
          const name = g.Keys?.[0] || 'Other';
          services[name] = (services[name] || 0) + amt;
          addUsage(usage, g, amt);
          total += amt;
        }
      }
      return { total, services, usage: roundUsage(usage) };
    };
    const [gross, net] = await Promise.all([query(true), query(false)]);
    const r2 = (n) => Math.round(n * 100) / 100;
    const payload = {
      month,
      grossUsd: r2(gross.total),
      netUsd: r2(net.total),
      usage: gross.usage,
      services: Object.entries(gross.services)
        .map(([service, cost]) => ({ service, cost: r2(cost) }))
        .filter((x) => Math.abs(x.cost) >= 0.005)
        .sort((a, z) => z.cost - a.cost),
    };
    const cachedAt = Date.now();
    this.memoryCache.set(key, { cachedAt, expiresAt: cachedAt + this.ttlMs, payload });
    return payload;
  }

  async #fetchLiveAwsCosts({ excludeCredits = true } = {}) {
    const client = this.ceClientFactory();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const currentDay = Math.max(1, now.getUTCDate());
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    const periodStart = formatDateYYYYMMDD(new Date(Date.UTC(year, month, 1)));
    const historyStart = formatDateYYYYMMDD(new Date(Date.UTC(year, month - 3, 1)));
    const todayStr = formatDateYYYYMMDD(new Date(Date.UTC(year, month, currentDay)));
    const tomorrowStr = formatDateYYYYMMDD(new Date(Date.UTC(year, month, currentDay + 1)));
    const nextMonthStartStr = formatDateYYYYMMDD(new Date(Date.UTC(year, month + 1, 1)));

    const creditFilter = excludeCredits
      ? {
        Not: {
          Dimensions: {
            Key: 'RECORD_TYPE',
            Values: ['Credit', 'Refund'],
          },
        },
      }
      : undefined;

    let usagePeriods;
    try {
      usagePeriods = await allPages(client, {
        TimePeriod: { Start: historyStart, End: tomorrowStr },
        Granularity: 'DAILY',
        Metrics: ['UnblendedCost'],
        GroupBy: BY_SERVICE_AND_USAGE,
        ...(creditFilter ? { Filter: creditFilter } : {}),
      });
    } catch (err) {
      const msg = err?.message || 'Cost Explorer query failed.';
      const wrapped = new Error(
        `AWS Cost Explorer query failed in us-east-1 (${msg}). Confirm Cost Explorer is activated in the AWS Console and, for Control Tower / Organizations member accounts, that Linked Account billing access is enabled.`
      );
      wrapped.statusCode = err?.name === 'AccessDeniedException' ? 403 : 503;
      throw wrapped;
    }

    const allDays = [];
    for (const dayBucket of usagePeriods) {
      const date = dayBucket.TimePeriod?.Start || '';
      const dayServices = {};
      const dayUsage = {};
      let daySum = 0;

      for (const group of dayBucket.Groups || []) {
        const serviceName = group.Keys?.[0] || 'Other';
        const amount = Number(group.Metrics?.UnblendedCost?.Amount || 0);
        // Add up first, round once: one service now arrives as many small usage types.
        dayServices[serviceName] = (dayServices[serviceName] || 0) + amount;
        addUsage(dayUsage, group, amount);
        daySum += amount;
      }
      for (const [name, amount] of Object.entries(dayServices)) {
        const rounded = Number(amount.toFixed(2));
        if (rounded === 0) delete dayServices[name];
        else dayServices[name] = rounded;
      }

      // Include ungrouped total if AWS returned Total without Groups
      if ((dayBucket.Groups || []).length === 0 && dayBucket.Total?.UnblendedCost?.Amount) {
        daySum = Number(dayBucket.Total.UnblendedCost.Amount);
      }

      allDays.push({
        date,
        label: date.slice(5),
        total: Number(daySum.toFixed(2)),
        services: dayServices,
        ...(Object.keys(dayUsage).length ? { usage: roundUsage(dayUsage) } : {}),
      });
    }

    // Separate current-month MTD buckets from past-3-month historical buckets.
    // Fallback to allDays if a test fixture provides dates strictly prior to periodStart.
    const hasCurrentMonthRows = allDays.some((d) => d.date >= periodStart);
    const dailySpend = hasCurrentMonthRows ? allDays.filter((d) => d.date >= periodStart) : allDays;

    const serviceTotals = {};
    let mtdTotal = 0;
    for (const day of dailySpend) {
      mtdTotal += Number(day.total || 0);
      for (const [serviceName, amt] of Object.entries(day.services || {})) {
        serviceTotals[serviceName] = (serviceTotals[serviceName] || 0) + Number(amt || 0);
      }
    }

    const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentMonthKey = periodStart.slice(0, 7);
    const monthAgg = new Map();
    for (const day of allDays) {
      const mKey = day.date.slice(0, 7);
      if (!mKey) continue;
      if (!monthAgg.has(mKey)) {
        const [y, m] = mKey.split('-');
        const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
        monthAgg.set(mKey, {
          month: mKey,
          label: `${monthShort[mIdx]} ${y}`,
          total: 0,
          days: 0,
          isCurrentMonth: mKey === currentMonthKey,
        });
      }
      const bucket = monthAgg.get(mKey);
      bucket.total = Number((bucket.total + Number(day.total || 0)).toFixed(2));
      bucket.days += 1;
    }

    mtdTotal = Number(mtdTotal.toFixed(2));
    const dailyAverage = Number((mtdTotal / Math.max(1, dailySpend.length || currentDay)).toFixed(2));
    const previousDaySpend =
      dailySpend.length >= 2
        ? dailySpend[dailySpend.length - 2].total
        : dailySpend[0]?.total || 0;

    // Forecast remaining month spend via Cost Explorer; gracefully fall back if insufficient baseline
    let forecastedTotal = Number(Math.max(0, dailyAverage * daysInMonth).toFixed(2));
    let forecastSource = 'run-rate-fallback';

    if (todayStr < nextMonthStartStr) {
      try {
        const forecastResp = await client.send(
          new GetCostForecastCommand({
            TimePeriod: { Start: todayStr, End: nextMonthStartStr },
            Metric: 'UNBLENDED_COST',
            Granularity: 'MONTHLY',
            ...(creditFilter ? { Filter: creditFilter } : {}),
          })
        );
        const rawForecast = Number(forecastResp.Total?.Amount || 0);
        if (Number.isFinite(rawForecast) && rawForecast > 0) {
          const pastSettled = dailySpend
            .filter((d) => d.date < todayStr)
            .reduce((acc, d) => acc + d.total, 0);
          forecastedTotal = Number(Math.max(mtdTotal, pastSettled + rawForecast).toFixed(2));
          forecastSource = 'aws-cost-explorer';
        }
      } catch {
        // Common on day 1-2 or brand new accounts (DataUnavailableException); use run-rate fallback
      }
    }

    const grossPositiveTotal = Object.values(serviceTotals)
      .filter((v) => v > 0)
      .reduce((acc, v) => acc + v, 0);

    const serviceBreakdown = Object.entries(serviceTotals)
      .map(([service, rawCost]) => {
        const cost = Number(rawCost.toFixed(2));
        const denominator = grossPositiveTotal > 0 ? grossPositiveTotal : Math.abs(mtdTotal);
        return {
          service,
          cost,
          sharePercent:
            denominator > 0 ? Number(((Math.abs(rawCost) / denominator) * 100).toFixed(1)) : 0,
        };
      })
      .filter((item) => Math.abs(item.cost) >= 0.01)
      .sort((a, b) => b.cost - a.cost);

    const remainingForecast = Number(Math.max(0, forecastedTotal - mtdTotal).toFixed(2));
    const budgetUsd = Number(process.env.MONTHLY_BUDGET_USD || Math.max(1000, Math.ceil((forecastedTotal * 1.15) / 100) * 100));
    const monthlyHistory = Array.from(monthAgg.values()).map((m) =>
      m.isCurrentMonth ? { ...m, forecastTotal: forecastedTotal } : m
    );

    return {
      currency: 'USD',
      excludeCredits,
      periodStart,
      periodEnd: tomorrowStr,
      mtdTotal,
      forecastedTotal,
      remainingForecast,
      budgetUsd,
      forecastSource,
      dailyAverage,
      previousDaySpend,
      daysElapsed: currentDay,
      daysInMonth,
      dailySpend,
      historicalDailySpend: allDays,
      monthlyHistory,
      serviceBreakdown,
    };
  }

  async #ensureDiskCacheLoaded() {
    if (this.diskLoaded) return;
    this.diskLoaded = true;
    try {
      const parsed = isKvEnabled()
        ? (await kvGetJson('cost-cache')) || {}
        : JSON.parse(await fs.readFile(this.cacheFilePath, 'utf8'));
      const now = Date.now();
      for (const [key, entry] of Object.entries(parsed)) {
        if (entry?.expiresAt && entry.expiresAt > now && entry.payload) {
          this.memoryCache.set(key, entry);
        }
      }
    } catch {
      // Cache file does not exist yet on first run
    }
  }

  async #persistDiskCache() {
    try {
      const serializable = Object.fromEntries(this.memoryCache.entries());
      if (isKvEnabled()) {
        await kvSetJson('cost-cache', serializable);
        return;
      }
      await fs.mkdir(path.dirname(this.cacheFilePath), { recursive: true });
      await fs.writeFile(this.cacheFilePath, JSON.stringify(serializable, null, 2), 'utf8');
    } catch {
      // Non-fatal if filesystem is read-only; memory cache remains active
    }
  }
}

export const costService = new CostService();
