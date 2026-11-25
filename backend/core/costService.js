import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetCostForecastCommand,
} from '@aws-sdk/client-cost-explorer';
import { generateDemoCosts } from './demoData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE_FILE = path.resolve(__dirname, '../data/cost-cache.json');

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

  async #fetchLiveAwsCosts({ excludeCredits = true } = {}) {
    const client = this.ceClientFactory();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const currentDay = Math.max(1, now.getUTCDate());
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    const periodStart = formatDateYYYYMMDD(new Date(Date.UTC(year, month, 1)));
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

    let usageResponse;
    try {
      usageResponse = await client.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: periodStart, End: tomorrowStr },
          Granularity: 'DAILY',
          Metrics: ['UnblendedCost'],
          GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
          ...(creditFilter ? { Filter: creditFilter } : {}),
        })
      );
    } catch (err) {
      const msg = err?.message || 'Cost Explorer query failed.';
      const wrapped = new Error(
        `AWS Cost Explorer query failed in us-east-1 (${msg}). Confirm Cost Explorer is activated in the AWS Console and, for Control Tower / Organizations member accounts, that Linked Account billing access is enabled.`
      );
      wrapped.statusCode = err?.name === 'AccessDeniedException' ? 403 : 503;
      throw wrapped;
    }

    const dailySpend = [];
    const serviceTotals = {};
    let mtdTotal = 0;

    for (const dayBucket of usageResponse.ResultsByTime || []) {
      const date = dayBucket.TimePeriod?.Start || '';
      const dayServices = {};
      let daySum = 0;

      for (const group of dayBucket.Groups || []) {
        const serviceName = group.Keys?.[0] || 'Other';
        const amount = Number(group.Metrics?.UnblendedCost?.Amount || 0);
        if (Math.abs(amount) >= 0.0001) {
          const rounded = Number(amount.toFixed(2));
          if (rounded !== 0) {
            dayServices[serviceName] = Number(((dayServices[serviceName] || 0) + rounded).toFixed(2));
          }
          serviceTotals[serviceName] = (serviceTotals[serviceName] || 0) + amount;
          daySum += amount;
        }
      }

      // Include ungrouped total if AWS returned Total without Groups
      if ((dayBucket.Groups || []).length === 0 && dayBucket.Total?.UnblendedCost?.Amount) {
        daySum = Number(dayBucket.Total.UnblendedCost.Amount);
      }

      const roundedDaySum = Number(daySum.toFixed(2));
      mtdTotal += daySum;
      dailySpend.push({
        date,
        label: date.slice(5),
        total: roundedDaySum,
        services: dayServices,
      });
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
      serviceBreakdown,
    };
  }

  async #ensureDiskCacheLoaded() {
    if (this.diskLoaded) return;
    this.diskLoaded = true;
    try {
      const raw = await fs.readFile(this.cacheFilePath, 'utf8');
      const parsed = JSON.parse(raw);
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
      await fs.mkdir(path.dirname(this.cacheFilePath), { recursive: true });
      const serializable = Object.fromEntries(this.memoryCache.entries());
      await fs.writeFile(this.cacheFilePath, JSON.stringify(serializable, null, 2), 'utf8');
    } catch {
      // Non-fatal if filesystem is read-only; memory cache remains active
    }
  }
}

export const costService = new CostService();
