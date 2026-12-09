import type {
  AdminHealth,
  AdminStats,
  AdminUserDetail,
  AdminUserListQuery,
  AdminUserPage,
  AuditPage,
  CurrentUser,
  InviteCode,
  InviteCodePage,
  OperationsStatus,
  SystemException,
  TemporaryPasswordResponse,
  UserRole,
} from "@/lib/types"
import type {
  AdminTrendRange,
  AdminTrendsResponse,
  PublicPoolCookie,
  PublicPoolCookieCreateRequest,
  PublicPoolCookieUpdateRequest,
  RegistrationSettings,
  SharedPile,
  SharedPileUpdateRequest,
  UserRefreshQuota,
} from "@/lib/api/generated"
import {
  request,
  RequestError,
  responseErrorMessage,
  sessionExpiredEvent,
} from "@/lib/http"

export type DownloadedTrendCSV = {
  blob: Blob
  filename: string
}

function downloadFilename(disposition: string | null, range: AdminTrendRange) {
  const candidate = disposition?.match(/filename="?([^";]+)"?/i)?.[1]
  return candidate && /^[A-Za-z0-9._-]+$/.test(candidate)
    ? candidate
    : `charge-trends-${range}.csv`
}

export const adminApi = {
  stats: (options?: { suppressSessionExpired?: boolean }) =>
    request<AdminStats>("/api/admin/stats", options ?? {}, "加载运营统计失败"),
  trends: (
    range: AdminTrendRange = "24h",
    timezone = "Asia/Shanghai",
    options?: { suppressSessionExpired?: boolean }
  ) =>
    request<AdminTrendsResponse>(
      `/api/admin/trends?${new URLSearchParams({ range, timezone })}`,
      options ?? {},
      "加载运营趋势失败"
    ),
  trendsCSV: async (
    range: AdminTrendRange = "24h",
    timezone = "Asia/Shanghai"
  ): Promise<DownloadedTrendCSV> => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 30_000)
    try {
      const response = await fetch(
        `/api/admin/trends.csv?${new URLSearchParams({ range, timezone })}`,
        { credentials: "include", signal: controller.signal }
      )
      if (!response.ok) {
        if (response.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(sessionExpiredEvent))
        }
        throw new RequestError(
          await responseErrorMessage(response, "导出运营趋势失败"),
          response.status
        )
      }
      return {
        blob: await response.blob(),
        filename: downloadFilename(
          response.headers.get("Content-Disposition"),
          range
        ),
      }
    } catch (error) {
      if (controller.signal.aborted)
        throw new RequestError("导出超时，请检查网络后重试", 0)
      throw error
    } finally {
      window.clearTimeout(timer)
    }
  },
  health: (options?: { suppressSessionExpired?: boolean }) =>
    request<AdminHealth>("/api/admin/health", options ?? {}, "加载系统状态失败"),
  settings: () =>
    request<RegistrationSettings>(
      "/api/admin/settings",
      {},
      "加载系统策略失败"
    ),
  invites: ({ page, pageSize }: { page: number; pageSize: number }) =>
    request<InviteCodePage>(
      `/api/admin/invites?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) })}`,
      {},
      "加载邀请码失败"
    ),
  users: (query: AdminUserListQuery) =>
    request<AdminUserPage>(
      `/api/admin/users?${new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize), search: query.search, account: query.account, credential: query.credential, health: query.health })}`,
      {},
      "加载用户列表失败"
    ),
  userDetail: (id: string) =>
    request<AdminUserDetail>(
      `/api/admin/users/${encodeURIComponent(id)}/detail`,
      {},
      "加载用户详情失败"
    ),
  refreshUser: (id: string) =>
    request<void>(
      `/api/admin/users/${encodeURIComponent(id)}/refresh`,
      { method: "POST" },
      "刷新用户设备失败"
    ),
  resetUserPassword: (id: string) =>
    request<TemporaryPasswordResponse>(
      `/api/admin/users/${encodeURIComponent(id)}/reset-password`,
      { method: "POST" },
      "重置用户密码失败"
    ),
  incidents: (filters?: { status?: string; type?: string; level?: string }) =>
    request<SystemException[]>(
      `/api/admin/incidents?${new URLSearchParams({
        status: filters?.status ?? "",
        type: filters?.type ?? "",
        level: filters?.level ?? "",
      })}`,
      {},
      "加载异常列表失败"
    ),
  updateIncident: (
    id: string,
    payload: { status: SystemException["status"]; note: string }
  ) =>
    request<SystemException>(
      `/api/admin/incidents/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "更新异常状态失败"
    ),
  audit: (page = 1, pageSize = 20) =>
    request<AuditPage>(
      `/api/admin/audit?${new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      })}`,
      {},
      "加载管理日志失败"
    ),
  operations: () =>
    request<OperationsStatus>("/api/admin/operations", {}, "加载运维信息失败"),
  createUser: (payload: {
    username: string
    password: string
    role: UserRole
  }) =>
    request<CurrentUser>(
      "/api/admin/users",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "创建用户失败"
    ),
  updateUser: (
    id: string,
    payload: {
      enabled?: boolean
      deviceLimit?: number
      refreshEnabled?: boolean
      role?: UserRole
    }
  ) =>
    request<CurrentUser>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "更新用户失败"
    ),
  removeUser: (id: string) =>
    request<void>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      "删除用户失败"
    ),
  saveSettings: (payload: RegistrationSettings) =>
    request<RegistrationSettings>(
      "/api/admin/settings",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "保存设置失败"
    ),
  createInvite: (payload: { code?: string; expiresAt?: string } = {}) =>
    request<InviteCode>(
      "/api/admin/invites",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "创建邀请码失败"
    ),
  removeInvite: (id: string) =>
    request<void>(
      `/api/admin/invites/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      "删除邀请码失败"
    ),
  publicPool: () =>
    request<PublicPoolCookie[]>(
      "/api/admin/public-pool",
      {},
      "加载公共 Cookie 池失败"
    ),
  createPublicPoolCookie: (payload: PublicPoolCookieCreateRequest) =>
    request<PublicPoolCookie>(
      "/api/admin/public-pool",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "新增公共 Cookie 失败"
    ),
  updatePublicPoolCookie: (
    id: string,
    payload: PublicPoolCookieUpdateRequest
  ) =>
    request<PublicPoolCookie>(
      `/api/admin/public-pool/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "更新公共 Cookie 失败"
    ),
  deletePublicPoolCookie: (id: string) =>
    request<void>(
      `/api/admin/public-pool/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      "删除公共 Cookie 失败"
    ),
  testPublicPoolCookie: (id: string) =>
    request<PublicPoolCookie>(
      `/api/admin/public-pool/${encodeURIComponent(id)}/test`,
      { method: "POST" },
      "测试公共 Cookie 失败"
    ),
  sharedPiles: (q = "") => {
    const params = new URLSearchParams()
    if (q.trim()) params.set("q", q.trim())
    const suffix = params.toString() ? `?${params.toString()}` : ""
    return request<SharedPile[]>(
      `/api/admin/shared-piles${suffix}`,
      {},
      "加载公共桩库失败"
    )
  },
  updateSharedPile: (deviceId: string, payload: SharedPileUpdateRequest) =>
    request<SharedPile>(
      `/api/admin/shared-piles/${encodeURIComponent(deviceId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      "更新公共桩信息失败"
    ),
  refreshSharedPile: (deviceId: string) =>
    request<SharedPile>(
      `/api/admin/shared-piles/${encodeURIComponent(deviceId)}/refresh`,
      { method: "POST" },
      "刷新公共桩状态失败"
    ),
  deleteSharedPile: (deviceId: string) =>
    request<void>(
      `/api/admin/shared-piles/${encodeURIComponent(deviceId)}`,
      { method: "DELETE" },
      "删除公共桩失败"
    ),
  updateUserQuota: (userId: string, bonusRemaining: number) =>
    request<UserRefreshQuota>(
      `/api/admin/users/${encodeURIComponent(userId)}/quota`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bonusRemaining }),
      },
      "更新用户奖励次数失败"
    ),
}
