import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';

let cachedIdentity = null;
let cachedAt = 0;
const CREDENTIAL_PROBE_TTL_MS = 30_000;

/**
 * Infers the most likely credential source from standard AWS environment hints
 * without ever reading or exposing secret key material.
 */
function inferCredentialSource() {
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    return 'Environment Variables';
  }
  if (process.env.AWS_WEB_IDENTITY_TOKEN_FILE) {
    return 'IAM Role (Web Identity / IRSA)';
  }
  if (
    process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ||
    process.env.AWS_CONTAINER_CREDENTIALS_FULL_URI
  ) {
    return 'IAM Task Role (ECS/Container)';
  }
  if (process.env.AWS_PROFILE) {
    return `AWS Profile (${process.env.AWS_PROFILE} · SSO / ~/.aws/config)`;
  }
  return 'AWS SDK Default Chain (~/.aws/credentials or Instance Role)';
}

/**
 * Probes the standard AWS SDK v3 default credential provider chain and validates
 * identity via STS GetCallerIdentity. Never uses or returns raw secret keys.
 */
export async function detectAwsCredentials({ forceCheck = false, region = 'us-east-1' } = {}) {
  const now = Date.now();
  if (!forceCheck && cachedIdentity && now - cachedAt < CREDENTIAL_PROBE_TTL_MS) {
    return cachedIdentity;
  }

  try {
    const provider = defaultProvider({ timeout: 500, maxRetries: 0 });
    const creds = await Promise.race([
      provider(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Credential provider timed out.')), 4000)
      ),
    ]);
    if (!creds?.accessKeyId) {
      throw new Error('No AWS credentials resolved from default provider chain.');
    }

    const sts = new STSClient({ region, maxAttempts: 1 });
    const identity = await sts.send(new GetCallerIdentityCommand({}), {
      abortSignal: AbortSignal.timeout(4000),
    });

    cachedIdentity = {
      detected: true,
      accountId: identity.Account,
      arn: identity.Arn,
      userId: identity.UserId,
      source: inferCredentialSource(),
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    cachedIdentity = {
      detected: false,
      accountId: null,
      arn: null,
      userId: null,
      source: 'None detected',
      error: err?.message || 'Unable to resolve AWS credentials.',
      checkedAt: new Date().toISOString(),
    };
  }

  cachedAt = now;
  return cachedIdentity;
}

export function clearCredentialCache() {
  cachedIdentity = null;
  cachedAt = 0;
}
