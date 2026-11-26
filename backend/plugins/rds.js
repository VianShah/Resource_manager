import { RDSClient, DescribeDBInstancesCommand } from '@aws-sdk/client-rds';
import { normalizeTags } from '../core/pluginRegistry.js';

async function listRegionDbInstances(region) {
  const client = new RDSClient({ region });
  const items = [];
  let marker;

  do {
    const resp = await client.send(new DescribeDBInstancesCommand({ Marker: marker }));
    for (const db of resp.DBInstances || []) {
      const tags = normalizeTags(db.TagList);
      items.push({
        id: db.DBInstanceIdentifier,
        name: db.DBInstanceIdentifier,
        service: 'rds',
        serviceName: 'RDS',
        type: `${db.DBInstanceClass || 'db'} (${db.Engine || 'sql'}${db.EngineVersion ? ` ${db.EngineVersion}` : ''})`,
        region,
        status: db.DBInstanceStatus || 'unknown',
        launchTime: db.InstanceCreateTime ? new Date(db.InstanceCreateTime).toISOString() : null,
        tags,
        actions: [],
        metadata: {
          engine: db.Engine || null,
          engineVersion: db.EngineVersion || null,
          multiAZ: Boolean(db.MultiAZ),
          allocatedStorageGb: db.AllocatedStorage || null,
          arn: db.DBInstanceArn || null,
          endpoint: db.Endpoint?.Address
            ? `${db.Endpoint.Address}:${db.Endpoint.Port}`
            : null,
        },
      });
    }
    marker = resp.Marker;
  } while (marker);

  return items;
}

export default {
  id: 'rds',
  name: 'RDS Databases',
  category: 'Database',
  global: false,
  supportedActions: [],

  async listResources({ regions = [], demoMode = true, mockStore }) {
    if (demoMode) {
      return mockStore.getServiceResources('rds', regions);
    }

    const scanRegions = regions.length > 0 ? regions : ['us-east-1'];
    const settled = await Promise.allSettled(scanRegions.map((r) => listRegionDbInstances(r)));

    const resources = [];
    const errors = [];
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        resources.push(...res.value);
      } else {
        errors.push(`${scanRegions[idx]}: ${res.reason?.message}`);
      }
    });

    if (resources.length === 0 && errors.length === scanRegions.length) {
      throw new Error(`RDS discovery failed across regions (${errors.join('; ')})`);
    }
    return resources;
  },
};
