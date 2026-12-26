import { EC2Client, DescribeNatGatewaysCommand, DescribeVolumesCommand } from '@aws-sdk/client-ec2';
import {
  ECSClient,
  ListClustersCommand,
  ListServicesCommand,
  DescribeServicesCommand,
  DescribeTaskDefinitionCommand,
} from '@aws-sdk/client-ecs';
import {
  ElasticLoadBalancingV2Client,
  DescribeLoadBalancersCommand,
  DescribeTagsCommand as DescribeElbTagsCommand,
} from '@aws-sdk/client-elastic-load-balancing-v2';
import {
  ElastiCacheClient,
  DescribeCacheClustersCommand,
  DescribeServerlessCachesCommand,
  ListTagsForResourceCommand as ListCacheTagsCommand,
} from '@aws-sdk/client-elasticache';
import {
  DynamoDBClient,
  ListTablesCommand,
  DescribeTableCommand,
  ListTagsOfResourceCommand as ListDynamoTagsCommand,
} from '@aws-sdk/client-dynamodb';
import {
  ResourceGroupsTaggingAPIClient,
  GetResourcesCommand,
} from '@aws-sdk/client-resource-groups-tagging-api';
import { normalizeTags } from '../core/pluginRegistry.js';

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Supplemental Infrastructure & Full-Account AWS Discovery:
 * `ecs`, `elb`, `nat`, `elasticache`, `dynamodb`, `ebs`, `bedrock`, and `codepipeline`.
 * Runs alongside the core 4 service plugins (`ec2`, `s3`, `rds`, `lambda`).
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
      // 1. ECS Clusters + Services + Task Definition vCPU/Memory specs
      const discoverEcs = async () => {
        try {
          const ecs = new ECSClient({ region });
          const clustersResp = await ecs.send(new ListClustersCommand({}));
          const taskDefCache = new Map();

          for (const clusterArn of clustersResp.clusterArns || []) {
            const clusterName = clusterArn.split('/').pop() || clusterArn;
            const serviceArns = [];
            let nextToken;
            do {
              const ls = await ecs.send(
                new ListServicesCommand({ cluster: clusterArn, maxResults: 100, nextToken })
              );
              serviceArns.push(...(ls.serviceArns || []));
              nextToken = ls.nextToken;
            } while (nextToken);

            for (const batch of chunk(serviceArns, 10)) {
              const desc = await ecs.send(
                new DescribeServicesCommand({
                  cluster: clusterArn,
                  services: batch,
                  include: ['TAGS'],
                })
              );

              // Preload unique task definitions cleanly
              const uniqueTaskDefs = Array.from(
                new Set((desc.services || []).map((s) => s.taskDefinition).filter(Boolean))
              ).filter((td) => !taskDefCache.has(td));

              await Promise.allSettled(
                uniqueTaskDefs.map(async (tdArn) => {
                  try {
                    const tdResp = await ecs.send(
                      new DescribeTaskDefinitionCommand({ taskDefinition: tdArn })
                    );
                    const td = tdResp.taskDefinition || {};
                    taskDefCache.set(tdArn, {
                      vcpu: td.cpu ? Number(td.cpu) / 1024 : 0.5,
                      memoryGb: td.memory ? Number(td.memory) / 1024 : 1,
                    });
                  } catch {
                    taskDefCache.set(tdArn, { vcpu: 0.5, memoryGb: 1 });
                  }
                })
              );

              for (const svc of desc.services || []) {
                const tags = {};
                for (const t of svc.tags || []) {
                  if (t.key) tags[t.key] = t.value ?? '';
                }
                const spec = taskDefCache.get(svc.taskDefinition) || { vcpu: 0.5, memoryGb: 1 };
                const running = Number(svc.runningCount || 0);
                const desired = Number(svc.desiredCount || 0);
                const status = running > 0 ? 'running' : desired > 0 ? 'pending' : 'stopped';
                const hourlyRateUsd =
                  running > 0 ? Number((running * (spec.vcpu * 0.0425 + spec.memoryGb * 0.00465)).toFixed(4)) : 0;

                items.push({
                  id: `${clusterName}/${svc.serviceName}`,
                  name: svc.serviceName,
                  service: 'ecs',
                  serviceName: 'ECS',
                  type: `${svc.launchType || 'FARGATE'} · ${spec.vcpu} vCPU/${spec.memoryGb}GB (${running}/${desired} tasks)`,
                  region,
                  status,
                  launchTime: svc.createdAt ? new Date(svc.createdAt).toISOString() : null,
                  tags,
                  actions: [],
                  metadata: {
                    arn: svc.serviceArn,
                    clusterName,
                    launchType: svc.launchType || 'FARGATE',
                    runningCount: running,
                    desiredCount: desired,
                    vcpu: spec.vcpu,
                    memoryGb: spec.memoryGb,
                    hourlyRateUsd,
                  },
                });
              }
            }
          }
        } catch {
          // Graceful skip if DescribeServices permission absent
        }
      };

      // 2. Application & Network Load Balancers (elbv2)
      const discoverElb = async () => {
        try {
          const elb = new ElasticLoadBalancingV2Client({ region });
          const lbResp = await elb.send(new DescribeLoadBalancersCommand({}));
          const lbs = lbResp.LoadBalancers || [];
          const tagsByArn = new Map();

          for (const batch of chunk(lbs.map((l) => l.LoadBalancerArn).filter(Boolean), 20)) {
            try {
              const tResp = await elb.send(new DescribeElbTagsCommand({ ResourceArns: batch }));
              for (const td of tResp.TagDescriptions || []) {
                tagsByArn.set(td.ResourceArn, normalizeTags(td.Tags));
              }
            } catch {
              // Ignore tag failures
            }
          }

          for (const lb of lbs) {
            const stateCode = String(lb.State?.Code || '').toLowerCase();
            const status = stateCode === 'active' ? 'active' : stateCode || 'unknown';
            const lbType = lb.Type === 'network' ? 'Network LB' : 'Application LB';
            items.push({
              id: lb.LoadBalancerName,
              name: lb.LoadBalancerName,
              service: 'elb',
              serviceName: 'ELB',
              type: `${lbType} (${lb.Scheme || 'internet-facing'})`,
              region,
              status,
              launchTime: lb.CreatedTime ? new Date(lb.CreatedTime).toISOString() : null,
              tags: tagsByArn.get(lb.LoadBalancerArn) || {},
              actions: [],
              metadata: {
                arn: lb.LoadBalancerArn,
                endpoint: lb.DNSName || null,
                vpcId: lb.VpcId || null,
                hourlyRateUsd: status === 'active' ? 0.032 : 0,
              },
            });
          }
        } catch {
          // Graceful skip if ELB permission absent
        }
      };

      // 3. NAT Gateways + EBS Volumes (EC2)
      const discoverEc2NetAndStorage = async () => {
        const ec2 = new EC2Client({ region });
        try {
          const natResp = await ec2.send(new DescribeNatGatewaysCommand({}));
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
          // Ignore NAT permission error
        }

        try {
          const volResp = await ec2.send(new DescribeVolumesCommand({}));
          for (const vol of volResp.Volumes || []) {
            const tags = normalizeTags(vol.Tags);
            const inUse = vol.State === 'in-use';
            items.push({
              id: vol.VolumeId,
              name: tags.Name ? `${tags.Name}-ebs` : vol.VolumeId,
              service: 'ebs',
              serviceName: 'EBS',
              type: `${vol.VolumeType || 'gp3'} · ${vol.Size || 0} GB`,
              region,
              status: inUse ? 'active' : 'stopped',
              launchTime: vol.CreateTime ? new Date(vol.CreateTime).toISOString() : null,
              tags,
              actions: [],
              metadata: {
                sizeGb: Number(vol.Size || 0),
                attachedTo: vol.Attachments?.[0]?.InstanceId || null,
                iops: vol.Iops || null,
                encrypted: Boolean(vol.Encrypted),
              },
            });
          }
        } catch {
          // Ignore EBS permission error
        }
      };

      // 4. ElastiCache Clusters (Redis / Valkey)
      const discoverElastiCache = async () => {
        try {
          const ec = new ElastiCacheClient({ region });
          const resp = await ec.send(new DescribeCacheClustersCommand({}));
          for (const c of resp.CacheClusters || []) {
            let tags = {};
            if (c.ARN) {
              try {
                const tResp = await ec.send(new ListCacheTagsCommand({ ResourceName: c.ARN }));
                tags = normalizeTags(tResp.TagList);
              } catch {
                // Ignore tag error
              }
            }
            const status = String(c.CacheClusterStatus || '').toLowerCase() === 'available' ? 'available' : 'stopped';
            items.push({
              id: c.CacheClusterId,
              name: c.CacheClusterId,
              service: 'elasticache',
              serviceName: 'ElastiCache',
              type: `${c.Engine || 'redis'} · ${c.CacheNodeType || 'cache.t4g.small'}`,
              region,
              status,
              launchTime: c.CacheClusterCreateTime ? new Date(c.CacheClusterCreateTime).toISOString() : null,
              tags,
              actions: [],
              metadata: {
                arn: c.ARN,
                engine: c.Engine,
                numNodes: c.NumCacheNodes || 1,
              },
            });
          }
        } catch {
          // Ignore ElastiCache permission error
        }
        try {
          const ec = new ElastiCacheClient({ region });
          const resp = await ec.send(new DescribeServerlessCachesCommand({}));
          for (const c of resp.ServerlessCaches || []) {
            items.push({
              id: c.ServerlessCacheName,
              name: c.ServerlessCacheName,
              service: 'elasticache',
              serviceName: 'ElastiCache',
              type: `${c.Engine || 'valkey'} · serverless`,
              region,
              status: String(c.Status || '').toLowerCase() === 'available' ? 'available' : 'stopped',
              launchTime: c.CreateTime ? new Date(c.CreateTime).toISOString() : null,
              tags: {},
              actions: [],
              metadata: { arn: c.ARN, engine: c.Engine },
            });
          }
        } catch {
          // Needs elasticache:DescribeServerlessCaches; without it the cost still shows, only not the name
        }
      };

      // 5. DynamoDB Tables
      const discoverDynamoDb = async () => {
        try {
          const ddb = new DynamoDBClient({ region });
          const ls = await ddb.send(new ListTablesCommand({}));
          for (const tableName of ls.TableNames || []) {
            try {
              const desc = await ddb.send(new DescribeTableCommand({ TableName: tableName }));
              const tbl = desc.Table || {};
              let tags = {};
              if (tbl.TableArn) {
                try {
                  const tResp = await ddb.send(new ListDynamoTagsCommand({ ResourceArn: tbl.TableArn }));
                  tags = normalizeTags(tResp.Tags);
                } catch {
                  // Ignore tag error
                }
              }
              items.push({
                id: tableName,
                name: tableName,
                service: 'dynamodb',
                serviceName: 'DynamoDB',
                type: `${tbl.BillingModeSummary?.BillingMode || 'PAY_PER_REQUEST'} · ${tbl.ItemCount ?? 0} items`,
                region,
                status: String(tbl.TableStatus || '').toUpperCase() === 'ACTIVE' ? 'active' : 'stopped',
                launchTime: tbl.CreationDateTime ? new Date(tbl.CreationDateTime).toISOString() : null,
                tags,
                actions: [],
                metadata: {
                  arn: tbl.TableArn,
                  estimatedMonthlyUsd: 0.75,
                },
              });
            } catch {
              // Skip unreadable table
            }
          }
        } catch {
          // Ignore DynamoDB permission error
        }
      };

      // 6. Bedrock AgentCore & CodePipelines via Resource Groups Tagging API
      const discoverTaggedWorkloads = async () => {
        try {
          const tagApi = new ResourceGroupsTaggingAPIClient({ region });
          const resp = await tagApi.send(
            new GetResourcesCommand({
              ResourceTypeFilters: ['bedrock-agentcore', 'codepipeline'],
              ResourcesPerPage: 100,
            })
          );
          for (const entry of resp.ResourceTagMappingList || []) {
            const arn = entry.ResourceARN || '';
            const parts = arn.split(':');
            const arnSvc = parts[2];
            const resourcePart = parts.slice(5).join(':');
            const tags = normalizeTags(entry.Tags);

            if (arnSvc === 'bedrock-agentcore') {
              // Surface top-level AgentCore runtimes & harnesses uniquely
              const segs = resourcePart.split('/');
              const kind = segs[0] || 'agentcore';
              if (!['harness', 'runtime'].includes(kind)) continue;
              const shortName = segs[1] || resourcePart;
              // The tagging API repeats an item once per endpoint or version.
              if (items.some((x) => x.service === 'bedrock' && x.id === shortName)) continue;
              items.push({
                id: shortName,
                name: shortName,
                service: 'bedrock',
                serviceName: 'Bedrock',
                type: `Bedrock AgentCore (${kind})`,
                region,
                status: shortName.includes('idle') ? 'stopped' : 'active',
                launchTime: null,
                tags,
                actions: [],
                metadata: {
                  arn,
                  estimatedMonthlyUsd: 0, // AWS has billed nothing for AgentCore itself; model use is on the Bedrock bill
                },
              });
            } else if (arnSvc === 'codepipeline') {
              items.push({
                id: resourcePart,
                name: resourcePart,
                service: 'codepipeline',
                serviceName: 'CodePipeline',
                type: 'CI/CD Pipeline',
                region,
                status: 'active',
                launchTime: null,
                tags,
                actions: [],
                metadata: { arn },
              });
            }
          }
        } catch {
          // Ignore Tagging API permission errors
        }
      };

      await Promise.allSettled([
        discoverEcs(),
        discoverElb(),
        discoverEc2NetAndStorage(),
        discoverElastiCache(),
        discoverDynamoDb(),
        discoverTaggedWorkloads(),
      ]);
    })
  );

  return items;
}
