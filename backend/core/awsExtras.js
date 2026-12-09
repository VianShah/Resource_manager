import { CostExplorerClient, GetCostAndUsageCommand, GetRightsizingRecommendationCommand, GetSavingsPlansPurchaseRecommendationCommand } from '@aws-sdk/client-cost-explorer';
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
