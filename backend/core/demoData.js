/**
 * Realistic simulated Predixion AI AWS environment for out-of-the-box Demo Mode.
 * Pre-populated across LeadX, Kollect, Voiz, and Extras (shared/untagged infra)
 * spanning EC2, RDS, S3, Lambda, ECS, ELB, and NAT Gateways across 4 AWS regions.
 */

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function daysAgo(days) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function createInitialDemoResources() {
  return {
    ec2: [
      {
        id: 'i-0a84f3c219b7d401e',
        name: 'prod-api-gateway-01',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'm6i.xlarge',
        region: 'us-east-1',
        status: 'running',
        launchTime: daysAgo(18),
        tags: { Environment: 'production', Team: 'platform', CostCenter: 'CC-104', ManagedBy: 'terraform' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'us-east-1a',
          privateIp: '10.0.14.28',
          publicIp: '54.210.88.14',
          vpcId: 'vpc-04a91b7c',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0b93e2a17f5c1104a',
        name: 'leadx-voice-worker-01',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'c6i.xlarge',
        region: 'ap-south-1',
        status: 'running',
        launchTime: daysAgo(12),
        tags: { Product: 'LeadX', Environment: 'production', Team: 'growth-ai', CostCenter: 'CC-101' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'ap-south-1a',
          privateIp: '10.8.10.22',
          publicIp: null,
          vpcId: 'vpc-0b6621d3',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0e4481d72a90b553c',
        name: 'leadx-dialer-orchestrator-02',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3a.large',
        region: 'us-east-1',
        status: 'running',
        launchTime: daysAgo(9),
        tags: { Project: 'LeadX', Environment: 'production', Team: 'growth-ai' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'us-east-1b',
          privateIp: '10.0.22.91',
          publicIp: null,
          vpcId: 'vpc-04a91b7c',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0c774d118e52b03a2',
        name: 'kollect-settlement-engine-01',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'c6i.2xlarge',
        region: 'ap-south-1',
        status: 'running',
        launchTime: daysAgo(21),
        tags: { Product: 'Kollect', Environment: 'production', Team: 'fintech-ops', CostCenter: 'CC-202' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'ap-south-1b',
          privateIp: '10.8.40.15',
          publicIp: null,
          vpcId: 'vpc-0b6621d3',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0f229b8e61d3a99c4',
        name: 'voiz-asr-gpu-inference-01',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'g5.xlarge',
        region: 'us-west-2',
        status: 'running',
        launchTime: daysAgo(6),
        tags: { Product: 'Voiz', Environment: 'production', Team: 'voice-ai', CostCenter: 'CC-303', Workload: 'inference' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'us-west-2b',
          privateIp: '10.2.40.112',
          publicIp: null,
          vpcId: 'vpc-08d32e1f',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-091e56ab30f4c78d1',
        name: 'voiz-sip-media-relay',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3.large',
        region: 'ap-south-1',
        status: 'running',
        launchTime: daysAgo(45),
        tags: { App: 'voiz', Environment: 'production', Team: 'voice-ai' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'ap-south-1c',
          privateIp: '10.8.65.18',
          publicIp: '13.235.14.90',
          vpcId: 'vpc-0b6621d3',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0d5102f94c8a17e6b',
        name: 'unassigned-qa-canary-node',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3a.medium',
        region: 'ap-south-1',
        status: 'running',
        launchTime: hoursAgo(19),
        tags: { Environment: 'staging', Release: 'v2.14.0' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'ap-south-1b',
          privateIp: '10.8.21.77',
          publicIp: '13.232.64.11',
          vpcId: 'vpc-0b6621d3',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-04e881bc73a2d905f',
        name: 'dev-sandbox-bastion',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3.small',
        region: 'eu-west-1',
        status: 'stopped',
        launchTime: daysAgo(62),
        tags: {},
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'eu-west-1a',
          privateIp: '10.4.1.15',
          publicIp: null,
          vpcId: 'vpc-0e1299a0',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
    ],
    s3: [
      {
        id: 'leadx-campaign-call-recordings',
        name: 'leadx-campaign-call-recordings',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard / Intelligent-Tiering',
        region: 'ap-south-1',
        status: 'Active',
        launchTime: daysAgo(190),
        tags: { Product: 'LeadX', Environment: 'production', Encryption: 'aws:kms' },
        actions: [],
        metadata: { storageClass: 'INTELLIGENT_TIERING', estimatedStorageMonthlyUsd: 42.5 },
      },
      {
        id: 'kollect-recovery-statements',
        name: 'kollect-recovery-statements',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard Bucket',
        region: 'ap-south-1',
        status: 'Active',
        launchTime: daysAgo(140),
        tags: { Product: 'Kollect', Environment: 'production', Compliance: 'rbi-audit' },
        actions: [],
        metadata: { storageClass: 'STANDARD', estimatedStorageMonthlyUsd: 28.4 },
      },
      {
        id: 'voiz-asr-audio-corpus-usw2',
        name: 'voiz-asr-audio-corpus-usw2',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard Bucket',
        region: 'us-west-2',
        status: 'Active',
        launchTime: daysAgo(110),
        tags: { Product: 'Voiz', Environment: 'production', Retention: '365d' },
        actions: [],
        metadata: { storageClass: 'STANDARD', estimatedStorageMonthlyUsd: 54.0 },
      },
      {
        id: 'predixion-eu-audit-cloudtrail',
        name: 'predixion-eu-audit-cloudtrail',
        service: 's3',
        serviceName: 'S3',
        type: 'Glacier Instant Retrieval',
        region: 'eu-west-1',
        status: 'Active',
        launchTime: daysAgo(410),
        tags: { Environment: 'security', Compliance: 'soc2-gdpr', Immutable: 'true' },
        actions: [],
        metadata: { storageClass: 'GLACIER_IR', estimatedStorageMonthlyUsd: 16.2 },
      },
      {
        id: 'predixion-shared-terraform-state',
        name: 'predixion-shared-terraform-state',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard Bucket',
        region: 'us-east-1',
        status: 'Active',
        launchTime: daysAgo(320),
        tags: {},
        actions: [],
        metadata: { storageClass: 'STANDARD', estimatedStorageMonthlyUsd: 4.5 },
      },
    ],
    rds: [
      {
        id: 'leadx-crm-postgres-primary',
        name: 'leadx-crm-postgres-primary',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.r6g.large (postgres 16.3)',
        region: 'ap-south-1',
        status: 'available',
        launchTime: daysAgo(215),
        tags: { Product: 'LeadX', Environment: 'production', MultiAZ: 'true' },
        actions: [],
        metadata: {
          engine: 'postgres',
          engineVersion: '16.3',
          multiAZ: true,
          allocatedStorageGb: 500,
          endpoint: 'leadx-crm-postgres-primary.c9akciq32.ap-south-1.rds.amazonaws.com:5432',
        },
      },
      {
        id: 'kollect-ledger-postgres-prod',
        name: 'kollect-ledger-postgres-prod',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.m6g.large (postgres 16.3)',
        region: 'ap-south-1',
        status: 'available',
        launchTime: daysAgo(170),
        tags: { Product: 'Kollect', Environment: 'production', Role: 'ledger' },
        actions: [],
        metadata: {
          engine: 'postgres',
          engineVersion: '16.3',
          multiAZ: false,
          allocatedStorageGb: 400,
          endpoint: 'kollect-ledger-postgres-prod.c9akciq32.ap-south-1.rds.amazonaws.com:5432',
        },
      },
      {
        id: 'voiz-transcript-store-replica',
        name: 'voiz-transcript-store-replica',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.r6g.xlarge (postgres 16.3)',
        region: 'us-west-2',
        status: 'available',
        launchTime: daysAgo(74),
        tags: { Product: 'Voiz', Environment: 'production', Role: 'read-replica' },
        actions: [],
        metadata: {
          engine: 'postgres',
          engineVersion: '16.3',
          multiAZ: false,
          allocatedStorageGb: 1000,
          endpoint: 'voiz-transcript-store-replica.c9akciq32.us-west-2.rds.amazonaws.com:5432',
        },
      },
      {
        id: 'qa-orders-mysql-sandbox',
        name: 'qa-orders-mysql-sandbox',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.t4g.medium (mysql 8.0)',
        region: 'eu-west-1',
        status: 'stopped',
        launchTime: daysAgo(110),
        tags: { Environment: 'qa', AutoStop: 'true' },
        actions: [],
        metadata: {
          engine: 'mysql',
          engineVersion: '8.0.36',
          multiAZ: false,
          allocatedStorageGb: 100,
          endpoint: 'qa-orders-mysql-sandbox.c9akciq32.eu-west-1.rds.amazonaws.com:3306',
        },
      },
    ],
    lambda: [
      {
        id: 'leadx-webhook-ingest',
        name: 'leadx-webhook-ingest',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'nodejs22.x (512 MB)',
        region: 'ap-south-1',
        status: 'Active',
        launchTime: daysAgo(16),
        tags: { Product: 'LeadX', Environment: 'production', Trigger: 'api-gateway' },
        actions: [],
        metadata: { runtime: 'nodejs22.x', memorySizeMb: 512, timeoutSec: 15, estimatedMonthlyUsd: 18.4 },
      },
      {
        id: 'kollect-payment-reconciler',
        name: 'kollect-payment-reconciler',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'python3.12 (1024 MB)',
        region: 'ap-south-1',
        status: 'Active',
        launchTime: daysAgo(24),
        tags: { Product: 'Kollect', Environment: 'production', Trigger: 'sqs' },
        actions: [],
        metadata: { runtime: 'python3.12', memorySizeMb: 1024, timeoutSec: 60, estimatedMonthlyUsd: 14.2 },
      },
      {
        id: 'voiz-tts-stream-router',
        name: 'voiz-tts-stream-router',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'python3.12 (2048 MB)',
        region: 'us-west-2',
        status: 'Active',
        launchTime: daysAgo(12),
        tags: { Product: 'Voiz', Environment: 'production', Trigger: 's3-put' },
        actions: [],
        metadata: { runtime: 'python3.12', memorySizeMb: 2048, timeoutSec: 180, estimatedMonthlyUsd: 26.8 },
      },
      {
        id: 'cost-anomaly-slack-notifier',
        name: 'cost-anomaly-slack-notifier',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'nodejs20.x (256 MB)',
        region: 'us-east-1',
        status: 'Active',
        launchTime: daysAgo(4),
        tags: { Environment: 'production', Team: 'finops', Trigger: 'eventbridge' },
        actions: [],
        metadata: { runtime: 'nodejs20.x', memorySizeMb: 256, timeoutSec: 15, estimatedMonthlyUsd: 3.1 },
      },
    ],
    ecs: [
      {
        id: 'leadx-campaign-scheduler-svc',
        name: 'leadx-campaign-scheduler-svc',
        service: 'ecs',
        serviceName: 'ECS',
        type: 'Fargate (2 vCPU · 4 GB)',
        region: 'ap-south-1',
        status: 'running',
        launchTime: daysAgo(34),
        tags: { Product: 'LeadX', Environment: 'production' },
        actions: [],
        metadata: { desiredCount: 2, launchType: 'FARGATE', hourlyRateUsd: 0.142 },
      },
      {
        id: 'voiz-realtime-turn-engine',
        name: 'voiz-realtime-turn-engine',
        service: 'ecs',
        serviceName: 'ECS',
        type: 'Fargate (4 vCPU · 8 GB)',
        region: 'ap-south-1',
        status: 'running',
        launchTime: daysAgo(14),
        tags: { Product: 'Voiz', Environment: 'production' },
        actions: [],
        metadata: { desiredCount: 3, launchType: 'FARGATE', hourlyRateUsd: 0.284 },
      },
    ],
    elb: [
      {
        id: 'kollect-portal-alb',
        name: 'kollect-portal-alb',
        service: 'elb',
        serviceName: 'ELB',
        type: 'Application Load Balancer',
        region: 'ap-south-1',
        status: 'active',
        launchTime: daysAgo(90),
        tags: { Product: 'Kollect', Environment: 'production' },
        actions: [],
        metadata: { scheme: 'internet-facing', hourlyRateUsd: 0.044 },
      },
    ],
    nat: [
      {
        id: 'nat-0f72b19a4c8d11e01',
        name: 'shared-egress-nat-ap-south-1',
        service: 'nat',
        serviceName: 'NAT Gateway',
        type: 'Public NAT Gateway',
        region: 'ap-south-1',
        status: 'active',
        launchTime: daysAgo(120),
        tags: { Environment: 'shared' },
        actions: [],
        metadata: { vpcId: 'vpc-0b6621d3', hourlyRateUsd: 0.068 },
      },
      {
        id: 'nat-0c8122e90b33a91a2',
        name: 'shared-egress-nat-us-east-1',
        service: 'nat',
        serviceName: 'NAT Gateway',
        type: 'Public NAT Gateway',
        region: 'us-east-1',
        status: 'active',
        launchTime: daysAgo(155),
        tags: {},
        actions: [],
        metadata: { vpcId: 'vpc-04a91b7c', hourlyRateUsd: 0.055 },
      },
    ],
  };
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(yyyyMm) {
  const [y, m] = yyyyMm.split('-');
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${MONTH_SHORT_NAMES[idx]} ${y}`;
}

/**
 * Generates deterministic, calendar-accurate spend across the past 3 months + MTD
 * and current-month summaries by both AWS Service and Predixion AI Product.
 */
export function generateDemoCosts(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const currentDay = Math.max(1, now.getUTCDate());
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const serviceWeights = {
    'Amazon EC2': 82.4,
    'Amazon RDS': 46.8,
    'Amazon S3': 18.2,
    'AWS Lambda': 9.6,
    'Amazon ECS': 15.8,
    'EC2 - Other': 11.1,
    'Amazon CloudWatch': 6.4,
  };

  // Product allocation share per day (sums cleanly across LeadX, Kollect, Voiz, Extras)
  const productShares = {
    LeadX: 0.34,
    Voiz: 0.33,
    Kollect: 0.21,
    Extras: 0.12,
  };

  const historyStart = new Date(Date.UTC(year, month - 3, 1));
  const todayDate = new Date(Date.UTC(year, month, currentDay));
  const totalSpanDays = Math.max(1, Math.round((todayDate - historyStart) / 86_400_000) + 1);

  const historicalDailySpend = [];
  const historicalDailyProductSpend = [];
  const dailySpend = [];
  const dailyProductSpend = [];
  const monthlyBuckets = new Map();

  const serviceTotals = Object.fromEntries(Object.keys(serviceWeights).map((s) => [s, 0]));
  const productTotals = { LeadX: 0, Kollect: 0, Voiz: 0, Extras: 0 };
  let mtdTotal = 0;

  for (let offset = 0; offset < totalSpanDays; offset++) {
    const dateObj = new Date(historyStart.getTime() + offset * 86_400_000);
    const dateStr = dateObj.toISOString().slice(0, 10);
    const monthKey = dateStr.slice(0, 7);
    const isCurrentMonth = dateObj.getUTCFullYear() === year && dateObj.getUTCMonth() === month;
    const day = dateObj.getUTCDate();
    const weekday = dateObj.getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;

    // Gentle upward growth curve from 3 months ago (~0.84x) to current month (~1.0x)
    const monthsAgo = (year - dateObj.getUTCFullYear()) * 12 + (month - dateObj.getUTCMonth());
    const trendFactor = Math.max(0.78, 1 - monthsAgo * 0.055);
    const weekendFactor = isWeekend ? 0.81 : 1.04;
    const waveFactor = 0.92 + ((day * 7 + monthsAgo * 3) % 11) * 0.018;

    const dayServices = {};
    let daySum = 0;

    for (const [serviceName, baseCost] of Object.entries(serviceWeights)) {
      const jitter = 0.94 + ((day * 13 + serviceName.length * 5 + monthsAgo * 7) % 9) * 0.015;
      const cost = Number((baseCost * trendFactor * weekendFactor * waveFactor * jitter).toFixed(2));
      dayServices[serviceName] = cost;
      if (isCurrentMonth) {
        serviceTotals[serviceName] = Number((serviceTotals[serviceName] + cost).toFixed(2));
      }
      daySum += cost;
    }

    daySum = Number(daySum.toFixed(2));

    const leadxDay = Number((daySum * (productShares.LeadX + ((day % 3) - 1) * 0.012)).toFixed(2));
    const voizDay = Number((daySum * (productShares.Voiz + ((day % 4) - 1.5) * 0.01)).toFixed(2));
    const kollectDay = Number((daySum * productShares.Kollect).toFixed(2));
    const extrasDay = Number(Math.max(0, daySum - leadxDay - voizDay - kollectDay).toFixed(2));

    const dayEntry = {
      date: dateStr,
      label: dateStr.slice(5),
      total: daySum,
      services: dayServices,
    };
    const dayProdEntry = {
      date: dateStr,
      label: dateStr.slice(5),
      total: daySum,
      LeadX: leadxDay,
      Kollect: kollectDay,
      Voiz: voizDay,
      Extras: extrasDay,
    };

    historicalDailySpend.push(dayEntry);
    historicalDailyProductSpend.push(dayProdEntry);

    if (!monthlyBuckets.has(monthKey)) {
      monthlyBuckets.set(monthKey, {
        month: monthKey,
        label: formatMonthLabel(monthKey),
        total: 0,
        days: 0,
        isCurrentMonth,
        LeadX: 0,
        Voiz: 0,
        Kollect: 0,
        Extras: 0,
      });
    }
    const mb = monthlyBuckets.get(monthKey);
    mb.total = Number((mb.total + daySum).toFixed(2));
    mb.days += 1;
    mb.LeadX = Number((mb.LeadX + leadxDay).toFixed(2));
    mb.Voiz = Number((mb.Voiz + voizDay).toFixed(2));
    mb.Kollect = Number((mb.Kollect + kollectDay).toFixed(2));
    mb.Extras = Number((mb.Extras + extrasDay).toFixed(2));

    if (isCurrentMonth) {
      mtdTotal = Number((mtdTotal + daySum).toFixed(2));
      dailySpend.push(dayEntry);
      dailyProductSpend.push(dayProdEntry);
      productTotals.LeadX = Number((productTotals.LeadX + leadxDay).toFixed(2));
      productTotals.Voiz = Number((productTotals.Voiz + voizDay).toFixed(2));
      productTotals.Kollect = Number((productTotals.Kollect + kollectDay).toFixed(2));
      productTotals.Extras = Number((productTotals.Extras + extrasDay).toFixed(2));
    }
  }

  const dailyAverage = Number((mtdTotal / currentDay).toFixed(2));
  const forecastedTotal = Number((dailyAverage * daysInMonth * 1.035).toFixed(2));
  const previousDaySpend =
    dailySpend.length >= 2 ? dailySpend[dailySpend.length - 2].total : dailySpend[0].total;

  const serviceBreakdown = Object.entries(serviceTotals)
    .map(([service, cost]) => ({
      service,
      cost: Number(cost.toFixed(2)),
      sharePercent: mtdTotal > 0 ? Number(((cost / mtdTotal) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.cost - a.cost);

  const productBreakdown = Object.entries(productTotals).map(([product, cost]) => ({
    product,
    cost: Number(cost.toFixed(2)),
    projectedMonthlyUsd: Number(((cost / currentDay) * daysInMonth * 1.035).toFixed(2)),
    sharePercent: mtdTotal > 0 ? Number(((cost / mtdTotal) * 100).toFixed(1)) : 0,
  }));

  const monthlyHistory = Array.from(monthlyBuckets.values()).map((m) =>
    m.isCurrentMonth ? { ...m, forecastTotal: forecastedTotal } : m
  );

  const periodStart = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const periodEnd = new Date(Date.UTC(year, month, currentDay + 1)).toISOString().slice(0, 10);

  const remainingForecast = Number(Math.max(0, forecastedTotal - mtdTotal).toFixed(2));
  const budgetUsd = Number(process.env.MONTHLY_BUDGET_USD || 6000);

  return {
    currency: 'USD',
    periodStart,
    periodEnd,
    mtdTotal,
    forecastedTotal,
    remainingForecast,
    budgetUsd,
    forecastSource: 'demo-simulation',
    dailyAverage,
    previousDaySpend,
    daysElapsed: currentDay,
    daysInMonth,
    dailySpend,
    historicalDailySpend,
    monthlyHistory,
    dailyProductSpend,
    historicalDailyProductSpend,
    serviceBreakdown,
    productBreakdown,
  };
}

export function generateDemoBilling(now = new Date()) {
  const costs = generateDemoCosts(now);
  const monthlyHistory = costs.monthlyHistory || [];
  let totalCreditsApplied = 0;
  let totalGrossUsage = 0;
  let totalNetBilled = 0;

  const months = monthlyHistory.map((m, idx) => {
    const grossUsageUsd = Number(m.total || 0);
    // Simulate realistic startup AWS Activate / promotional credits offsetting part of monthly bills
    const creditCap = m.isCurrentMonth ? 650 : 1200 + idx * 100;
    const creditsAppliedUsd = Number(Math.min(grossUsageUsd, creditCap).toFixed(2));
    const refundsUsd = 0;
    const netBilledUsd = Number(Math.max(0, grossUsageUsd - creditsAppliedUsd - refundsUsd).toFixed(2));

    totalCreditsApplied = Number((totalCreditsApplied + creditsAppliedUsd).toFixed(2));
    totalGrossUsage = Number((totalGrossUsage + grossUsageUsd).toFixed(2));
    totalNetBilled = Number((totalNetBilled + netBilledUsd).toFixed(2));

    return {
      month: m.month,
      label: m.label,
      status: m.isCurrentMonth ? 'Current (MTD)' : 'Billed',
      isCurrentMonth: Boolean(m.isCurrentMonth),
      grossUsageUsd,
      creditsAppliedUsd,
      refundsUsd,
      netBilledUsd,
    };
  });

  const currentMonth = months.find((m) => m.isCurrentMonth) || months[months.length - 1] || null;
  const pastMonths = months.filter((m) => !m.isCurrentMonth);

  return {
    currency: 'USD',
    totalCreditsApplied,
    currentMonthCreditsApplied: currentMonth?.creditsAppliedUsd || 0,
    totalGrossUsage,
    totalNetBilled,
    pastBilledTotal: Number(pastMonths.reduce((s, m) => s + m.netBilledUsd, 0).toFixed(2)),
    months: months.slice().reverse(),
    source: 'demo-simulation',
  };
}

export class DemoMockStore {
  constructor() {
    this.reset();
  }

  reset() {
    this.resources = createInitialDemoResources();
  }

  getServiceResources(serviceId, regions = []) {
    const items = this.resources[serviceId] || [];
    const filtered =
      regions && regions.length > 0 ? items.filter((item) => regions.includes(item.region)) : items;
    return filtered.map((item) => structuredClone(item));
  }

  findResource(serviceId, resourceId) {
    const items = this.resources[serviceId] || [];
    return items.find((item) => item.id === resourceId) || null;
  }

  updateResourceStatus(serviceId, resourceId, nextStatus) {
    const target = this.findResource(serviceId, resourceId);
    if (!target) return null;
    target.status = nextStatus;
    return structuredClone(target);
  }

  updateResourceProductTag(serviceId, resourceId, product) {
    const target = this.findResource(serviceId, resourceId);
    if (!target) return null;
    target.tags = { ...(target.tags || {}), Product: product };
    return structuredClone(target);
  }
}

export const mockStore = new DemoMockStore();
