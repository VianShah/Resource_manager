import { EC2Client, CreateTagsCommand } from '@aws-sdk/client-ec2';
import { RDSClient, DescribeDBInstancesCommand, AddTagsToResourceCommand } from '@aws-sdk/client-rds';
import {
  S3Client,
  GetBucketTaggingCommand,
  PutBucketTaggingCommand,
} from '@aws-sdk/client-s3';
import { LambdaClient, TagResourceCommand } from '@aws-sdk/client-lambda';

/**
 * Attempts to persist `Product=<product>` onto the underlying AWS resource when in Live Mode.
 * Always pairs cleanly with local `ProductClassifier` overrides so even read-only IAM sessions work smoothly.
 */
export async function applyLiveAwsProductTag({ resource, product }) {
  const region = resource.region || 'us-east-1';

  try {
    if (resource.service === 'ec2' || resource.service === 'nat') {
      const client = new EC2Client({ region });
      await client.send(
        new CreateTagsCommand({
          Resources: [resource.id],
          Tags: [{ Key: 'Product', Value: product }],
        })
      );
      return { syncedToAws: true, warning: null };
    }

    if (resource.service === 'rds') {
      const client = new RDSClient({ region });
      let arn = resource.metadata?.arn;
      if (!arn) {
        const desc = await client.send(
          new DescribeDBInstancesCommand({ DBInstanceIdentifier: resource.id })
        );
        arn = desc.DBInstances?.[0]?.DBInstanceArn;
      }
      if (!arn) throw new Error('RDS DBInstanceArn unavailable');
      await client.send(
        new AddTagsToResourceCommand({
          ResourceName: arn,
          Tags: [{ Key: 'Product', Value: product }],
        })
      );
      return { syncedToAws: true, warning: null };
    }

    if (resource.service === 's3') {
      const client = new S3Client({ region });
      let existingTags = [];
      try {
        const tagResp = await client.send(new GetBucketTaggingCommand({ Bucket: resource.id }));
        existingTags = (tagResp.TagSet || []).filter((t) => t.Key !== 'Product');
      } catch {
        // Bucket has no existing tag set yet
      }
      await client.send(
        new PutBucketTaggingCommand({
          Bucket: resource.id,
          Tagging: {
            TagSet: [...existingTags, { Key: 'Product', Value: product }],
          },
        })
      );
      return { syncedToAws: true, warning: null };
    }

    if (resource.service === 'lambda' && resource.metadata?.arn) {
      const client = new LambdaClient({ region });
      await client.send(
        new TagResourceCommand({
          Resource: resource.metadata.arn,
          Tags: { Product: product },
        })
      );
      return { syncedToAws: true, warning: null };
    }

    return {
      syncedToAws: false,
      warning: `Applied via CloudPulse classifier rule override (AWS Tagging API not applicable for ${resource.service}).`,
    };
  } catch (err) {
    return {
      syncedToAws: false,
      warning: `Saved local CloudPulse classification override; AWS Tag write skipped (${err.message}).`,
    };
  }
}
