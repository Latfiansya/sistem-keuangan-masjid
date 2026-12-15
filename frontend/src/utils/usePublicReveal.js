import { useEffect } from 'react'

const REVEAL_FAILSAFE_MS = 1200

// Mengungkap elemen [data-reveal] sekali saat memasuki viewport khusus halaman publik.
// Default SSR/tanpa JS tetap opacity: 1 agar tidak pernah terjebak tak terlihat.
export function usePublicReveal(containerRef, { enabled = false, key = '' } = {}) {
  useEffect(() => {
    const container = containerRef?.current
    if (!enabled || !container || typeof window === 'undefined') return undefined

    const prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
    if (prefersReduced || typeof IntersectionObserver !== 'function') {
      for (const node of container.querySelectorAll('[data-reveal]')) {
        delete node.dataset.revealState
      }
      return undefined
    }

    const pending = new Set()
    const state = {
      failsafeElapsed: false,
      rafId: null,
      disposed: false,
    }

    const reveal = (node) => {
      if (!node?.dataset) return
      node.dataset.revealState = 'visible'
      pending.delete(node)
      observer.unobserve(node)
    }

    const getViewportHeight = () => window.innerHeight || document.documentElement.clientHeight || 0

    const isNearViewport = (node, viewportHeight) => {
      const rect = node.getBoundingClientRect()
      return rect.top <= viewportHeight + 140
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (state.disposed) return
        const height = getViewportHeight()
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= height + 140) {
            reveal(entry.target)
          }
        }
      },
      { threshold: 0, rootMargin: '120px 0px 120px 0px' }
    )

    const registerNode = (node) => {
      if (!node || !node.dataset || node.dataset.revealState === 'visible' || pending.has(node)) return
      const height = getViewportHeight()
      if (state.failsafeElapsed || isNearViewport(node, height)) {
        node.dataset.revealState = 'visible'
        return
      }
      node.dataset.revealState = 'pending'
      pending.add(node)
      observer.observe(node)
    }

    const scanContainer = () => {
      if (state.disposed) return
      for (const node of container.querySelectorAll('[data-reveal]')) {
        registerNode(node)
      }
    }

    const checkVisible = () => {
      if (state.disposed || !pending.size) return
      const height = getViewportHeight()
      const atBottom = window.scrollY + height >= document.documentElement.scrollHeight - 4
      for (const node of [...pending]) {
        if (!node.isConnected) {
          pending.delete(node)
          observer.unobserve(node)
          continue
        }
        if (state.failsafeElapsed || atBottom || isNearViewport(node, height)) {
          reveal(node)
        }
      }
    }

    const scheduleCheck = () => {
      if (state.disposed || state.rafId !== null) return
      state.rafId = window.requestAnimationFrame(() => {
        state.rafId = null
        checkVisible()
      })
    }

    scanContainer()

    const mutationObserver = typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
        scanContainer()
        scheduleCheck()
      })
      : null
    mutationObserver?.observe(container, { childList: true, subtree: true })

    const resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
        scheduleCheck()
      })
      : null
    resizeObserver?.observe(document.documentElement)

    window.addEventListener('scroll', scheduleCheck, { passive: true })
    window.addEventListener('scrollend', scheduleCheck, { passive: true })
    window.addEventListener('resize', scheduleCheck, { passive: true })
    window.addEventListener('orientationchange', scheduleCheck, { passive: true })

    const failsafeTimer = window.setTimeout(() => {
      if (state.disposed) return
      state.failsafeElapsed = true
      for (const node of [...pending]) {
        reveal(node)
      }
      for (const node of container.querySelectorAll('[data-reveal][data-reveal-state="pending"]')) {
        reveal(node)
      }
    }, REVEAL_FAILSAFE_MS)

    return () => {
      state.disposed = true
      window.clearTimeout(failsafeTimer)
      if (state.rafId !== null) window.cancelAnimationFrame(state.rafId)
      observer.disconnect()
      mutationObserver?.disconnect()
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', scheduleCheck)
      window.removeEventListener('scrollend', scheduleCheck)
      window.removeEventListener('resize', scheduleCheck)
      window.removeEventListener('orientationchange', scheduleCheck)
      for (const node of pending) delete node.dataset.revealState
      pending.clear()
    }
  }, [containerRef, enabled, key])
}
