import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

// Mengelola posisi fixed, auto-flip, portal target (<dialog> atau document.body), serta keamanan scroll/Escape.
export function useFloatingPopover({
  open,
  onClose,
  estimatedHeight = 280,
  minWidth = 0,
  matchTriggerWidth = true,
} = {}) {
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const [style, setStyle] = useState(null)
  const [portalTarget, setPortalTarget] = useState(null)

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const viewportHeight = window.innerHeight
    const viewportWidth = window.innerWidth

    if (rect.bottom < 0 || rect.top > viewportHeight || rect.right < 0 || rect.left > viewportWidth) {
      onClose?.()
      return
    }

    const parentDialog = triggerRef.current.closest('dialog')
    if (parentDialog) {
      const dialogRect = parentDialog.getBoundingClientRect()
      if (rect.bottom < dialogRect.top || rect.top > dialogRect.bottom) {
        onClose?.()
        return
      }
    }

    const gap = 6
    const measuredHeight = popoverRef.current?.offsetHeight || estimatedHeight
    const measuredWidth = popoverRef.current?.offsetWidth || 0
    const width = matchTriggerWidth
      ? Math.max(rect.width, minWidth)
      : Math.max(minWidth, measuredWidth, rect.width)
    const clampedWidth = Math.min(width, viewportWidth - 24)

    const spaceBelow = viewportHeight - rect.bottom - gap - 12
    const spaceAbove = rect.top - gap - 12
    const placeAbove = spaceBelow < Math.min(measuredHeight, estimatedHeight) && spaceAbove > spaceBelow

    const top = placeAbove
      ? Math.max(12, rect.top - gap - Math.min(measuredHeight, spaceAbove))
      : Math.min(viewportHeight - 12 - Math.min(measuredHeight, 220), rect.bottom + gap)

    const maxLeft = Math.max(12, viewportWidth - clampedWidth - 12)
    const left = Math.min(Math.max(12, rect.left), maxLeft)

    setStyle({
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      ...(matchTriggerWidth ? { width: `${Math.round(clampedWidth)}px` } : { minWidth: `${Math.round(clampedWidth)}px` }),
    })
  }, [estimatedHeight, matchTriggerWidth, minWidth, onClose])

  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined') {
      setStyle(null)
      return
    }
    setPortalTarget(triggerRef.current?.closest('dialog') || document.body)
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined

    function handlePointerDown(event) {
      if (triggerRef.current?.contains(event.target) || popoverRef.current?.contains(event.target)) {
        return
      }
      onClose?.()
    }

    function handleKeyDown(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose?.()
      triggerRef.current?.focus({ preventScroll: true })
    }

    function handleScroll(event) {
      if (popoverRef.current?.contains(event.target)) return
      updatePosition()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', updatePosition)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [open, onClose, updatePosition])

  return { triggerRef, popoverRef, style, portalTarget, updatePosition }
}
