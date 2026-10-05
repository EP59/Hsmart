import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { RuntimeConfig, Snapshot } from '@hsmart/contracts';
import { api } from './api';

export function useHospital(runtime: RuntimeConfig) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [refreshing, setRefreshing] = useState(false);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    setRefreshing(true);
    try {
      const next = await api<Snapshot>('/snapshot');
      if (request === sequence.current) {
        setData(next);
        setError('');
      }
    } catch (e) {
      if (request === sequence.current) setError((e as Error).message);
    } finally {
      if (request === sequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    const socket =
      runtime.realtime === 'websocket'
        ? io({ withCredentials: true, transports: ['websocket', 'polling'] })
        : null;
    socket?.on('connect', () => {
      setConnected(true);
      void refresh();
    });
    socket?.on('disconnect', () => setConnected(false));
    socket?.on('connect_error', () => setConnected(false));
    socket?.on('hospital.changed', () => void refresh());
    const poll = setInterval(() => {
      if (navigator.onLine) void refresh();
    }, runtime.pollIntervalMs);
    const reconnect = () => {
      setOnline(true);
      void refresh();
      socket?.connect();
    };
    const offline = () => {
      setOnline(false);
      setConnected(false);
    };
    const focus = () => {
      if (navigator.onLine) void refresh();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', offline);
    window.addEventListener('focus', focus);
    return () => {
      sequence.current++;
      socket?.disconnect();
      clearInterval(poll);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', offline);
      window.removeEventListener('focus', focus);
    };
  }, [refresh, runtime.realtime, runtime.pollIntervalMs]);
  return { data, error, loading, refreshing, refresh, online, connected };
}
