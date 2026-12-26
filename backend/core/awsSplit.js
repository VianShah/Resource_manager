import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enrichResourceWithCost } from './pricingEstimator.js';

/**
 * Splits the real AWS bill between products, one AWS service at a time.
 *
 * Each service's real cost is shared only among the resources of that service: the database bill among databases, the
 * load balancer bill among load balancers. Where AWS names the size it billed (db.t3.medium, c6a.large) the cost goes
 * only to resources of that size. List prices are used only as weights inside one service, never across services.
 *
 * Services without resources in our inventory use shares measured by hand (product-rules.json "awsCost"). Security and
 * audit tools are one shared group. Whatever is left has no product: it goes to Extras and is listed as not mapped.
 */

const RULES_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../config/product-rules.json');
const DEFAULT_RULES = JSON.parse(fs.readFileSync(RULES_PATH, 'utf8'));

/** Plain names for services that have no resource list. */
const PLAIN = { 'Amazon Virtual Private Cloud': 'Public IP addresses', 'AWS Cost Explorer': 'Cost lookups (dashboard and reports)', 'Amazon Route 53': 'Domain names (Route 53)', 'AWS Key Management Service': 'Encryption keys', 'Amazon EC2 Container Registry (ECR)': 'App images (ECR)', AmazonCloudWatch: 'Monitoring (CloudWatch)' };

export const SECURITY = 'Security';
const EXTRAS = 'Extras';

/** Cost Explorer service name to the resource types in our inventory. */
const RESOURCE_TYPES = [
  [/relational database|\brds\b/i, ['rds'], 'RDS'],
  [/^ec2 - other$/i, ['ebs', 'nat'], 'EC2 - Other'],
  [/elastic compute cloud|^amazon ec2$/i, ['ec2'], 'EC2'],
  [/container service|\becs\b/i, ['ecs'], 'ECS'],
  [/load balancing/i, ['elb'], 'ELB'],
  [/simple storage|\bs3\b/i, ['s3'], 'S3'],
  [/lambda/i, ['lambda'], 'Lambda'],
  [/dynamodb/i, ['dynamodb'], 'DynamoDB'],
  [/elasticache/i, ['elasticache'], 'ElastiCache'],
  [/codepipeline/i, ['codepipeline'], 'CodePipeline'],
];
const BEDROCK = /bedrock|claude|anthropic|titan|nova/i;

export const isBedrockService = (name) => BEDROCK.test(String(name));

/** Services whose usage types say which size, volume or model was billed. Only these are kept, to keep the payload small. */
export const keepsUsage = (name) => isBedrockService(name) || /relational database|elastic compute cloud|^ec2 - other$/i.test(name);

/** Relative cost of a resource. One that runs on a timetable is priced for the hours it runs, whatever the time is now. */
export function weightOf(r, rules = DEFAULT_RULES) {
  const text = `${r.name || ''} ${r.metadata?.clusterName || ''}`.toLowerCase();
  const rule = (rules.awsCost?.runShare || []).find((x) =>
    x.service === r.service && x.product === r.product && (!x.includes || text.includes(x.includes)) && !(x.excludes && text.includes(x.excludes)));
  if (!rule) return Number(r.estimatedMonthlyUsd || 0);
  const tasks = Math.max(1, Number(r.metadata?.runningCount) || 0, Number(r.metadata?.desiredCount) || 0);
  const full = enrichResourceWithCost({ ...r, status: 'running', metadata: { ...r.metadata, runningCount: tasks } });
  return full.estimatedMonthlyUsd * rule.share;
}

/** One service's cost cut into parts, each with the resources that can have caused it. */
function partsOf(types, usd, usage) {
  const parts = [];
  let left = usd;
  for (const [type, cost] of Object.entries(usage || {})) {
    let part = null;
    const db = type.match(/(Multi-AZ|Instance)Usage:(db\.[\w.]+)/);
    const box = type.match(/(?:Box|Spot)Usage:([\w.-]+)/);
    if (types[0] === 'rds' && db) part = { types, test: (r) => String(r.type).split(' ')[0] === db[2] && Boolean(r.metadata?.multiAZ) === (db[1] === 'Multi-AZ') };
    else if (types[0] === 'rds' && /Storage/.test(type)) part = { types, weight: (r) => Number(r.metadata?.allocatedStorageGb || 0) * (r.metadata?.multiAZ ? 2 : 1) };
    else if (types[0] === 'ec2' && box) part = { types, test: (r) => r.type === box[1] };
    else if (types[0] === 'ebs' && /NatGateway/.test(type)) part = { types: ['nat'] };
    else if (types[0] === 'ebs' && /VolumeUsage/.test(type)) part = { types: ['ebs'], weight: (r) => Number(r.metadata?.sizeGb || 0) };
    else if (types[0] === 'ebs' && /SnapshotUsage/.test(type)) part = { types: [], label: 'Disk backups (snapshots)' };
    if (!part) continue;
    parts.push({ ...part, usd: cost });
    left -= cost;
  }
  if (Math.abs(left) > 0.0001) parts.push({ types, usd: left });
  return parts;
}

