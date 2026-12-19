import { CostExplorerClient, GetCostAndUsageCommand, GetCostAndUsageWithResourcesCommand, GetDimensionValuesCommand, GetRightsizingRecommendationCommand, GetSavingsPlansPurchaseRecommendationCommand } from '@aws-sdk/client-cost-explorer';
import {
  ComputeOptimizerClient,
  GetEnrollmentStatusCommand,
  GetIdleRecommendationsCommand,
  GetEC2InstanceRecommendationsCommand,
  GetEBSVolumeRecommendationsCommand,
  GetLambdaFunctionRecommendationsCommand,
  GetECSServiceRecommendationsCommand,
  GetRDSDatabaseRecommendationsCommand,
} from '@aws-sdk/client-compute-optimizer';

/**
 * AWS data the main cost service does not read:
 *  - hourly cost (Cost Explorer HOURLY: only works once "hourly granularity" is switched on in AWS Billing,
 *    and AWS keeps about the last 14 days of it)
 *  - AWS's own savings advice (Cost Explorer right-sizing and Savings Plans, Compute Optimizer)
 * Read-only. Every failure becomes a plain note (missing permission, not enabled) instead of an error.
 */

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const NO_CREDITS = { Not: { Dimensions: { Key: 'RECORD_TYPE', Values: ['Credit', 'Refund'] } } };

/** Plain-language reason for an AWS error. */
export function explainAwsError(err, what) {
  const name = String(err?.name || err?.Code || '');
  const msg = String(err?.message || err);
  if (/hourly/i.test(what) && /AccessDenied|not authorized|granularity|hourly/i.test(name + msg)) return `${what}: not available. Either hourly granularity is not switched on (AWS Billing > Cost Management preferences > hourly granularity, paid, FOR FOUNDER REVIEW) or the policy lacks ce:GetCostAndUsage. Data appears about 24 hours after switching on.`;
  if (/AccessDenied|UnauthorizedOperation|not authorized/i.test(name + msg)) return `${what}: permission missing on the cloudpulse-readonly policy (${msg.match(/perform: ([\w:-]+)/)?.[1] || name}).`;
  if (/OptInRequired|not (yet )?opted in|enroll/i.test(name + msg)) return `${what}: AWS Compute Optimizer is not switched on for this account (free; turn it on in the Compute Optimizer console).`;
  if (/hourly|granularity/i.test(msg)) return `${what}: hourly cost data is not switched on (AWS Billing > Cost Management preferences > hourly granularity).`;
  if (/DataUnavailable/i.test(name)) return `${what}: AWS has no data for this yet (needs about 24 hours after switching on).`;
  return `${what}: ${msg.slice(0, 160)}`;
}

/** Hourly AWS cost, grouped by service. from/to are ISO days (UTC); to is included. Max 14 days. */
export async function awsHourly({ from, to, ce = new CostExplorerClient({ region: 'us-east-1' }) }) {
  const start = `${from}T00:00:00Z`;
  const endDay = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const rows = [];
  let token;
  do {
    const resp = await ce.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: start, End: `${endDay}T00:00:00Z` },
        Granularity: 'HOURLY',
        Metrics: ['UnblendedCost'],
        GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
        Filter: NO_CREDITS,
        NextPageToken: token,
      })
    );
    for (const b of resp.ResultsByTime || []) {
      const services = {};
      let total = 0;
      for (const g of b.Groups || []) {
        const amt = Number(g.Metrics?.UnblendedCost?.Amount || 0);
        if (amt) services[g.Keys?.[0] || 'Other'] = r2(amt * 10000) / 10000;
        total += amt;
      }
      const utc = b.TimePeriod?.Start;
      const ist = new Date(Date.parse(utc) + 330 * 60_000).toISOString();
      rows.push({ hourUtc: utc, hourIst: `${ist.slice(0, 10)} ${ist.slice(11, 13)}:00`, istHour: Number(ist.slice(11, 13)), totalUsd: Math.round(total * 10000) / 10000, services });
    }
    token = resp.NextPageToken;
  } while (token);
  return rows;
}


