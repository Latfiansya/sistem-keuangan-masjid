import { useEffect } from 'react'

// Mengungkap elemen [data-reveal] sekali saat memasuki viewport khusus halaman publik.
// Default SSR/tanpa JS tetap opacity: 1 agar tidak pernah terjebak tak terlihat.
export function usePublicReveal(containerRef, { enabled = false, key = '' } = {}) {
  useEffect(() => {
    const container = containerRef?.current
    if (!enabled || !container || typeof window === 'undefined') return undefined

    const nodes = [...container.querySelectorAll('[data-reveal]')]
    if (!nodes.length) return undefined

    const prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
    if (prefersReduced || typeof IntersectionObserver !== 'function') {
      for (const node of nodes) delete node.dataset.revealState
      return undefined
    }

    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
    const pending = new Set()

    for (const node of nodes) {
      if (node.dataset.revealState === 'visible') continue
      const rect = node.getBoundingClientRect()
      if (rect.top <= viewportHeight * 0.96) {
        delete node.dataset.revealState
      } else {
        node.dataset.revealState = 'pending'
        pending.add(node)
      }
    }

    if (!pending.size) return undefined

    const reveal = (node, observer) => {
      if (!pending.has(node)) return
      node.dataset.revealState = 'visible'
      pending.delete(node)
      observer.unobserve(node)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const height = window.innerHeight || document.documentElement.clientHeight || 0
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= height) {
            reveal(entry.target, observer)
          }
        }
        if (!pending.size) observer.disconnect()
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' }
    )

    for (const node of pending) observer.observe(node)

    const handleScroll = () => {
      if (!pending.size) return
      const height = window.innerHeight || document.documentElement.clientHeight || 0
      const atBottom = window.scrollY + height >= document.documentElement.scrollHeight - 2
      for (const node of [...pending]) {
        if (atBottom || node.getBoundingClientRect().top <= height + 20) {
          reveal(node, observer)
        }
      }
      if (!pending.size) {
        observer.disconnect()
        window.removeEventListener('scroll', handleScroll)
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', handleScroll)
      for (const node of pending) delete node.dataset.revealState
    }
  }, [containerRef, enabled, key])
}
