import {
  EC2Client,
  DescribeInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  RebootInstancesCommand,
} from '@aws-sdk/client-ec2';
import { normalizeTags } from '../core/pluginRegistry.js';
import { enrichResourceWithCost } from '../core/pricingEstimator.js';
import { defaultProductClassifier } from '../core/productClassifier.js';

const ACTION_TRANSITIONS = {
  start: { transitional: 'pending', target: 'running', blockedWhen: ['running', 'pending', 'stopping', 'rebooting', 'terminated'] },
  stop: { transitional: 'stopping', target: 'stopped', blockedWhen: ['stopped', 'pending', 'stopping', 'terminated'] },
  reboot: { transitional: 'rebooting', target: 'running', blockedWhen: ['stopped', 'pending', 'stopping', 'rebooting', 'terminated'] },
};

const activeTimers = new Map();

function mapEc2Instance(instance, region) {
  const tags = normalizeTags(instance.Tags);
  return {
    id: instance.InstanceId,
    name: tags.Name || instance.InstanceId,
    service: 'ec2',
    serviceName: 'EC2',
    type: instance.InstanceType || 'unknown',
    region,
    status: instance.State?.Name || 'unknown',
    launchTime: instance.LaunchTime ? new Date(instance.LaunchTime).toISOString() : null,
    tags,
    actions: ['start', 'stop', 'reboot'],
    metadata: {
      availabilityZone: instance.Placement?.AvailabilityZone || null,
      privateIp: instance.PrivateIpAddress || null,
      publicIp: instance.PublicIpAddress || null,
      vpcId: instance.VpcId || null,
      platform: instance.PlatformDetails || instance.Platform || 'Linux/UNIX',
      architecture: instance.Architecture || null,
    },
  };
}

async function listRegionInstances(region) {
  const client = new EC2Client({ region });
  const items = [];
  let nextToken;

  do {
    const resp = await client.send(
      new DescribeInstancesCommand({ NextToken: nextToken })
    );
    for (const reservation of resp.Reservations || []) {
      for (const instance of reservation.Instances || []) {
        if (instance.State?.Name !== 'terminated') {
          items.push(mapEc2Instance(instance, region));
        }
      }
    }
    nextToken = resp.NextToken;
  } while (nextToken);

  return items;
}

function pollLiveEc2State({ client, resourceId, region, initialState, targetStatus, action, sseEmitter }) {
  let attempts = 0;
  let lastState = initialState;
  const maxAttempts = action === 'reboot' ? 4 : 30;

  const timer = setInterval(async () => {
    attempts += 1;
    try {
      const resp = await client.send(
        new DescribeInstancesCommand({ InstanceIds: [resourceId] })
      );
      const instance = resp.Reservations?.[0]?.Instances?.[0];
      if (!instance) {
        clearInterval(timer);
        return;
      }

      const mapped = mapEc2Instance(instance, region);
      if (mapped.status !== lastState || (action === 'reboot' && attempts >= 2)) {
        const previousStatus = lastState;
        lastState = mapped.status;
        sseEmitter?.emit('resource:updated', {
          service: 'ec2',
          resourceId,
          region,
          action,
          previousStatus,
          status: mapped.status,
          resource: mapped,
        });
      }

      if (mapped.status === targetStatus || attempts >= maxAttempts) {
        clearInterval(timer);
      }
    } catch {
      if (attempts >= maxAttempts) {
        clearInterval(timer);
      }
    }
  }, 3000);

  timer.unref?.();
}

export default {
  id: 'ec2',
  name: 'EC2 Instances',
  category: 'Compute',
  global: false,
  supportedActions: ['start', 'stop', 'reboot'],

  async listResources({ regions = [], demoMode = true, mockStore }) {
    if (demoMode) {
      return mockStore.getServiceResources('ec2', regions);
    }

    const scanRegions = regions.length > 0 ? regions : ['us-east-1'];
    const settled = await Promise.allSettled(scanRegions.map((r) => listRegionInstances(r)));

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
      throw new Error(`EC2 discovery failed across regions (${errors.join('; ')})`);
    }
    return resources;
  },

  async performAction({
    resourceId,
    action,
    region,
    demoMode = true,
    mockStore,
    sseEmitter,
    transitionDelayMs = 2200,
  }) {
    const transition = ACTION_TRANSITIONS[action];
    if (!transition) {
      const err = new Error(`Invalid EC2 action "${action}". Allowed: start, stop, reboot.`);
      err.statusCode = 400;
      throw err;
    }

    if (demoMode) {
      const existing = mockStore.findResource('ec2', resourceId);
      if (!existing) {
        const err = new Error(`EC2 instance ${resourceId} not found.`);
        err.statusCode = 404;
        throw err;
      }

      if (transition.blockedWhen.includes(existing.status)) {
        const err = new Error(
          `Cannot ${action} instance ${resourceId} while state is "${existing.status}".`
        );
        err.statusCode = 409;
        throw err;
      }

      const previousStatus = existing.status;
      const updated = defaultProductClassifier.classifyResource(
        enrichResourceWithCost(
          mockStore.updateResourceStatus('ec2', resourceId, transition.transitional)
        )
      );

      sseEmitter?.emit('resource:updated', {
        service: 'ec2',
        resourceId,
        region: updated.region,
        action,
        previousStatus,
        status: transition.transitional,
        resource: updated,
      });

      const prevTimer = activeTimers.get(resourceId);
      if (prevTimer) clearTimeout(prevTimer);

      const timer = setTimeout(() => {
        activeTimers.delete(resourceId);
        const rawFinal = mockStore.updateResourceStatus('ec2', resourceId, transition.target);
        const finalResource = rawFinal
          ? defaultProductClassifier.classifyResource(enrichResourceWithCost(rawFinal))
          : null;
        if (finalResource) {
          sseEmitter?.emit('resource:updated', {
            service: 'ec2',
            resourceId,
            region: finalResource.region,
            action,
            previousStatus: transition.transitional,
            status: transition.target,
            resource: finalResource,
          });
        }
      }, transitionDelayMs);

      timer.unref?.();
      activeTimers.set(resourceId, timer);
      return updated;
    }

    if (!region) {
      const err = new Error('Region is required for live EC2 actions.');
      err.statusCode = 400;
      throw err;
    }

    const client = new EC2Client({ region });
    if (action === 'start') {
      await client.send(new StartInstancesCommand({ InstanceIds: [resourceId] }));
    } else if (action === 'stop') {
      await client.send(new StopInstancesCommand({ InstanceIds: [resourceId] }));
    } else if (action === 'reboot') {
      await client.send(new RebootInstancesCommand({ InstanceIds: [resourceId] }));
    }

    const transitionalSnapshot = {
      id: resourceId,
      service: 'ec2',
      serviceName: 'EC2',
      region,
      status: transition.transitional,
    };

    sseEmitter?.emit('resource:updated', {
      service: 'ec2',
      resourceId,
      region,
      action,
      previousStatus: null,
      status: transition.transitional,
      resource: transitionalSnapshot,
    });

    pollLiveEc2State({
      client,
      resourceId,
      region,
      initialState: transition.transitional,
      targetStatus: transition.target,
      action,
      sseEmitter,
    });

    return transitionalSnapshot;
  },
};
