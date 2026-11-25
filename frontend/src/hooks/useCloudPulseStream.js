import { useEffect, useState } from 'react';
import { subscribeToEvents } from '../api/client.js';

/**
 * Subscribes to the backend Server-Sent Events (SSE) stream and tracks
 * live connection state + elapsed seconds since the last real-time sync.
 */
export function useCloudPulseStream({
  onConnected,
  onResourceUpdated,
  onInventorySynced,
  onModeChanged,
} = {}) {
  const [sseStatus, setSseStatus] = useState('connecting');
  const [lastEventAt, setLastEventAt] = useState(null);
  const [secondsAgo, setSecondsAgo] = useState(0);

  useEffect(() => {
    const touch = (ts) => {
      setLastEventAt(ts || new Date().toISOString());
      setSecondsAgo(0);
    };

    const unsubscribe = subscribeToEvents({
      onOpen: () => setSseStatus('connected'),
      onError: () => setSseStatus('reconnecting'),
      onConnected: (payload) => {
        setSseStatus('connected');
        touch(payload?.timestamp);
        onConnected?.(payload);
      },
      onResourceUpdated: (payload) => {
        touch(payload?.timestamp);
        onResourceUpdated?.(payload);
      },
      onInventorySynced: (payload) => {
        touch(payload?.syncedAt || payload?.timestamp);
        onInventorySynced?.(payload);
      },
      onModeChanged: (payload) => {
        touch(payload?.timestamp);
        onModeChanged?.(payload);
      },
      onHeartbeat: (payload) => {
        setSseStatus('connected');
        touch(payload?.timestamp);
      },
    });

    return unsubscribe;
  }, [onConnected, onResourceUpdated, onInventorySynced, onModeChanged]);

  useEffect(() => {
    if (!lastEventAt) return;
    const timer = setInterval(() => {
      const diff = Math.max(0, Math.floor((Date.now() - new Date(lastEventAt).getTime()) / 1000));
      setSecondsAgo(diff);
    }, 1000);
    return () => clearInterval(timer);
  }, [lastEventAt]);

  return { sseStatus, lastEventAt, secondsAgo };
}
