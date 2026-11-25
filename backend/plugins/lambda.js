import { LambdaClient, ListFunctionsCommand, ListTagsCommand } from '@aws-sdk/client-lambda';

async function listRegionFunctions(region) {
  const client = new LambdaClient({ region });
  const rawFunctions = [];
  let marker;

  do {
    const resp = await client.send(new ListFunctionsCommand({ Marker: marker }));
    rawFunctions.push(...(resp.Functions || []));
    marker = resp.NextMarker;
  } while (marker);

  const items = [];
  for (let i = 0; i < rawFunctions.length; i += 6) {
    const batch = rawFunctions.slice(i, i + 6);
    const tagged = await Promise.all(
      batch.map(async (fn) => {
        let tags = {};
        try {
          if (fn.FunctionArn) {
            const tagResp = await client.send(new ListTagsCommand({ Resource: fn.FunctionArn }));
            tags = tagResp.Tags || {};
          }
        } catch {
          // Non-fatal if ListTags permission is omitted
        }

        return {
          id: fn.FunctionName,
          name: fn.FunctionName,
          service: 'lambda',
          serviceName: 'Lambda',
          type: `${fn.Runtime || fn.PackageType || 'container'} (${fn.MemorySize || 128} MB)`,
          region,
          status: fn.State || 'Active',
          launchTime: fn.LastModified ? new Date(fn.LastModified).toISOString() : null,
          tags,
          actions: [],
          metadata: {
            runtime: fn.Runtime || fn.PackageType || null,
            memorySizeMb: fn.MemorySize || null,
            timeoutSec: fn.Timeout || null,
            handler: fn.Handler || null,
            codeSizeBytes: fn.CodeSize || null,
            arn: fn.FunctionArn || null,
          },
        };
      })
    );
    items.push(...tagged);
  }

  return items;
}

export default {
  id: 'lambda',
  name: 'Lambda Functions',
  category: 'Serverless',
  global: false,
  supportedActions: [],

  async listResources({ regions = [], demoMode = true, mockStore }) {
    if (demoMode) {
      return mockStore.getServiceResources('lambda', regions);
    }

    const scanRegions = regions.length > 0 ? regions : ['us-east-1'];
    const settled = await Promise.allSettled(scanRegions.map((r) => listRegionFunctions(r)));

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
      throw new Error(`Lambda discovery failed across regions (${errors.join('; ')})`);
    }
    return resources;
  },
};
