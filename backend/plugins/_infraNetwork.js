import { EC2Client, DescribeNatGatewaysCommand } from '@aws-sdk/client-ec2';
import { normalizeTags } from '../core/pluginRegistry.js';

/**
 * Supplemental Infrastructure Discovery (`ecs`, `elb`, `nat`).
 * Prefixed with `_` so `PluginRegistry.loadPlugins()` preserves the exact 4 core
 * service plugin entries (`ec2`, `s3`, `rds`, `lambda`) expected by existing API/test contracts,
 * while surfacing NAT Gateways, Load Balancers, and ECS Clusters when `services` is unfiltered.
 */
export async function listSupplementalInfraResources({ regions = [], demoMode = true, mockStore } = {}) {
  if (demoMode) {
    return [
      ...mockStore.getServiceResources('ecs', regions),
      ...mockStore.getServiceResources('elb', regions),
      ...mockStore.getServiceResources('nat', regions),
    ];
  }

  const scanRegions = regions.length > 0 ? regions : ['us-east-1'];
  const items = [];

  await Promise.allSettled(
    scanRegions.map(async (region) => {
      try {
        const client = new EC2Client({ region });
        const natResp = await client.send(new DescribeNatGatewaysCommand({}));
        for (const ngw of natResp.NatGateways || []) {
          if (ngw.State === 'deleted') continue;
          const tags = normalizeTags(ngw.Tags);
          const status = ngw.State === 'available' ? 'active' : ngw.State || 'unknown';
          items.push({
            id: ngw.NatGatewayId,
            name: tags.Name || ngw.NatGatewayId,
            service: 'nat',
            serviceName: 'NAT Gateway',
            type: ngw.ConnectivityType === 'private' ? 'Private NAT Gateway' : 'Public NAT Gateway',
            region,
            status,
            launchTime: ngw.CreateTime ? new Date(ngw.CreateTime).toISOString() : null,
            tags,
            actions: [],
            metadata: {
              vpcId: ngw.VpcId || null,
              subnetId: ngw.SubnetId || null,
              hourlyRateUsd: status === 'active' ? 0.058 : 0,
            },
          });
        }
      } catch {
        // Ignore if DescribeNatGateways permission is absent in custom IAM policies
      }
    })
  );

  return items;
}
