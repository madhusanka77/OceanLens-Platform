import { useEffect, useState } from 'react'
import { Month, Payload, mergeMonths, monthsIn, rangeIssue } from './model'

type Job = {
  status: 'idle' | 'running' | 'complete' | 'stopped' | 'error'
  year?: number
  month?: number
  done: number
  total: number
  months: number[]
  completed: number[]
  skipped: number[]
  message: string
}
export async function request<T>(url: string, options?: RequestInit): Promise<T> {
  if (import.meta.env.MODE === 'demo') {
    const files: Record<string, string> = {
      '/api/dashboard?source=sample': '/demo/dashboard.json',
      '/api/region': '/demo/region.json',
      '/api/marine': '/demo/marine.json',
    }
    if (!Object.hasOwn(files, url) || (options?.method ?? 'GET') !== 'GET')
      throw Error('This feature requires the local OceanLens stack.')
    url = files[url]
  }
  const r = await fetch(url, { cache: 'no-store', ...options })
  const data = await r.json()
  if (!r.ok)
    throw Error(
      typeof data.detail === 'string' ? data.detail : 'Request failed. Check the local server.',
    )
  return data
}
const cache = new Map<number, Payload>()
export async function loadRange(from: string, to: string, saved: Month[], signal: AbortSignal) {
  const issue = rangeIssue(from, to, saved)
  if (issue) throw Error(issue)
  const queue = monthsIn(from, to)
  const pages: Payload[] = []
  // Bound concurrent requests and reuse only snapshots with the matching transaction stamp.
  async function worker() {
    while (queue.length) {
      signal.throwIfAborted()
      const month = queue.shift()!
      const meta = saved.find((x) => x.month === month)!
      let page = cache.get(month)
      if (
        !page ||
        page.synced_at !== meta.synced_at ||
        page.dataset !== meta.dataset ||
        page.events.length !== meta.stored
      ) {
        page = await request<Payload>('/api/dashboard?source=database&month=' + month, { signal })
        if (
          page.synced_at !== meta.synced_at ||
          page.events.length !== meta.stored ||
          page.dataset !== meta.dataset
        )
          throw Error('A snapshot changed during loading. Please retry.')
        cache.set(month, page)
      }
      pages[month - 1] = page
    }
  }
  await Promise.all([worker(), worker()])
  return mergeMonths(pages.filter(Boolean))
}
export function useSync(enabled: boolean, refresh: () => void) {
  const [job, setJob] = useState<Job>({
      status: 'idle',
      months: [],
      completed: [],
      skipped: [],
      done: 0,
      total: 0,
      message: '',
    }),
    [error, fail] = useState(''),
    [pending, busy] = useState(false)
  const [attempt, retry] = useState(0)
  const running = job?.status === 'running'
  useEffect(() => {
    if (!enabled || pending) return
    let disposed = false
    let timer = 0
    const poll = async () => {
      try {
        const next = await request<Job>('/api/sync')
        if (disposed) return
        setJob(next)
        fail('')
        if (next.status === 'running') timer = window.setTimeout(poll, 1400)
        else if (running) refresh()
      } catch {
        if (disposed) return
        fail('Could not read sync progress. Check the local server.')
        if (running) timer = window.setTimeout(poll, 4000)
      }
    }
    poll()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [enabled, running, pending, attempt])
  async function send(months?: number[], force = false, year = 2025) {
    busy(true)
    fail('')
    try {
      const next = await request<Job>(months ? '/api/sync' : '/api/sync/stop', {
        method: 'POST',
        headers: { 'X-OceanLens': 'sync', 'Content-Type': 'application/json' },
        body: months ? JSON.stringify({ months, refresh: force, year }) : undefined,
      })
      setJob(next)
      if (next.status !== 'running') refresh()
    } catch (e) {
      fail((e as Error).message)
      retry((n) => n + 1)
    } finally {
      busy(false)
    }
  }
  return { job, running, error, pending, send }
}
