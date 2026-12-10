import type { AlarmSound } from '@shared/types'

/** Order of the choices in the settings. */
export const ALARM_SOUNDS: AlarmSound[] = ['chime', 'beeps', 'soft']

interface Tone {
  /** Start, in seconds from the start of the cycle. */
  at: number
  freq: number
  /** Time to fade out, in seconds. */
  duration: number
  type: OscillatorType
  gain: number
  /** Adds the octave above, quieter: a bell rather than a pure beep. */
  bell?: boolean
}

/**
 * The sounds, synthesized with Web Audio rather than shipped as files: no
 * audio asset to license or bundle, and they loop seamlessly. Each one is a
 * cycle of tones repeated every `period` seconds.
 */
const PATTERNS: Record<AlarmSound, { period: number; tones: Tone[] }> = {
  chime: {
    period: 2.4,
    tones: [
      { at: 0, freq: 1318.5, duration: 1.2, type: 'sine', gain: 0.5, bell: true },
      { at: 0.35, freq: 1046.5, duration: 1.2, type: 'sine', gain: 0.5, bell: true },
      { at: 0.7, freq: 784, duration: 1.6, type: 'sine', gain: 0.55, bell: true }
    ]
  },
  beeps: {
    period: 1.2,
    tones: [0, 0.15, 0.3, 0.45].map((at) => ({ at, freq: 880, duration: 0.09, type: 'square' as const, gain: 0.16 }))
  },
  soft: {
    period: 3,
    tones: [
      { at: 0, freq: 523.3, duration: 1.4, type: 'triangle', gain: 0.45 },
      { at: 0.6, freq: 659.3, duration: 1.8, type: 'triangle', gain: 0.4 }
    ]
  }
}

function playTone(context: AudioContext, output: AudioNode, tone: Tone, start: number): void {
  const partials = tone.bell ? [{ ratio: 1, gain: tone.gain }, { ratio: 2, gain: tone.gain * 0.3 }] : [{ ratio: 1, gain: tone.gain }]
  for (const partial of partials) {
    const oscillator = context.createOscillator()
    const envelope = context.createGain()
    oscillator.type = tone.type
    oscillator.frequency.value = tone.freq * partial.ratio
    // Quick attack then an exponential fade: no click at either end.
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(partial.gain, start + 0.01)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration)
    oscillator.connect(envelope).connect(output)
    oscillator.start(start)
    oscillator.stop(start + tone.duration + 0.05)
  }
}

/**
 * Plays `sound` once, or over and over with `loop` until the returned
 * function is called (the alarm window calls it when answered; closing the
 * window stops it too).
 */
export function playAlarmSound(sound: AlarmSound, { loop }: { loop: boolean }): () => void {
  const context = new AudioContext()
  const output = context.createGain()
  output.gain.value = 0.7
  output.connect(context.destination)
  const { period, tones } = PATTERNS[sound] ?? PATTERNS.chime

  let next = context.currentTime + 0.05
  const scheduleCycle = (): void => {
    tones.forEach((tone) => playTone(context, output, tone, next + tone.at))
    next += period
  }
  scheduleCycle()
  const stop = (): void => {
    clearInterval(timer)
    clearTimeout(oneShot)
    if (context.state !== 'closed') void context.close()
  }
  // Schedule each cycle a little ahead of time: timers in a background window
  // are throttled, the audio clock is not.
  const timer = loop
    ? setInterval(() => {
        while (next < context.currentTime + period) scheduleCycle()
      }, 250)
    : undefined
  // A single play (the settings' preview) releases its audio device once heard.
  const oneShot = loop ? undefined : setTimeout(stop, (period + 1) * 1000)

  return stop
}