const SERVICE_HINTS = {
  bedrock: /bedrock/i, ec2: /Elastic Compute Cloud|EC2/i, s3: /Simple Storage/i, rds: /Relational Database/i,
  lambda: /Lambda/i, nat: /Elastic Compute Cloud|VPC|Virtual Private/i, elb: /Load Balancing/i, ecs: /Container Service/i,
  dynamodb: /DynamoDB/i, elasticache: /ElastiCache/i, ebs: /Elastic Compute Cloud|EBS/i, codepipeline: /CodePipeline/i,
};
const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** AWS bills one service under several names (Bedrock has one per partner model). Find the ones that match. */
export async function resolveServiceNames({ service, serviceName, from, to, ce }) {
  const endDay = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const resp = await ce.send(new GetDimensionValuesCommand({ TimePeriod: { Start: from, End: endDay }, Dimension: 'SERVICE', Context: 'COST_AND_USAGE' }));
  const all = (resp.DimensionValues || []).map((v) => v.Value);
  const re = SERVICE_HINTS[String(service || '').toLowerCase()] || (serviceName ? new RegExp(escRe(serviceName), 'i') : new RegExp(escRe(service || '^$'), 'i'));
  return all.filter((n) => re.test(n));
}

const istParts = (utc) => {
  const ist = new Date(Date.parse(utc) + 330 * 60_000).toISOString();
  return { istDay: ist.slice(0, 10), istHour: Number(ist.slice(11, 13)) };
};

/** Highest, lowest, weekday and hour-of-day pattern for a list of {start, usd} points. Pure. */
export function summarizePoints(points, granularity = 'DAILY') {
  if (!points.length) return { peak: null, low: null, zeroBuckets: 0, byWeekday: [], byHour: [] };
  const sorted = [...points].sort((a, b) => b.usd - a.usd);
  const nonZero = sorted.filter((p) => p.usd > 0);
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const wd = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }));
  const hr = Array.from({ length: 24 }, () => ({ sum: 0, n: 0 }));
  for (const p of points) {
    const w = new Date(`${(p.istDay || p.start.slice(0, 10))}T00:00:00Z`).getUTCDay();
    wd[w].sum += p.usd; wd[w].n += 1;
    if (granularity === 'HOURLY' && Number.isInteger(p.istHour)) { hr[p.istHour].sum += p.usd; hr[p.istHour].n += 1; }
  }
  const pick = (p) => p && { at: granularity === 'HOURLY' ? `${p.istDay} ${String(p.istHour).padStart(2, '0')}:00 IST` : p.istDay || p.start.slice(0, 10), usd: r2(p.usd) };
  return {
    peak: pick(sorted[0]),
    low: pick(nonZero[nonZero.length - 1]),
    zeroBuckets: points.length - nonZero.length,
    byWeekday: wd.map((x, i) => ({ weekday: WD[i], avgUsd: x.n ? r2(x.sum / x.n) : 0, buckets: x.n })).filter((x) => x.buckets),
    byHour: granularity === 'HOURLY' ? hr.map((x, i) => ({ hourIst: i, avgUsd: x.n ? r2(x.sum / x.n) : 0 })) : [],
  };
}

async function pagedCE(ce, Command, params) {
  const out = [];
  let token;
  do {
    const resp = await ce.send(new Command({ ...params, NextPageToken: token }));
    out.push(...(resp.ResultsByTime || []));
    token = resp.NextPageToken;
  } while (token);
  return out;
}

/**
 * Cost over time for one AWS service, or for one resource, by day or by hour.
 *  - service level: Cost Explorer, grouped by usage type (for Bedrock a usage type is a model) and by cost-allocation tags
 *    (AWS_ATTRIBUTION_TAG_KEYS, default project,repository,repo) so spend can be tied to a project or repository.
 *  - resource level: Cost Explorer "with resources". AWS keeps 14 days of it and it must be switched on per service
 *    (Billing > Cost Management preferences > resource-level data). Hourly also needs hourly granularity on.
 * Every limit comes back as a note, never an error.
 */
