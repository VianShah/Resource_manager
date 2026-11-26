/**
 * Standard AWS On-Demand hourly estimates (USD/hr) for common EC2 and RDS classes.
 * Used to surface real-time active burn rate and projected monthly cost per resource
 * alongside live AWS Cost Explorer totals.
 */
const EC2_HOURLY_USD = {
  't3.micro': 0.0104,
  't3.small': 0.0208,
  't3.medium': 0.0416,
  't3.large': 0.0832,
  't3a.small': 0.0188,
  't3a.medium': 0.0376,
  't3a.large': 0.0752,
  't4g.small': 0.0168,
  't4g.medium': 0.0336,
  't4g.large': 0.0672,
  'c6a.large': 0.0765,
  'c6i.large': 0.085,
  'c6i.xlarge': 0.17,
  'c6i.2xlarge': 0.34,
  'c7g.medium': 0.0363,
  'c7g.large': 0.0725,
  'm6i.large': 0.096,
  'm6i.xlarge': 0.192,
  'g5.xlarge': 1.006,
};

const RDS_HOURLY_USD = {
  'db.t4g.micro': 0.016,
  'db.t4g.small': 0.032,
  'db.t4g.medium': 0.065,
  'db.t3.micro': 0.017,
  'db.t3.small': 0.034,
  'db.t3.medium': 0.068,
  'db.r6g.large': 0.24,
  'db.r6g.xlarge': 0.48,
  'db.m6g.large': 0.171,
};

const HOURS_PER_MONTH = 730;

export function enrichResourceWithCost(resource) {
  const statusLower = String(resource.status || '').toLowerCase();
  const isRunning = ['running', 'available', 'active'].includes(statusLower);
  const tagCount = Object.keys(resource.tags || {}).length;

  let hourlyUsd = 0;
  let monthlyUsd = 0;

  if (resource.service === 'ec2') {
    const rate = EC2_HOURLY_USD[resource.type] ?? 0.065;
    if (isRunning) {
      hourlyUsd = rate;
      monthlyUsd = rate * HOURS_PER_MONTH;
    } else {
      // Stopped EC2 instances still incur minimal EBS snapshot/volume storage (~$2.40/mo baseline)
      hourlyUsd = 0;
      monthlyUsd = 2.4;
    }
  } else if (resource.service === 'rds') {
    const instanceClass = String(resource.type || '').split(' ')[0];
    const baseRate = RDS_HOURLY_USD[instanceClass] ?? 0.09;
    const multiAzMultiplier = resource.metadata?.multiAZ ? 2 : 1;
    const storageMonthly = Number(resource.metadata?.allocatedStorageGb || 20) * 0.115;
    if (isRunning) {
      hourlyUsd = baseRate * multiAzMultiplier;
      monthlyUsd = hourlyUsd * HOURS_PER_MONTH + storageMonthly;
    } else {
      hourlyUsd = 0;
      monthlyUsd = storageMonthly;
    }
  } else if (resource.service === 's3') {
    monthlyUsd = Number(resource.metadata?.estimatedStorageMonthlyUsd || 1.85);
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  } else if (resource.service === 'lambda') {
    monthlyUsd = isRunning ? Number(resource.metadata?.estimatedMonthlyUsd || 1.25) : 0;
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  } else if (resource.service === 'nat') {
    // NAT Gateway base: $0.045/hr (~$32.85/mo) + estimated data processing
    hourlyUsd = isRunning ? Number(resource.metadata?.hourlyRateUsd || 0.058) : 0;
    monthlyUsd = hourlyUsd * HOURS_PER_MONTH;
  } else if (resource.service === 'elb') {
    // Application/Network Load Balancer base ~$0.0225/hr + LCU usage
    hourlyUsd = isRunning ? Number(resource.metadata?.hourlyRateUsd || 0.032) : 0;
    monthlyUsd = hourlyUsd * HOURS_PER_MONTH;
  } else if (resource.service === 'ecs') {
    // ECS Fargate estimate: ap-south-1 ~$0.0425/vCPU-hr + $0.00465/GB-hr per running task
    const vcpu = Number(resource.metadata?.vcpu || 0.5);
    const memGb = Number(resource.metadata?.memoryGb || 1);
    const runningTasks = Number(resource.metadata?.runningCount ?? (isRunning ? 1 : 0));
    const derivedHourly = runningTasks > 0 ? runningTasks * (vcpu * 0.0425 + memGb * 0.00465) : 0;
    hourlyUsd =
      resource.metadata?.hourlyRateUsd !== undefined
        ? isRunning
          ? Number(resource.metadata.hourlyRateUsd)
          : 0
        : derivedHourly;
    monthlyUsd = hourlyUsd * HOURS_PER_MONTH;
  } else if (resource.service === 'elasticache') {
    const rate = EC2_HOURLY_USD[String(resource.type || '').replace(/^cache\./, '')] ?? 0.017;
    hourlyUsd = isRunning ? rate * Number(resource.metadata?.numNodes || 1) : 0;
    monthlyUsd = hourlyUsd * HOURS_PER_MONTH;
  } else if (resource.service === 'dynamodb') {
    monthlyUsd = Number(resource.metadata?.estimatedMonthlyUsd || 0.75);
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  } else if (resource.service === 'bedrock') {
    monthlyUsd = Number(resource.metadata?.estimatedMonthlyUsd || 0);
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  } else if (resource.service === 'codepipeline') {
    monthlyUsd = 1.0;
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  } else if (resource.service === 'ebs') {
    monthlyUsd = Number(resource.metadata?.sizeGb || 50) * 0.08;
    hourlyUsd = monthlyUsd / HOURS_PER_MONTH;
  }

  return {
    ...resource,
    untagged: tagCount === 0,
    estimatedHourlyUsd: Number(hourlyUsd.toFixed(4)),
    estimatedMonthlyUsd: Number(monthlyUsd.toFixed(2)),
  };
}
