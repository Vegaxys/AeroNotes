import { useEffect, useState } from 'react'

/**
 * The current time, refreshed every `intervalMs`. Reminder lists and counts
 * depend on the clock (a reminder becomes late on its own): without this they
 * would only update on the next note change.
 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
