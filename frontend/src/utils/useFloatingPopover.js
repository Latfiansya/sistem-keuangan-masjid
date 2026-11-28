import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

function hasFixedContainingBlock(element) {
  if (!element || typeof window === 'undefined') return false
  const computed = window.getComputedStyle(element)
  return (
    computed.transform !== 'none' ||
    computed.perspective !== 'none' ||
    computed.filter !== 'none' ||
    computed.backdropFilter !== 'none' ||
    computed.contain === 'paint' ||
    computed.contain === 'layout' ||
    computed.contain === 'strict' ||
    computed.contain === 'content'
  )
}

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
  const [positionStyle, setPositionStyle] = useState(null)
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
    let originX = 0
    let originY = 0
    let minViewportX = 12
    let maxViewportX = viewportWidth - 12

    if (parentDialog) {
      const dialogRect = parentDialog.getBoundingClientRect()
      if (rect.bottom < dialogRect.top || rect.top > dialogRect.bottom) {
        onClose?.()
        return
      }
      if (hasFixedContainingBlock(parentDialog)) {
        originX = dialogRect.left + parentDialog.clientLeft
        originY = dialogRect.top + parentDialog.clientTop
        minViewportX = Math.max(12, dialogRect.left + 8)
        maxViewportX = Math.min(viewportWidth - 12, dialogRect.right - 8)
      }
    }

    const gap = 6
    const measuredHeight = popoverRef.current?.offsetHeight || estimatedHeight
    const measuredWidth = popoverRef.current?.offsetWidth || 0
    const availableWidth = Math.max(160, maxViewportX - minViewportX)

    const rawWidth = matchTriggerWidth
      ? Math.max(rect.width, minWidth)
      : (measuredWidth > 0 ? measuredWidth : minWidth || 274)
    const clampedWidth = Math.min(rawWidth, availableWidth)

    const spaceBelow = viewportHeight - rect.bottom - gap - 12
    const spaceAbove = rect.top - gap - 12
    const effectiveHeight = Math.min(measuredHeight, Math.max(estimatedHeight, measuredHeight))
    const placeAbove = spaceBelow < effectiveHeight && spaceAbove > spaceBelow

    const viewportTop = placeAbove
      ? Math.max(12, rect.top - gap - Math.min(effectiveHeight, spaceAbove))
      : Math.min(viewportHeight - 12 - Math.min(effectiveHeight, 220), rect.bottom + gap)

    const maxLeft = Math.max(minViewportX, maxViewportX - clampedWidth)
    const viewportLeft = Math.min(Math.max(minViewportX, rect.left), maxLeft)

    setPositionStyle({
      top: `${Math.round(viewportTop - originY)}px`,
      left: `${Math.round(viewportLeft - originX)}px`,
      ...(matchTriggerWidth ? { width: `${Math.round(clampedWidth)}px` } : {}),
    })
  }, [estimatedHeight, matchTriggerWidth, minWidth, onClose])

  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    setPortalTarget(triggerRef.current?.closest('dialog') || document.body)
    updatePosition()
    const rafId = window.requestAnimationFrame(() => updatePosition())
    return () => window.cancelAnimationFrame(rafId)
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

  const style = open ? positionStyle : null
  return { triggerRef, popoverRef, style, portalTarget, updatePosition }
}
