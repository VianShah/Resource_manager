import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ECSClient, ListClustersCommand, ListServicesCommand, DescribeServicesCommand } from '@aws-sdk/client-ecs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

/**
 * Collects recent Git commits/pushes from the local repository (if present).
 */
async function getRecentGitPushes(limit = 6) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', REPO_ROOT, 'log', `-n`, String(limit), '--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI%x1f%D'],
      { timeout: 3000 }
    );
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, subject, author, timestamp, refs] = line.split('\x1f');
        const pushedToOrigin = /origin\//.test(refs || '');
        return {
          id: `git-${shortHash}`,
          kind: 'git-push',
          source: 'Git',
          title: subject || shortHash,
          detail: `${shortHash} · ${author}${pushedToOrigin ? ' · origin/main' : ''}`,
          status: pushedToOrigin ? 'pushed' : 'committed',
          timestamp,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Collects recent ECS deployments across active regions in Live AWS mode.
 */
async function getLiveEcsDeployments(regions = []) {
  const deployments = [];
  await Promise.allSettled(
    regions.map(async (region) => {
      try {
        const ecs = new ECSClient({ region });
        const clusters = await ecs.send(new ListClustersCommand({}));
        for (const clusterArn of clusters.clusterArns || []) {
          const clusterName = clusterArn.split('/').pop() || clusterArn;
          const ls = await ecs.send(new ListServicesCommand({ cluster: clusterArn, maxResults: 20 }));
          const serviceArns = ls.serviceArns || [];
          if (serviceArns.length === 0) continue;
          const desc = await ecs.send(
            new DescribeServicesCommand({ cluster: clusterArn, services: serviceArns.slice(0, 10) })
          );
          for (const svc of desc.services || []) {
            for (const dep of (svc.deployments || []).slice(0, 2)) {
              const tdName = dep.taskDefinition ? dep.taskDefinition.split('/').pop() : 'task';
              deployments.push({
                id: `ecs-${svc.serviceName}-${dep.id}`,
                kind: 'ecs-deploy',
                source: 'ECS',
                title: `${svc.serviceName} (${tdName})`,
                detail: `${clusterName} · ${region} · ${dep.runningCount}/${dep.desiredCount} tasks`,
                status: String(dep.rolloutState || dep.status || 'PRIMARY').toLowerCase(),
                timestamp: dep.updatedAt ? new Date(dep.updatedAt).toISOString() : new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // Non-fatal if ECS permissions are absent
      }
    })
  );
  return deployments;
}

/**
 * Builds a unified recent pushes & deployments feed from Git, Lambda updates, and ECS rollouts.
 */
export async function getRecentDeployments({ resources = [], regions = [], demoMode = true } = {}) {
  const [gitEvents, liveEcs] = await Promise.all([
    getRecentGitPushes(5),
    demoMode ? Promise.resolve([]) : getLiveEcsDeployments(regions),
  ]);

  const lambdaUpdates = resources
    .filter((r) => r.service === 'lambda' && r.launchTime)
    .map((r) => ({
      id: `lambda-${r.region}-${r.id}`,
      kind: 'lambda-deploy',
      source: 'Lambda',
      title: `${r.name} code/config updated`,
      detail: `${r.region} · ${r.type}`,
      status: 'deployed',
      timestamp: r.launchTime,
    }));

  const demoEcs = demoMode
    ? resources
        .filter((r) => r.service === 'ecs')
        .map((r) => ({
          id: `ecs-demo-${r.id}`,
          kind: 'ecs-deploy',
          source: 'ECS',
          title: `${r.name} rollout completed`,
          detail: `${r.region} · ${r.type}`,
          status: 'completed',
          timestamp: r.launchTime || new Date(Date.now() - 86_400_000).toISOString(),
        }))
    : [];

  return [...gitEvents, ...liveEcs, ...demoEcs, ...lambdaUpdates]
    .filter((item) => item.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 15);
}