export async function awsDrill({ service, serviceName = null, resource = null, from, to, granularity = 'DAILY', tagKeys = (process.env.AWS_ATTRIBUTION_TAG_KEYS || 'project,repository,repo').split(',').map((t) => t.trim()).filter(Boolean), ce = new CostExplorerClient({ region: 'us-east-1' }) }) {
  const notes = [];
  const gran = granularity === 'HOURLY' ? 'HOURLY' : 'DAILY';
  const endDay = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const period = gran === 'HOURLY' ? { Start: `${from}T00:00:00Z`, End: `${endDay}T00:00:00Z` } : { Start: from, End: endDay };
  const names = await resolveServiceNames({ service, serviceName, from, to, ce }).catch((e) => { notes.push(explainAwsError(e, 'AWS service list')); return []; });
  if (!names.length) return { points: [], parts: [], tags: [], summary: summarizePoints([]), notes: [...notes, `AWS shows no billed service matching "${serviceName || service}" in ${from} to ${to}.`] };
  const svcFilter = { Dimensions: { Key: 'SERVICE', Values: names } };
  const filter = { And: [svcFilter, NO_CREDITS] };
  const toPoint = (b, usd) => ({ start: b.TimePeriod.Start, usd: r2(usd * 10000) / 10000, ...(gran === 'HOURLY' ? istParts(b.TimePeriod.Start) : { istDay: b.TimePeriod.Start.slice(0, 10) }) });
  let points = [];
  let parts = [];
  let matchedResource = null;

  if (resource) {
    try {
      const rows = await pagedCE(ce, GetCostAndUsageWithResourcesCommand, { TimePeriod: period, Granularity: gran, Metrics: ['UnblendedCost'], GroupBy: [{ Type: 'DIMENSION', Key: 'RESOURCE_ID' }], Filter: filter });
      const needles = [resource.id, resource.name].filter(Boolean).map((x) => String(x).toLowerCase());
      const keys = new Set();
      for (const b of rows) for (const g of b.Groups || []) keys.add(g.Keys?.[0] || '');
      const hit = [...keys].filter((k) => needles.some((n) => k.toLowerCase().includes(n)));
      matchedResource = hit;
      if (!hit.length) notes.push(`AWS has no resource-level cost row for "${resource.name || resource.id}" in this range. Resource-level data must be switched on for this service (14-day limit), or AWS bills this resource under a different id: VERIFY.`);
      points = rows.map((b) => toPoint(b, (b.Groups || []).filter((g) => hit.includes(g.Keys?.[0] || '')).reduce((t, g) => t + Number(g.Metrics?.UnblendedCost?.Amount || 0), 0)));
      if (!hit.length) points = [];
    } catch (err) {
      notes.push(explainAwsError(err, `AWS resource-level ${gran.toLowerCase()} cost`));
    }
  } else {
    try {
      const rows = await pagedCE(ce, GetCostAndUsageCommand, { TimePeriod: period, Granularity: gran, Metrics: ['UnblendedCost'], GroupBy: [{ Type: 'DIMENSION', Key: 'USAGE_TYPE' }], Filter: filter });
      const byType = {};
      points = rows.map((b) => {
        let total = 0;
        for (const g of b.Groups || []) {
          const amt = Number(g.Metrics?.UnblendedCost?.Amount || 0);
          total += amt;
          byType[g.Keys?.[0] || 'Other'] = (byType[g.Keys?.[0] || 'Other'] || 0) + amt;
        }
        return toPoint(b, total);
      });
      parts = Object.entries(byType).filter(([, v]) => v > 0.0001).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([usageType, usd]) => ({ usageType, usd: r2(usd) }));
    } catch (err) {
      notes.push(explainAwsError(err, `AWS ${gran.toLowerCase()} cost`));
    }
  }

  // Project / repository attribution from cost-allocation tags. Needs the tag activated in AWS Billing.
  const tags = [];
  if (!resource) {
    for (const key of tagKeys) {
      try {
        const rows = await pagedCE(ce, GetCostAndUsageCommand, { TimePeriod: { Start: from, End: endDay }, Granularity: 'MONTHLY', Metrics: ['UnblendedCost'], GroupBy: [{ Type: 'TAG', Key: key }], Filter: filter });
        const by = {};
        for (const b of rows) for (const g of b.Groups || []) {
          const v = (g.Keys?.[0] || '').replace(/^[^$]*\$/, '') || '(untagged)';
          by[v] = (by[v] || 0) + Number(g.Metrics?.UnblendedCost?.Amount || 0);
        }
        const list = Object.entries(by).filter(([, v]) => v > 0.0001).sort((a, b) => b[1] - a[1]).map(([value, usd]) => ({ value, usd: r2(usd) }));
        if (list.some((x) => x.value !== '(untagged)')) tags.push({ key, values: list });
      } catch { /* tag not active: no note per key */ }
    }
    if (!tags.length) notes.push(`No spend is tagged by ${tagKeys.join(' / ')}. AWS cannot say which project or repository used this service until a cost-allocation tag (for Bedrock: a tag on an application inference profile) is activated in AWS Billing. VERIFY.`);
  }
  return { service: serviceName || service, awsServices: names, granularity: gran, from, to, matchedResource, points, parts, tags, summary: summarizePoints(points, gran), notes };
}

