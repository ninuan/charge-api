import { requestJSON } from "@/lib/http"
import type { AnnouncementSummary } from "@/lib/api/generated"

export type {
  Announcement,
  AnnouncementPage,
  AnnouncementSummary,
} from "@/lib/api/generated"
export const announcementRequest = <T>(
  path: string,
  init: Parameters<typeof requestJSON>[1] = {}
) => {
  const headers = new Headers(init.headers)
  if (init.body != null) headers.set("Content-Type", "application/json")
  return requestJSON<T>(
    path,
    { ...init, headers },
    "公告暂时无法加载，请重试。"
  )
}

let prefetchedSummary: {
  promise: Promise<AnnouncementSummary>
  createdAt: number
} | null = null

export function prefetchAnnouncementSummary() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return
  if (prefetchedSummary && Date.now() - prefetchedSummary.createdAt < 10_000) {
    return
  }
  const promise = announcementRequest<AnnouncementSummary>(
    "/api/announcements/summary",
    { suppressSessionExpired: true }
  )
  prefetchedSummary = { promise, createdAt: Date.now() }
  // Prevent unhandled rejection and never cache failed (e.g. 401) prefetches.
  void promise.catch(() => {
    if (prefetchedSummary?.promise === promise) {
      prefetchedSummary = null
    }
  })
}

export function clearPrefetchedAnnouncementSummary() {
  prefetchedSummary = null
}

export function consumePrefetchedAnnouncementSummary(): Promise<AnnouncementSummary> | null {
  if (!prefetchedSummary) return null
  const entry = prefetchedSummary
  prefetchedSummary = null
  if (Date.now() - entry.createdAt > 10_000) return null
  return entry.promise
}

export const announcementDate = (value: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value))
