import './_env.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAwsErrorBanner,
  describeAwsError,
  getSsoLoginCommand,
  HOSTED_NO_AWS_TITLE,
  isNoCredentialsError,
} from '../../frontend/src/utils/awsErrors.js';

const NO_CREDS = 'EC2 discovery failed across regions (ap-south-1: Could not load credentials from any providers)';
const COST_NO_CREDS = 'AWS Cost Explorer query failed in us-east-1 (Could not load credentials from any providers). Confirm Cost Explorer is activated in the AWS Console';
const EXPIRED = 'The SSO session associated with this profile has expired or is otherwise invalid';

test('hosted server without AWS keys says AWS is not connected and points at Render, never at aws sso login', () => {
  const b = buildAwsErrorBanner([{ service: 'ec2', message: NO_CREDS }, { service: 'Cost Explorer', message: COST_NO_CREDS }], { source: 'None detected' }, { hosted: true });
  assert.equal(b.title, HOSTED_NO_AWS_TITLE);
  assert.equal(b.hostedAws, true);
  assert.match(b.message, /Render/);
  assert.match(b.message, /AWS_ACCESS_KEY_ID/);
  assert.match(b.message, /iam-policy-readonly\.json/);
  assert.equal(b.ssoExpired, undefined, 'no SSO login button or command on a server');
  assert.equal(b.cliCommand, undefined);
  assert.ok(!/aws sso login/.test(`${b.title} ${b.message}`));
});

test('hosted server with rejected keys gets a different, accurate message', () => {
  const b = buildAwsErrorBanner([{ service: 'ec2', message: 'ExpiredToken: The security token included in the request is expired' }], null, { hosted: true });
  assert.match(b.title, /rejected the keys/);
  assert.match(b.message, /Environment tab/);
});

test('local development keeps the SSO banner with the login command (unchanged behaviour)', () => {
  const b = buildAwsErrorBanner([{ service: 'ec2', message: EXPIRED }], { source: 'AWS Profile (AWSAdministratorAccess-663345616667 · SSO)' }, { hosted: false });
  assert.equal(b.ssoExpired, true);
  assert.equal(b.title, 'AWS SSO Session Expired');
  assert.match(b.cliCommand, /^aws sso login --profile AWSAdministratorAccess-/);
  // default (no options) is local
  assert.equal(buildAwsErrorBanner([{ service: 'ec2', message: NO_CREDS }], null).ssoExpired, true);
});

test('other errors are reported as partial-discovery warnings in both modes', () => {
  for (const hosted of [true, false]) {
    const b = buildAwsErrorBanner([{ service: 'rds', message: 'AccessDenied: not authorized to perform rds:DescribeDBInstances' }], null, { hosted });
    assert.match(b.message, /Partial discovery warning \(1\)/);
    assert.match(b.message, /AccessDenied/);
  }
  assert.equal(buildAwsErrorBanner([], null), null);
  assert.equal(buildAwsErrorBanner(undefined, null), null);
});

test('describeAwsError gives the AWS card a one-line, mode-aware reason', () => {
  assert.match(describeAwsError(COST_NO_CREDS, { hosted: true }), /not connected on this server.*Render/);
  assert.match(describeAwsError(COST_NO_CREDS, { hosted: false }), /local AWS login \(SSO\)/);
  assert.match(describeAwsError('ExpiredToken: expired', { hosted: true }), /rejected the keys/);
  assert.equal(describeAwsError('Throttling: Rate exceeded', { hosted: true }), 'Throttling: Rate exceeded');
  assert.equal(describeAwsError('', { hosted: true }), '');
  assert.equal(isNoCredentialsError(COST_NO_CREDS), true);
  assert.equal(isNoCredentialsError('Throttling'), false);
});

test('SSO login command is built from the profile name', () => {
  assert.equal(getSsoLoginCommand({ source: 'AWS_PROFILE=my-profile' }), 'aws sso login --profile my-profile');
  assert.equal(getSsoLoginCommand({ source: 'default chain' }), 'aws sso login');
  assert.equal(getSsoLoginCommand(null), 'aws sso login');
});
