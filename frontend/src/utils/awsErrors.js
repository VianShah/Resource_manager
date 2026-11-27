// How AWS connection problems are explained on screen. Pure functions so the backend test runner can check them.
//
// Locally the usual cause is an expired AWS SSO session on the laptop, so we show the `aws sso login` command.
// On a hosted server (Render) there is no laptop session at all: the fix is read-only AWS keys in the host's
// environment settings. Showing `aws sso login` there would send people the wrong way.

export const SSO_ERROR_RE =
  /token is expired|sso session|expiredtoken|invalidclienttokenid|credentialsprovidererror|unable to load credentials|could not load credentials/i;

export const NO_CREDENTIALS_RE = /could not load credentials|unable to load credentials|credentialsprovidererror|no valid aws credentials/i;

export const isNoCredentialsError = (message) => NO_CREDENTIALS_RE.test(String(message || ''));

export function getSsoLoginCommand(credentials) {
  const source = String(credentials?.source || '');
  const match =
    source.match(/AWS_PROFILE=([A-Za-z0-9._-]+)/i) ||
    source.match(/profile[:\s(]+([A-Za-z0-9._-]+-\d{12})/i) ||
    source.match(/\(([^)]+)\)/);
  const profile = match?.[1]?.trim();
  if (profile && !/default chain|sdk|environment/i.test(profile)) {
    return `aws sso login --profile ${profile}`;
  }
  return 'aws sso login';
}

export const HOSTED_NO_AWS_TITLE = 'AWS is not connected on this server';
export const HOSTED_NO_AWS_MESSAGE =
  'This hosted dashboard has no AWS credentials. AWS single sign-on only works on a laptop, so the SSO login on your computer cannot be used here. ' +
  'In Render, open this service’s Environment tab, add AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY for a read-only IAM user (policy: iam-policy-readonly.json), and let it redeploy. Until then the AWS figures stay empty.';
export const HOSTED_REJECTED_TITLE = 'AWS rejected the keys on this server';
export const HOSTED_REJECTED_MESSAGE =
  'AWS refused the credentials set on this server (expired or wrong keys). Check AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY in Render’s Environment tab, and that the IAM user is active.';

/** One-line explanation of why an AWS call failed, for places that have no room for a banner (the AWS card). */
export function describeAwsError(message, { hosted = false } = {}) {
  const text = String(message || '').trim();
  if (!text) return '';
  if (hosted && isNoCredentialsError(text)) return 'AWS is not connected on this server: add read-only AWS keys in Render’s Environment tab (see HOSTING.md).';
  if (hosted && SSO_ERROR_RE.test(text)) return 'AWS rejected the keys set on this server. Check them in Render’s Environment tab.';
  if (!hosted && SSO_ERROR_RE.test(text)) return 'Your local AWS login (SSO) has expired or is missing. Run the aws sso login command, then click Retry.';
  return text;
}

export function buildAwsErrorBanner(errors, credentials, { hosted = false } = {}) {
  const normalized = (errors || []).filter((e) => e && e.message);
  if (normalized.length === 0) return null;

  const ssoErrors = normalized.filter((e) => SSO_ERROR_RE.test(String(e.message)));
  const otherErrors = normalized.filter((e) => !SSO_ERROR_RE.test(String(e.message)));
  const affectedServices = Array.from(new Set(ssoErrors.map((e) => String(e.service || 'AWS').toUpperCase())));

  if (ssoErrors.length > 0 && hosted) {
    const noCreds = ssoErrors.some((e) => isNoCredentialsError(e.message));
    return {
      type: 'warning',
      hostedAws: true,
      services: affectedServices,
      title: noCreds ? HOSTED_NO_AWS_TITLE : HOSTED_REJECTED_TITLE,
      message: noCreds ? HOSTED_NO_AWS_MESSAGE : HOSTED_REJECTED_MESSAGE,
    };
  }

  if (ssoErrors.length > 0) {
    const cliCommand = getSsoLoginCommand(credentials);
    const extraNote =
      otherErrors.length > 0
        ? ` Additional warnings: ${otherErrors
            .slice(0, 2)
            .map((e) => `${String(e.service || '').toUpperCase()}: ${e.message}`)
            .join(' · ')}`
        : '';
    return {
      type: 'warning',
      ssoExpired: true,
      services: affectedServices,
      cliCommand,
      title: 'AWS SSO Session Expired',
      message: `Your local AWS SSO token has expired for ${affectedServices.join(', ')}. Refresh your session in a terminal and click Retry, or switch to Demo Mode to explore CloudPulse right away.${extraNote}`,
    };
  }

  const deduped = [];
  const seenMsg = new Set();
  for (const e of otherErrors) {
    const key = `${e.service || ''}:${e.message}`;
    if (!seenMsg.has(key)) {
      seenMsg.add(key);
      deduped.push(`${String(e.service || 'AWS').toUpperCase()}: ${e.message}`);
    }
  }
  return {
    type: 'warning',
    message: `Partial discovery warning (${deduped.length}): ${deduped.slice(0, 3).join(' · ')}${
      deduped.length > 3 ? ` (+${deduped.length - 3} more)` : ''
    }`,
  };
}
