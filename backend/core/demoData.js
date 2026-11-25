/**
 * Realistic simulated AWS environment for out-of-the-box Demo Mode.
 * Supports stateful EC2 transitions so Start / Stop / Reboot behave identically to live AWS.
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
        id: 'i-0f229b8e61d3a99c4',
        name: 'ml-inference-gpu-worker',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'g5.xlarge',
        region: 'us-west-2',
        status: 'running',
        launchTime: daysAgo(6),
        tags: { Environment: 'production', Team: 'ai-ml', CostCenter: 'CC-310', Workload: 'inference' },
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
        id: 'i-0c774d118e52b03a2',
        name: 'staging-batch-runner',
        service: 'ec2',
        serviceName: 'EC2',
        type: 'c6i.2xlarge',
        region: 'us-east-1',
        status: 'stopped',
        launchTime: daysAgo(31),
        tags: { Environment: 'staging', Team: 'data-eng', AutoStop: 'nightly' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'us-east-1c',
          privateIp: '10.0.88.45',
          publicIp: null,
          vpcId: 'vpc-04a91b7c',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-091e56ab30f4c78d1',
        name: 'eu-edge-telemetry-node',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3.large',
        region: 'eu-west-1',
        status: 'running',
        launchTime: daysAgo(45),
        tags: { Environment: 'production', Team: 'observability', Compliance: 'gdpr' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'eu-west-1a',
          privateIp: '10.4.12.90',
          publicIp: '34.244.19.205',
          vpcId: 'vpc-0e1299a0',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
      {
        id: 'i-0d5102f94c8a17e6b',
        name: 'apac-checkout-canary',
        service: 'ec2',
        serviceName: 'EC2',
        type: 't3.medium',
        region: 'ap-south-1',
        status: 'running',
        launchTime: hoursAgo(19),
        tags: { Environment: 'production', Team: 'commerce', Release: 'v2.14.0' },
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
        region: 'us-west-2',
        status: 'stopped',
        launchTime: daysAgo(62),
        tags: { Environment: 'development', Team: 'secops', Owner: 'arpan' },
        actions: ['start', 'stop', 'reboot'],
        metadata: {
          availabilityZone: 'us-west-2a',
          privateIp: '10.2.1.15',
          publicIp: null,
          vpcId: 'vpc-08d32e1f',
          platform: 'Linux/UNIX',
          architecture: 'x86_64',
        },
      },
    ],
    s3: [
      {
        id: 'predixion-prod-datalake-curated',
        name: 'predixion-prod-datalake-curated',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard / Intelligent-Tiering',
        region: 'us-east-1',
        status: 'Active',
        launchTime: daysAgo(290),
        tags: { Environment: 'production', DataTier: 'silver', Encryption: 'aws:kms' },
        actions: [],
        metadata: { storageClass: 'INTELLIGENT_TIERING', versioning: 'Enabled', publicAccessBlocked: true },
      },
      {
        id: 'predixion-ml-model-artifacts-usw2',
        name: 'predixion-ml-model-artifacts-usw2',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard Bucket',
        region: 'us-west-2',
        status: 'Active',
        launchTime: daysAgo(140),
        tags: { Environment: 'production', Team: 'ai-ml', Retention: '365d' },
        actions: [],
        metadata: { storageClass: 'STANDARD', versioning: 'Enabled', publicAccessBlocked: true },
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
        metadata: { storageClass: 'GLACIER_IR', versioning: 'Enabled', publicAccessBlocked: true },
      },
      {
        id: 'predixion-apac-static-assets',
        name: 'predixion-apac-static-assets',
        service: 's3',
        serviceName: 'S3',
        type: 'Standard Bucket',
        region: 'ap-south-1',
        status: 'Active',
        launchTime: daysAgo(95),
        tags: { Environment: 'production', Team: 'frontend', CDN: 'cloudfront' },
        actions: [],
        metadata: { storageClass: 'STANDARD', versioning: 'Suspended', publicAccessBlocked: true },
      },
    ],
    rds: [
      {
        id: 'prod-ledger-postgres-primary',
        name: 'prod-ledger-postgres-primary',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.r6g.large (postgres 16.3)',
        region: 'us-east-1',
        status: 'available',
        launchTime: daysAgo(215),
        tags: { Environment: 'production', Team: 'core-api', MultiAZ: 'true', Backup: 'daily' },
        actions: [],
        metadata: {
          engine: 'postgres',
          engineVersion: '16.3',
          multiAZ: true,
          allocatedStorageGb: 500,
          endpoint: 'prod-ledger-postgres-primary.c9akciq32.us-east-1.rds.amazonaws.com:5432',
        },
      },
      {
        id: 'analytics-warehouse-replica',
        name: 'analytics-warehouse-replica',
        service: 'rds',
        serviceName: 'RDS',
        type: 'db.r6g.xlarge (postgres 16.3)',
        region: 'us-west-2',
        status: 'available',
        launchTime: daysAgo(74),
        tags: { Environment: 'production', Team: 'analytics', Role: 'read-replica' },
        actions: [],
        metadata: {
          engine: 'postgres',
          engineVersion: '16.3',
          multiAZ: false,
          allocatedStorageGb: 1000,
          endpoint: 'analytics-warehouse-replica.c9akciq32.us-west-2.rds.amazonaws.com:5432',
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
        tags: { Environment: 'qa', Team: 'commerce', AutoStop: 'true' },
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
        metadata: { runtime: 'nodejs20.x', memorySizeMb: 256, timeoutSec: 15, handler: 'index.handler' },
      },
      {
        id: 'media-pipeline-transcoder',
        name: 'media-pipeline-transcoder',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'python3.12 (2048 MB)',
        region: 'us-west-2',
        status: 'Active',
        launchTime: daysAgo(12),
        tags: { Environment: 'production', Team: 'ai-ml', Trigger: 's3-put' },
        actions: [],
        metadata: { runtime: 'python3.12', memorySizeMb: 2048, timeoutSec: 180, handler: 'app.lambda_handler' },
      },
      {
        id: 'jwt-edge-authorizer',
        name: 'jwt-edge-authorizer',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'nodejs20.x (128 MB)',
        region: 'eu-west-1',
        status: 'Active',
        launchTime: daysAgo(29),
        tags: { Environment: 'production', Team: 'security', Trigger: 'api-gateway' },
        actions: [],
        metadata: { runtime: 'nodejs20.x', memorySizeMb: 128, timeoutSec: 5, handler: 'auth.verify' },
      },
      {
        id: 'nightly-parquet-compactor',
        name: 'nightly-parquet-compactor',
        service: 'lambda',
        serviceName: 'Lambda',
        type: 'python3.12 (1024 MB)',
        region: 'ap-south-1',
        status: 'Inactive',
        launchTime: daysAgo(52),
        tags: { Environment: 'staging', Team: 'data-eng', Schedule: 'cron-daily' },
        actions: [],
        metadata: { runtime: 'python3.12', memorySizeMb: 1024, timeoutSec: 300, handler: 'compact.run' },
      },
    ],
  };
}

/**
 * Generates deterministic, calendar-accurate Month-to-Date daily spend & EOM forecast
 * anchored to the current date so charts look accurate whenever the app is opened.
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
    'Amazon CloudWatch': 6.4,
    'EC2 - Other': 11.1,
  };

  const dailySpend = [];
  const serviceTotals = Object.fromEntries(Object.keys(serviceWeights).map((s) => [s, 0]));
  let mtdTotal = 0;

  for (let day = 1; day <= currentDay; day++) {
    const dateObj = new Date(Date.UTC(year, month, day));
    const dateStr = dateObj.toISOString().slice(0, 10);
    const weekday = dateObj.getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;

    // Deterministic daily curve with realistic weekday/weekend variance
    const weekendFactor = isWeekend ? 0.81 : 1.04;
    const waveFactor = 0.92 + ((day * 7) % 11) * 0.018;
    const dayServices = {};
    let daySum = 0;

    for (const [serviceName, baseCost] of Object.entries(serviceWeights)) {
      const jitter = 0.94 + ((day * 13 + serviceName.length * 5) % 9) * 0.015;
      const cost = Number((baseCost * weekendFactor * waveFactor * jitter).toFixed(2));
      dayServices[serviceName] = cost;
      serviceTotals[serviceName] = Number((serviceTotals[serviceName] + cost).toFixed(2));
      daySum += cost;
    }

    daySum = Number(daySum.toFixed(2));
    mtdTotal = Number((mtdTotal + daySum).toFixed(2));
    dailySpend.push({
      date: dateStr,
      label: dateStr.slice(5),
      total: daySum,
      services: dayServices,
    });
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
    serviceBreakdown,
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
}

export const mockStore = new DemoMockStore();
