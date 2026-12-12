import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'

/** Wheel travel (px) that turns one page: a mouse notch is ~100, a trackpad sends many small deltas. */
const WHEEL_STEP_PX = 40
/** A wheel gesture ends after this much quiet; until then it turns at most one page (trackpad inertia). */
const WHEEL_GESTURE_GAP_MS = 220
/** Horizontal finger travel (px) that counts as a swipe rather than a tap. */
const SWIPE_MIN_PX = 36
/** The click a swipe may still produce arrives within this delay of its pointerup. */
const SWIPE_CLICK_WINDOW_MS = 400

/**
 * How one stacked page renders. No key is needed to replay a slide: a page
 * never gets the same animation on two turns in a row, and a new animation
 * name restarts it.
 */
export interface ToolbarPageMotion {
  className: string
  style?: CSSProperties
}

interface ToolbarPages {
  page: number
  /** Turns to `page` with a slide toward it (page dots). */
  goTo: (page: number) => void
  /** Back to the first page at once, without a slide (a new selection). */
  reset: () => void
  /** Motion of each page stacked in one grid cell; see `.toolbar-page-in` in editor.css. */
  pageMotion: (index: number) => ToolbarPageMotion
  /** Attach to the element that receives the wheel and swipe gestures. */
  gestureRef: (element: HTMLElement | null) => void
}

interface PageState {
  page: number
  /** The page sliding out, until the next turn; null right after a reset. */
  previous: number | null
  /** 1: the new page comes from the right (next), -1: from the left. */
  direction: 1 | -1
}

/**
 * A swipe that ends on a button must not also press it. Caught on the document:
 * the page the swipe turns may already have replaced the element it started on.
 */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
  }
  document.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), SWIPE_CLICK_WINDOW_MS)
}

/**
 * Page state of a paginated formatting toolbar, turned by the mouse wheel
 * (either axis) or by a horizontal touch swipe. Pages wrap around, and the
 * slide always follows the gesture (Material's lateral pattern): wheel down or
 * a swipe to the left brings the next page in from the right, even when it
 * wraps to the first one. The listeners are native: React's wheel handler is
 * passive and could not keep the note from scrolling under it. The gesture
 * element needs `touch-action: pan-y`, or the browser takes a horizontal swipe
 * for a pan and cancels the pointer.
 */
export function useToolbarPages(pageCount: number): ToolbarPages {
  const [state, setState] = useState<PageState>({ page: 0, previous: null, direction: 1 })
  const [element, setElement] = useState<HTMLElement | null>(null)
  const pageCountRef = useRef(pageCount)
  pageCountRef.current = pageCount

  const show = useCallback((target: (current: number) => number, direction: (current: number, next: number) => 1 | -1): void => {
    setState((current) => {
      const page = target(current.page)
      if (page === current.page) return current
      return { page, previous: current.page, direction: direction(current.page, page) }
    })
  }, [])

  const turn = useCallback(
    (direction: 1 | -1): void => {
      const count = pageCountRef.current
      show((current) => (current + direction + count) % count, () => direction)
    },
    [show]
  )

  const goTo = useCallback(
    (page: number): void => show(() => page, (current, next) => (next > current ? 1 : -1)),
    [show]
  )

  const reset = useCallback((): void => {
    setState((current) => (current.page === 0 && current.previous === null ? current : { ...current, page: 0, previous: null }))
  }, [])

  useEffect(() => {
    if (!element) return

    let wheelTravel = 0
    let wheelTurned = false
    let wheelTimer: ReturnType<typeof setTimeout> | undefined
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      clearTimeout(wheelTimer)
      wheelTimer = setTimeout(() => {
        wheelTravel = 0
        wheelTurned = false
      }, WHEEL_GESTURE_GAP_MS)
      if (wheelTurned) return
      wheelTravel += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (Math.abs(wheelTravel) < WHEEL_STEP_PX) return
      wheelTurned = true
      turn(wheelTravel > 0 ? 1 : -1)
    }

    const onPointerDown = (down: PointerEvent): void => {
      if (down.pointerType === 'mouse') return
      const onPointerUp = (up: PointerEvent): void => {
        if (up.pointerId !== down.pointerId) return
        stop()
        const dx = up.clientX - down.clientX
        if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(up.clientY - down.clientY)) return
        swallowNextClick()
        turn(dx < 0 ? 1 : -1) // finger to the left brings the next page, as on a carousel
      }
      const stop = (): void => {
        document.removeEventListener('pointerup', onPointerUp)
        document.removeEventListener('pointercancel', stop)
      }
      document.addEventListener('pointerup', onPointerUp)
      document.addEventListener('pointercancel', stop)
    }

    element.addEventListener('wheel', onWheel, { passive: false })
    element.addEventListener('pointerdown', onPointerDown)
    return () => {
      clearTimeout(wheelTimer)
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('pointerdown', onPointerDown)
    }
  }, [element, turn])

  const page = Math.min(state.page, pageCount - 1)
  const pageMotion = (index: number): ToolbarPageMotion => {
    const shift = { '--page-shift': state.direction } as CSSProperties
    if (index === page) return state.previous === null ? { className: '' } : { className: 'toolbar-page-in', style: shift }
    if (index === state.previous) return { className: 'toolbar-page-out', style: shift }
    return { className: 'invisible' }
  }

  return { page, goTo, reset, pageMotion, gestureRef: setElement }
}
