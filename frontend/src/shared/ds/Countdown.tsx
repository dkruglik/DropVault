import { VisuallyHidden } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';

export interface CountdownProps {
  /** ISO instant to count down to. */
  target: string;
  /** Server time (ISO) when the target was issued; the device clock skew is derived from it. */
  serverNow: string;
  label: string;
  /** Device time (ms) when `serverNow` was read; set it when the value may have been cached for a while. */
  receivedAt?: number;
  onExpire?: () => void;
}

const pad = (n: number): string => String(n).padStart(2, '0');

function format(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const mm = `${pad(m)}:${pad(totalSeconds % 60)}`;
  return h > 0 ? `${h}:${mm}` : mm;
}

function secondsLeft(target: string, serverTime: number): number {
  return Math.max(0, Math.ceil((Date.parse(target) - serverTime) / 1000));
}

export function Countdown({ target, serverNow, label, receivedAt, onExpire }: CountdownProps) {
  const [seconds, setSeconds] = useState(() =>
    secondsLeft(target, Date.parse(serverNow) + (receivedAt === undefined ? 0 : Date.now() - receivedAt)),
  );
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    // Server time minus device time at the moment the server value was read (now, unless told otherwise).
    const offset = Date.parse(serverNow) - (receivedAt ?? Date.now());
    const left = (): number => secondsLeft(target, Date.now() + offset);
    let expired = false;
    const tick = (): void => {
      const value = left();
      setSeconds(value);
      if (value === 0 && !expired) {
        expired = true;
        onExpireRef.current?.();
        clearInterval(id);
      }
    };
    const id = setInterval(tick, 1000);
    setSeconds(left());
    return () => clearInterval(id);
  }, [target, serverNow, receivedAt]);

  const minutes = Math.ceil(seconds / 60);
  return (
    <span>
      <span aria-hidden="true" data-testid="countdown-time">
        {format(seconds)}
      </span>
      <VisuallyHidden role="status" aria-live="polite">
        {`${label} ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
      </VisuallyHidden>
    </span>
  );
}
