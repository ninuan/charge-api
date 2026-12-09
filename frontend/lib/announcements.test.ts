import { afterEach, expect, it, vi } from "vitest"
import {
  announcementRequest,
  clearPrefetchedAnnouncementSummary,
  consumePrefetchedAnnouncementSummary,
  prefetchAnnouncementSummary,
} from "./announcements"
afterEach(() => {
  clearPrefetchedAnnouncementSummary()
  vi.unstubAllGlobals()
})
it.each(["POST", "PATCH", "DELETE"])(
  "%s announcement mutations declare JSON",
  async (method) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    await announcementRequest("/api/admin/announcements", {
      method,
      body: '{"version":1}',
      headers: { "X-Test": "preserved" },
    })
    const headers = new Headers(fetchMock.mock.calls[0][1].headers)
    expect(headers.get("Content-Type")).toBe("application/json")
    expect(headers.get("X-Test")).toBe("preserved")
  }
)

it("clears rejected prefetches and supports explicit cross-account invalidation", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "login required" }), { status: 401 })
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          item: null,
          unreadCount: 0,
          serverNow: "2026-12-09T00:00:00Z",
          nextBoundary: null,
        }),
        { status: 200 }
      )
    )
  vi.stubGlobal("fetch", fetchMock)

  prefetchAnnouncementSummary()
  // Allow the 401 rejection handler to evict the cached promise.
  await vi.waitFor(() =>
    expect(consumePrefetchedAnnouncementSummary()).toBeNull()
  )

  prefetchAnnouncementSummary()
  clearPrefetchedAnnouncementSummary()
  expect(consumePrefetchedAnnouncementSummary()).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