/** AWS's own savings advice. Each source is optional; failures come back as notes. */
export async function awsAdvice({ region = 'ap-south-1', ce = new CostExplorerClient({ region: 'us-east-1' }), co = new ComputeOptimizerClient({ region }) } = {}) {
  const items = [];
  const notes = [];
  const attempt = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      notes.push(explainAwsError(err, what));
    }
  };

  await attempt('Cost Explorer right-sizing', async () => {
    const resp = await ce.send(new GetRightsizingRecommendationCommand({ Service: 'AmazonEC2', Configuration: { RecommendationTarget: 'SAME_INSTANCE_FAMILY', BenefitsConsidered: true } }));
    for (const r of resp.RightsizingRecommendations || []) {
      const cur = r.CurrentInstance || {};
      const target = r.ModifyRecommendationDetail?.TargetInstances?.[0];
      items.push({
        source: 'AWS right-sizing',
        resource: cur.ResourceId,
        name: cur.Tags?.find((t) => t.Key === 'Name')?.Values?.[0] || null,
        action: r.RightsizingType === 'Terminate' ? 'Terminate (idle)' : `Resize to ${target?.ResourceDetails?.EC2ResourceDetails?.InstanceType || 'smaller type'}`,
        savingUsdMonth: r2(r.RightsizingType === 'Terminate' ? r.TerminateRecommendationDetail?.EstimatedMonthlySavings : target?.EstimatedMonthlySavings),
      });
    }
  });

  await attempt('Savings Plans', async () => {
    const resp = await ce.send(new GetSavingsPlansPurchaseRecommendationCommand({ SavingsPlansType: 'COMPUTE_SP', TermInYears: 'ONE_YEAR', PaymentOption: 'NO_UPFRONT', LookbackPeriodInDays: 'THIRTY_DAYS' }));
    const s = resp.SavingsPlansPurchaseRecommendation?.SavingsPlansPurchaseRecommendationSummary;
    if (s && Number(s.EstimatedMonthlySavingsAmount) > 0) {
      items.push({
        source: 'AWS Savings Plans',
        resource: 'Compute Savings Plan, 1 year, no upfront',
        action: `Commit $${r2(s.HourlyCommitmentToPurchase)}/hour (FOR FOUNDER REVIEW: a 1-year commitment)`,
        savingUsdMonth: r2(s.EstimatedMonthlySavingsAmount),
        savingPct: r2(s.EstimatedSavingsPercentage),
      });
    }
  });

  let enrolled = null;
  await attempt('Compute Optimizer', async () => {
    enrolled = (await co.send(new GetEnrollmentStatusCommand({}))).status;
    if (enrolled !== 'Active') notes.push('Compute Optimizer is not switched on for this account (free; turn it on in the Compute Optimizer console, results appear after about 12 hours).');
  });

  if (enrolled === 'Active') {
    await attempt('Compute Optimizer idle resources', async () => {
      const resp = await co.send(new GetIdleRecommendationsCommand({ maxResults: 100 }));
      for (const r of resp.idleRecommendations || []) {
        items.push({
          source: 'AWS idle check',
          resource: r.resourceId || r.resourceArn,
          type: r.resourceType,
          action: `Idle ${r.resourceType}: stop or delete`,
          savingUsdMonth: r2(r.savingsOpportunity?.estimatedMonthlySavings?.value),
          detail: r.finding || null,
        });
      }
    });
    const sized = async (what, Command, listKey, type) =>
      attempt(`Compute Optimizer ${what}`, async () => {
        const resp = await co.send(new Command({ maxResults: 100 }));
        for (const r of resp[listKey] || []) {
          const finding = String(r.finding || r.instanceFinding || '').toLowerCase();
          if (!/over|not_optimized|notoptimized/.test(finding)) continue;
          const best = (r.recommendationOptions || r.volumeRecommendationOptions || r.memorySizeRecommendationOptions || r.serviceRecommendationOptions || r.instanceRecommendationOptions || [])[0];
          items.push({
            source: 'AWS Compute Optimizer',
            resource: r.instanceName || r.instanceArn || r.volumeArn || r.functionArn || r.serviceArn || r.resourceArn,
            type,
            action: `${r.finding}: ${best?.instanceType || best?.memorySize ? `move to ${best.instanceType || `${best.memorySize} MB`}` : 'right-size'}`,
            savingUsdMonth: r2(best?.savingsOpportunity?.estimatedMonthlySavings?.value),
          });
        }
      });
    await sized('EC2', GetEC2InstanceRecommendationsCommand, 'instanceRecommendations', 'EC2');
    await sized('EBS', GetEBSVolumeRecommendationsCommand, 'volumeRecommendations', 'EBS');
    await sized('Lambda', GetLambdaFunctionRecommendationsCommand, 'lambdaFunctionRecommendations', 'Lambda');
    await sized('ECS', GetECSServiceRecommendationsCommand, 'ecsServiceRecommendations', 'ECS');
    await sized('RDS', GetRDSDatabaseRecommendationsCommand, 'rdsDBRecommendations', 'RDS');
  }

  items.sort((a, b) => (b.savingUsdMonth || 0) - (a.savingUsdMonth || 0));
  return { items, notes, computeOptimizer: enrolled };
}
