import {
  S3Client,
  ListBucketsCommand,
  GetBucketLocationCommand,
  GetBucketTaggingCommand,
} from '@aws-sdk/client-s3';
import { normalizeTags } from '../core/pluginRegistry.js';

function normalizeS3Location(locationConstraint) {
  if (!locationConstraint) return 'us-east-1';
  if (locationConstraint === 'EU') return 'eu-west-1';
  return locationConstraint;
}

async function mapWithConcurrency(items, limit, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += limit) {
    const batch = items.slice(i, i + limit);
    const settled = await Promise.allSettled(batch.map(fn));
    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value) {
        results.push(item.value);
      }
    }
  }
  return results;
}

export default {
  id: 's3',
  name: 'S3 Buckets',
  category: 'Storage',
  global: true,
  supportedActions: [],

  async listResources({ regions = [], demoMode = true, mockStore }) {
    if (demoMode) {
      return mockStore.getServiceResources('s3', regions);
    }

    const globalClient = new S3Client({ region: 'us-east-1' });
    const regionalClients = new Map([['us-east-1', globalClient]]);
    const getRegionalClient = (reg) => {
      if (!regionalClients.has(reg)) {
        regionalClients.set(reg, new S3Client({ region: reg }));
      }
      return regionalClients.get(reg);
    };

    const listResp = await globalClient.send(new ListBucketsCommand({}));
    const buckets = listResp.Buckets || [];

    const mapped = await mapWithConcurrency(buckets, 16, async (bucket) => {
      let bucketRegion = 'us-east-1';
      try {
        const locResp = await globalClient.send(
          new GetBucketLocationCommand({ Bucket: bucket.Name })
        );
        bucketRegion = normalizeS3Location(locResp.LocationConstraint);
      } catch {
        // Fallback to us-east-1 if GetBucketLocation is restricted
      }

      if (regions.length > 0 && !regions.includes(bucketRegion)) {
        return null;
      }

      let tags = {};
      try {
        const regionalClient = getRegionalClient(bucketRegion);
        const tagResp = await regionalClient.send(
          new GetBucketTaggingCommand({ Bucket: bucket.Name })
        );
        tags = normalizeTags(tagResp.TagSet);
      } catch {
        // NoSuchTagSet is expected for untagged buckets
      }

      return {
        id: bucket.Name,
        name: bucket.Name,
        service: 's3',
        serviceName: 'S3',
        type: 'S3 Bucket',
        region: bucketRegion,
        status: 'Active',
        launchTime: bucket.CreationDate ? new Date(bucket.CreationDate).toISOString() : null,
        tags,
        actions: [],
        metadata: {
          storageClass: 'STANDARD',
          arn: `arn:aws:s3:::${bucket.Name}`,
        },
      };
    });

    return mapped;
  },
};