/** The model inside a Bedrock usage type: "zai.glm-5-input-tokens" is "glm-5". */
export function bedrockModel(usageType) {
  return String(usageType).toLowerCase().replace(/^[a-z]+\d-/, '').replace(/^(zai|amazon|openai|anthropic|cohere)\./, '').replace(/-(input|output|cache|embed).*$/, '');
}

/**
 * @param {{ services: Record<string, number>, usage?: Record<string, Record<string, number>>, resources: object[],
 *   productStart?: Record<string, string>, asOf?: string|null, bedrockClients?: Record<string, Record<string, number>>, rules?: object }} p
 *   bedrockClients: { "<model>": { "<client id>": share } }, model use that belongs to one client.
 * @returns {{ service: string, label: string, kind: 'bedrock'|'fixed', product: string, client: string|null, mapped: boolean,
 *   usd: number, name: string, type: string, status: string|null }[]} one row per service and resource; rows add up to the bill
 */
export function splitAwsCost({ services, usage = {}, resources = [], productStart = {}, asOf = null, bedrockClients = {}, rules = DEFAULT_RULES }) {
  const rows = [];
  const started = (product) => !(asOf && productStart[product] > asOf);
  const live = resources.filter((r) => started(r.product || EXTRAS));
  const cost = rules.awsCost || {};
  const push = (service, label, row) => {
    if (Math.abs(row.usd) > 0) rows.push({ service, label, kind: 'fixed', client: null, mapped: true, type: '', status: null, name: label, ...row });
  };
  /** Shares by product; a product that had not started leaves its share to the others. */
  const byShares = (service, label, usd, shares, extra = {}) => {
    const on = Object.entries(shares).filter(([p]) => started(p));
    const total = on.reduce((s, [, f]) => s + f, 0);
    if (!(total > 0)) return push(service, label, { usd, product: EXTRAS, mapped: false, ...extra });
    for (const [product, f] of on) push(service, label, { usd: (usd * f) / total, product, mapped: product !== EXTRAS, ...extra });
  };

  for (const [service, raw] of Object.entries(services || {})) {
    const usd = Number(raw || 0);
    if (!usd) continue;

    if ((cost.security || []).includes(service)) {
      push(service, service, { usd, product: SECURITY });
      continue;
    }

    if (isBedrockService(service)) {
      const models = {};
      let left = usd;
      for (const [type, c] of Object.entries(usage[service] || {})) {
        const m = bedrockModel(type);
        models[m] = (models[m] || 0) + c;
        left -= c;
      }
      if (Math.abs(left) > 0.0001) models[''] = left;
      for (const [model, c] of Object.entries(models)) {
        const extra = { kind: 'bedrock', type: 'bedrock', name: model ? `Bedrock model: ${model}` : 'Bedrock model usage (all models)' };
        const direct = Object.entries(bedrockClients[model] || {});
        for (const [client, f] of direct) push(service, 'Bedrock', { ...extra, usd: c * f, product: EXTRAS, client });
        const rest = 1 - direct.reduce((s, [, f]) => s + f, 0);
        if (rest > 0.0001) byShares(service, 'Bedrock', c * rest, cost.bedrockShares?.[model] || { [cost.bedrockDefault || 'Voiz']: 1 }, extra);
      }
      continue;
    }

    const known = RESOURCE_TYPES.find(([re]) => re.test(service));
    const label = known?.[2] || PLAIN[service] || service.replace(/^(Amazon|AWS) ?/, '');
    if (known) {
      let unplaced = 0;
      for (const part of partsOf(known[1], usd, usage[service])) {
        if (part.label) {
          push(service, label, { usd: part.usd, product: EXTRAS, mapped: false, name: part.label });
          continue;
        }
        const ofType = live.filter((r) => part.types.includes(r.service));
        const weigh = (list, w) => list.map((r) => [r, w(r)]).filter(([, x]) => x > 0);
        // A size with no live resource (deleted since) falls back to every resource of the service.
        let pool = weigh(part.test ? ofType.filter(part.test) : ofType, part.weight || ((r) => weightOf(r, rules)));
        if (!pool.length) pool = weigh(ofType, (r) => weightOf(r, rules));
        const total = pool.reduce((s, [, w]) => s + w, 0);
        if (!total) {
          unplaced += part.usd;
          continue;
        }
        for (const [r, w] of pool) {
          const product = r.product || EXTRAS;
          // AWS bills disks and NAT gateways together as "EC2 - Other"; we show them by what they are.
          push(service, { ebs: 'EBS', nat: 'NAT Gateway' }[r.service] || label, { usd: (part.usd * w) / total, product, client: r.client || null, mapped: product !== EXTRAS || Boolean(r.client), name: r.name || r.id || label, type: r.service, status: r.status || null });
        }
      }
      if (unplaced) push(service, label, { usd: unplaced, product: EXTRAS, mapped: false });
      continue;
    }

    if (cost.serviceShares?.[service]) byShares(service, label, usd, cost.serviceShares[service]);
    else push(service, label, { usd, product: EXTRAS, mapped: false });
  }
  return rows;
}

/** The product whose clients pay for this one when it has no client rule of its own (PYNG is used by Kollect). */
export const usedBy = (product, rules = DEFAULT_RULES) => (rules.products || []).find((p) => p.id === product)?.usedBy || null;
