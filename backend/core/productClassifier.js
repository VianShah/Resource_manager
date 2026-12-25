import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RULES_PATH = path.resolve(__dirname, '../config/product-rules.json');
const DEFAULT_OVERRIDES_PATH = path.resolve(__dirname, '../data/product-overrides.json');

export const VALID_PRODUCTS = ['LeadX', 'Voiz', 'Kollect', 'Extras'];

function loadRulesSync(rulesPath = DEFAULT_RULES_PATH) {
  const raw = fs.readFileSync(rulesPath, 'utf8');
  return JSON.parse(raw);
}

function resourceKey(resource) {
  return `${resource.service}:${resource.region || 'global'}:${resource.id}`;
}

export class ProductClassifier {
  constructor({
    rulesPath = DEFAULT_RULES_PATH,
    overridesPath = DEFAULT_OVERRIDES_PATH,
  } = {}) {
    this.rulesPath = rulesPath;
    this.overridesPath = overridesPath;
    this.rules = loadRulesSync(rulesPath);
    this.overrides = {};
    this.#loadOverridesSync();
  }

  #loadOverridesSync() {
    try {
      if (fs.existsSync(this.overridesPath)) {
        const raw = fs.readFileSync(this.overridesPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.overrides = parsed;
        }
      }
    } catch {
      this.overrides = {};
    }
  }

  async #persistOverrides() {
    try {
      await fsPromises.mkdir(path.dirname(this.overridesPath), { recursive: true });
      await fsPromises.writeFile(
        this.overridesPath,
        JSON.stringify(this.overrides, null, 2),
        'utf8'
      );
    } catch {
      // Non-fatal in read-only filesystems
    }
  }

  getRules() {
    return this.rules;
  }

  /** First day each product existed ({ Kollect: '2026-11-01' }), for products with "startedOn" in product-rules.json. */
  productStart() {
    return Object.fromEntries((this.rules.products || []).filter((p) => p.startedOn).map((p) => [p.id, p.startedOn]));
  }

  normalizeProductName(value) {
    if (!value || typeof value !== 'string') return null;
    const lower = value.trim().toLowerCase();
    for (const prod of this.rules.products || []) {
      if (prod.id.toLowerCase() === lower || prod.name.toLowerCase() === lower) {
        return prod.id;
      }
      if ((prod.tagValues || []).some((tv) => tv.toLowerCase() === lower)) {
        return prod.id;
      }
    }
    return null;
  }

  async setOverride(resource, product) {
    const canonical = this.normalizeProductName(product);
    if (!canonical) {
      const err = new Error(
        `Invalid product "${product}". Must be one of: ${VALID_PRODUCTS.join(', ')}.`
      );
      err.statusCode = 400;
      throw err;
    }

    const key = resourceKey(resource);
    this.overrides[key] = {
      product: canonical,
      updatedAt: new Date().toISOString(),
    };
    await this.#persistOverrides();
    return canonical;
  }

  classifyResource(resource) {
    const tags = resource.tags || {};
    const key = resourceKey(resource);
    const defaultProduct = this.rules.defaultProduct || 'Extras';
    const coreProducts = (this.rules.products || []).filter((p) => p.id !== defaultProduct);
    const fallbackProducts = (this.rules.products || []).filter((p) => p.id === defaultProduct);

    // Priority 0: Explicit manual override recorded via dashboard "Reassign Product"
    const override = this.overrides[key];
    if (override?.product && VALID_PRODUCTS.includes(override.product)) {
      return {
        ...resource,
        product: override.product,
        productColor:
          (this.rules.products || []).find((p) => p.id === override.product)?.color || 'amber',
        classificationSource: 'manual-override',
      };
    }

    // Helper: checks AWS tags against a given list of product rules in tag-priority order
    const tagEntries = Object.entries(tags).map(([k, v]) => [
      String(k),
      String(v || '').trim().toLowerCase(),
    ]);
    const findTagMatch = (productsList) => {
      for (const tagKey of this.rules.tagKeysPriority || ['Product', 'Project', 'App', 'CostCenter']) {
        const matchedEntry = tagEntries.find(([k]) => k.toLowerCase() === tagKey.toLowerCase());
        if (!matchedEntry || !matchedEntry[1]) continue;

        const rawVal = matchedEntry[1];
        for (const prod of productsList) {
          const directMatch =
            prod.id.toLowerCase() === rawVal ||
            prod.name.toLowerCase() === rawVal ||
            (prod.tagValues || []).some((tv) => rawVal === tv.toLowerCase() || rawVal.includes(tv.toLowerCase()));
          if (directMatch) {
            return { prod, tagKey: matchedEntry[0] };
          }
        }
      }
      return null;
    };

    // Priority 1: Core Product AWS Tags (checked before Extras so e.g. Application=predixion-platform never masks Service=voiz or name=leadx-*)
    const coreTagHit = findTagMatch(coreProducts);
    if (coreTagHit) {
      return {
        ...resource,
        product: coreTagHit.prod.id,
        productColor: coreTagHit.prod.color,
        classificationSource: `tag:${coreTagHit.tagKey}`,
      };
    }

    // Priority 2: Resource Naming / Prefix / ARN Convention for Core Products
    const candidateStrings = [
      resource.name,
      resource.id,
      resource.metadata?.arn,
      resource.metadata?.endpoint,
      resource.metadata?.clusterName,
    ]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase());

    for (const prod of coreProducts) {
      const prefixHit = (prod.namePrefixes || []).find((prefix) =>
        candidateStrings.some((str) => str.startsWith(prefix.toLowerCase()) || str.includes(`/${prefix.toLowerCase()}`))
      );
      if (prefixHit) {
        return {
          ...resource,
          product: prod.id,
          productColor: prod.color,
          classificationSource: `name-prefix:${prefixHit}`,
        };
      }

      const keywordHit = (prod.keywords || []).find((kw) =>
        candidateStrings.some((str) => str.includes(kw.toLowerCase()))
      );
      if (keywordHit) {
        return {
          ...resource,
          product: prod.id,
          productColor: prod.color,
          classificationSource: `name-keyword:${keywordHit}`,
        };
      }
    }

    // Priority 3: Explicit Extras tags or shared infra naming conventions, then fallback
    const extrasTagHit = findTagMatch(fallbackProducts);
    if (extrasTagHit) {
      return {
        ...resource,
        product: extrasTagHit.prod.id,
        productColor: extrasTagHit.prod.color,
        classificationSource: `tag:${extrasTagHit.tagKey}`,
      };
    }

    for (const prod of fallbackProducts) {
      const prefixHit = (prod.namePrefixes || []).find((prefix) =>
        candidateStrings.some((str) => str.startsWith(prefix.toLowerCase()) || str.includes(`/${prefix.toLowerCase()}`))
      );
      if (prefixHit) {
        return {
          ...resource,
          product: prod.id,
          productColor: prod.color,
          classificationSource: `name-prefix:${prefixHit}`,
        };
      }
    }

    const fallbackMeta = fallbackProducts[0];
    return {
      ...resource,
      product: defaultProduct,
      productColor: fallbackMeta?.color || 'amber',
      classificationSource: 'fallback',
    };
  }

  /**
   * Builds Product Portfolio summaries (`LeadX`, `Kollect`, `Voiz`, `Extras`),
   * daily stacked product spend, and per-product AWS service breakdowns.
   */
  summarizeByProduct({ resources = [], costData = null } = {}) {
    const productDefs = this.rules.products || [];
    const grouped = new Map();

    for (const def of productDefs) {
      grouped.set(def.id, {
        id: def.id,
        name: def.name,
        subtitle: def.subtitle,
        color: def.color,
        accentHex: def.accentHex,
        totalResources: 0,
        runningCount: 0,
        stoppedCount: 0,
        serviceCounts: {},
        estimatedMonthlyRunRate: 0,
        estimatedHourlyRate: 0,
        mtdSpend: 0,
        projectedMonthlyUsd: 0,
        sharePercent: 0,
        servicesBreakdown: {},
      });
    }

    const totalRunRateAll = resources.reduce(
      (sum, r) => sum + Number(r.estimatedMonthlyUsd || 0),
      0
    );

    for (const res of resources) {
      const pid = VALID_PRODUCTS.includes(res.product) ? res.product : 'Extras';
      const bucket = grouped.get(pid);
      if (!bucket) continue;

      bucket.totalResources += 1;
      const st = String(res.status || '').toLowerCase();
      if (['running', 'available', 'active'].includes(st)) {
        bucket.runningCount += 1;
      } else {
        bucket.stoppedCount += 1;
      }

      const svcLabel = res.serviceName || String(res.service || 'AWS').toUpperCase();
      bucket.serviceCounts[svcLabel] = (bucket.serviceCounts[svcLabel] || 0) + 1;

      const mo = Number(res.estimatedMonthlyUsd || 0);
      const hr = Number(res.estimatedHourlyUsd || 0);
      bucket.estimatedMonthlyRunRate = Number((bucket.estimatedMonthlyRunRate + mo).toFixed(2));
      bucket.estimatedHourlyRate = Number((bucket.estimatedHourlyRate + hr).toFixed(4));

      if (!bucket.servicesBreakdown[svcLabel]) {
        bucket.servicesBreakdown[svcLabel] = {
          service: svcLabel,
          serviceId: res.service,
          instanceCount: 0,
          estimatedMonthlyUsd: 0,
          mtdCost: 0,
        };
      }
      bucket.servicesBreakdown[svcLabel].instanceCount += 1;
      bucket.servicesBreakdown[svcLabel].estimatedMonthlyUsd = Number(
        (bucket.servicesBreakdown[svcLabel].estimatedMonthlyUsd + mo).toFixed(2)
      );
    }

    // Use explicit productBreakdown from costData if present (e.g. Demo Simulation / CE Tags),
    // otherwise apportion Cost Explorer MTD totals cleanly across products using discovered resource run-rates.
    const hasExplicitProductCosts =
      Array.isArray(costData?.productBreakdown) && costData.productBreakdown.length > 0;
    const totalMtd = Number(costData?.mtdTotal || 0);
    const totalForecast = Number(costData?.forecastedTotal || 0);

    if (hasExplicitProductCosts) {
      for (const entry of costData.productBreakdown) {
        const bucket = grouped.get(entry.product);
        if (!bucket) continue;
        bucket.mtdSpend = Number((entry.cost || 0).toFixed(2));
        bucket.projectedMonthlyUsd = Number((entry.projectedMonthlyUsd || bucket.estimatedMonthlyRunRate).toFixed(2));
      }
    } else {
      for (const bucket of grouped.values()) {
        const weight =
          totalRunRateAll > 0
            ? bucket.estimatedMonthlyRunRate / totalRunRateAll
            : bucket.id === 'Extras'
              ? 1
              : 0;
        bucket.mtdSpend = Number((totalMtd * weight).toFixed(2));
        bucket.projectedMonthlyUsd = Number(
          (totalForecast > 0 ? totalForecast * weight : bucket.estimatedMonthlyRunRate).toFixed(2)
        );
      }
    }

    const totalProductMtd = Array.from(grouped.values()).reduce(
      (sum, b) => sum + Math.max(0, b.mtdSpend),
      0
    );

    const products = Array.from(grouped.values()).map((bucket) => {
      const mtdRatio =
        totalProductMtd > 0 && bucket.mtdSpend > 0 ? bucket.mtdSpend / totalProductMtd : 0;

      // Enrich per-service MTD cost inside each product
      const svcRunRateTotal = Object.values(bucket.servicesBreakdown).reduce(
        (s, item) => s + item.estimatedMonthlyUsd,
        0
      );
      const services = Object.values(bucket.servicesBreakdown)
        .map((svc) => {
          const w = svcRunRateTotal > 0 ? svc.estimatedMonthlyUsd / svcRunRateTotal : 0;
          const explicitCost = costData?.productServiceTotals?.[bucket.id]?.[svc.service];
          const mtdCost =
            explicitCost !== undefined
              ? Number(explicitCost.toFixed(2))
              : Number((bucket.mtdSpend * w).toFixed(2));
          return {
            ...svc,
            mtdCost,
            sharePercent:
              bucket.mtdSpend > 0 ? Number(((mtdCost / bucket.mtdSpend) * 100).toFixed(1)) : 0,
          };
        })
        .sort((a, b) => b.mtdCost - a.mtdCost || b.estimatedMonthlyUsd - a.estimatedMonthlyUsd);

      return {
        ...bucket,
        sharePercent: Number((mtdRatio * 100).toFixed(1)),
        services,
      };
    });

    // Build daily spend by product series (current month + 3-month history)
    // A product takes no share of a day or month that ended before it started; the others cover it.
    const starts = this.productStart();
    const shareOn = (p, date) => {
      const live = (x) => !(date && starts[x.id] > date);
      if (!live(p)) return 0;
      const total = products.filter(live).reduce((s, x) => s + Math.max(0, x.mtdSpend), 0);
      return total > 0 ? p.mtdSpend / total : p.id === 'Extras' ? 1 : 0;
    };
    const apportionDays = (days) =>
      (days || []).map((day) => {
        const row = {
          date: day.date,
          label: day.label,
          total: day.total,
        };
        for (const p of products) {
          const w = shareOn(p, day.date);
          row[p.id] = Number((Number(day.total || 0) * w).toFixed(2));
        }
        return row;
      });

    const dailyProductSpend =
      Array.isArray(costData?.dailyProductSpend) && costData.dailyProductSpend.length > 0
        ? costData.dailyProductSpend
        : apportionDays(costData?.dailySpend);

    const historicalDailyProductSpend =
      Array.isArray(costData?.historicalDailyProductSpend) && costData.historicalDailyProductSpend.length > 0
        ? costData.historicalDailyProductSpend
        : apportionDays(costData?.historicalDailySpend || costData?.dailySpend);

    const monthlyProductHistory = (costData?.monthlyHistory || []).map((m) => {
      if (m.LeadX !== undefined) return m;
      const row = { ...m };
      for (const p of products) {
        const w = shareOn(p, m.month ? `${m.month}-31` : null);
        row[p.id] = Number((Number(m.total || 0) * w).toFixed(2));
      }
      return row;
    });

    return {
      products,
      dailyProductSpend,
      historicalDailyProductSpend,
      monthlyProductHistory,
      totalMtd: Number(totalMtd.toFixed(2)),
      totalProjectedRunRate: Number(
        products.reduce((s, p) => s + p.projectedMonthlyUsd, 0).toFixed(2)
      ),
    };
  }
}

export const defaultProductClassifier = new ProductClassifier();
