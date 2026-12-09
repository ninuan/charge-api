"use client"

import { PlusIcon, RefreshCwIcon } from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { AppShell, type WorkbenchSection } from "@/components/app-shell"
import { AdminHealthStatus } from "@/components/admin-health-status"
import { useAuth } from "@/lib/auth-context"
import { useOnline } from "@/lib/browser-state"
import { adminApi } from "@/lib/admin-api"
import { notify } from "@/lib/feedback"
import { updatePageQuery } from "@/lib/workbench"
import type { AdminHealth, AdminStats, UserRole } from "@/lib/types"
import type { AdminTrendRange, AdminTrendsResponse } from "@/lib/api/generated"
import {
  WorkbenchButton,
  WorkbenchError,
  WorkbenchLoading,
} from "@/components/workbench/surfaces"

const Announcements = dynamic(
  () =>
    import("@/components/admin-announcements").then(
      (m) => m.AdminAnnouncements
    ),
  { ssr: false }
)
const CreateUserDialog = dynamic(
  () =>
    import("@/components/workbench/admin-create-user-dialog").then(
      (m) => m.AdminCreateUserDialog
    ),
  { ssr: false }
)
const loading = () => <WorkbenchLoading />
const AdminOverview = dynamic(
  () =>
    import("@/components/admin-overview").then(
      (module) => module.AdminOverview
    ),
  { ssr: false, loading }
)
const AdminIncidents = dynamic(
  () =>
    import("@/components/admin-incident-panel").then(
      (module) => module.AdminIncidentPanel
    ),
  { ssr: false, loading }
)
const AdminUsers = dynamic(
  () =>
    import("@/components/workbench/admin-users-page").then(
      (module) => module.WorkbenchAdminUsers
    ),
  { ssr: false, loading }
)
const Operations = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchOperations
    ),
  { ssr: false, loading }
)
const Policies = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchPolicies
    ),
  { ssr: false, loading }
)
const PublicPool = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchPublicPool
    ),
  { ssr: false, loading }
)
const SharedPiles = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchSharedPiles
    ),
  { ssr: false, loading }
)
const Invites = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchInvites
    ),
  { ssr: false, loading }
)
const Audit = dynamic(
  () =>
    import("@/components/workbench/admin-system-pages").then(
      (module) => module.WorkbenchAudit
    ),
  { ssr: false, loading }
)
const pages = {
  overview: ["运行概览", "先处理需要关注的事，再了解系统运行情况。"],
  incidents: ["异常处理", "定位影响、记录处理过程，再关闭问题。"],
  pool: ["公共 Cookie 池", "管理公共查询凭据，轮询供给免费用户刷新与新桩校验。"],
  piles: ["公共桩库", "查看并维护全站众包收录的充电桩名称、位置与缓存状态。"],
  users: ["用户", "管理账户权限、个人 Cookie 状态与免费奖励刷新次数。"],
  operations: ["系统运行", "主服务、提醒调度、消息投递与数据保存情况。"],
  settings: ["系统策略", "控制注册范围、公共池免费额度、众包奖励与数据保留。"],
  invites: ["邀请注册", "创建并分享有效邀请码，管理可注册的范围。"],
  announcements: ["公告管理", "发布消息，安排有效时间并管理提醒。"],
  audit: ["操作记录", "管理操作留下记录，重要变化有据可查。"],
} as const
type Tab = keyof typeof pages

type AdminDomain = {
  id: "duty" | "people" | "system"
  label: string
  defaultTab: Tab
  tabs: readonly { id: Tab; label: string; href: string }[]
}

const ADMIN_DOMAINS: readonly AdminDomain[] = [
  {
    id: "duty",
    label: "值守中心",
    defaultTab: "overview",
    tabs: [
      { id: "overview", label: "运行概览", href: "/admin" },
      { id: "incidents", label: "异常处理", href: "/admin?tab=incidents" },
    ],
  },
  {
    id: "people",
    label: "资源与用户",
    defaultTab: "pool",
    tabs: [
      { id: "pool", label: "公共 Cookie 池", href: "/admin?tab=pool" },
      { id: "piles", label: "公共桩库", href: "/admin?tab=piles" },
      { id: "users", label: "用户", href: "/admin?tab=users" },
      { id: "announcements", label: "公告管理", href: "/admin?tab=announcements" },
    ],
  },
  {
    id: "system",
    label: "系统与合规",
    defaultTab: "operations",
    tabs: [
      { id: "operations", label: "系统运行", href: "/admin?tab=operations" },
      { id: "settings", label: "系统策略", href: "/admin?tab=settings" },
      { id: "invites", label: "邀请注册", href: "/admin?tab=invites" },
      { id: "audit", label: "操作记录", href: "/admin?tab=audit" },
    ],
  },
] as const
export default function AdminPage() {
  return (
    <Suspense fallback={<WorkbenchLoading />}>
      <AdminContent />
    </Suspense>
  )
}
function AdminContent() {
  const router = useRouter(),
    params = useSearchParams(),
    online = useOnline()
  const { currentUser, fetchMe } = useAuth()
  const rawTab = params.get("tab"),
    tab: Tab =
      rawTab && Object.hasOwn(pages, rawTab) ? (rawTab as Tab) : "overview"
  const range: AdminTrendRange =
    params.get("range") === "7d"
      ? "7d"
      : params.get("range") === "30d"
        ? "30d"
        : "24h"
  const [authError, setAuthError] = useState("")
  const [health, setHealth] = useState<AdminHealth | null>(null)
  const [healthError, setHealthError] = useState("")
  const [revision, setRevision] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [createMounted, setCreateMounted] = useState(false)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState("")
  const [form, setForm] = useState({
    username: "",
    password: "",
    role: "user" as UserRole,
  })
  const prefetchedHealthRef = useRef<Promise<AdminHealth> | null>(null)
  const prefetchedOverviewRef = useRef<{
    range: AdminTrendRange
    stats: Promise<AdminStats>
    trends: Promise<AdminTrendsResponse>
  } | null>(null)

  const authorize = useCallback(async () => {
    try {
      // Cold load to /admin/: start health & default overview data + chunk
      // preload in parallel with /api/auth/me to eliminate 2-3 RTT waterfalls.
      if (!currentUser && !prefetchedHealthRef.current) {
        const preAuth = { suppressSessionExpired: true }
        const healthPromise = adminApi.health(preAuth)
        void healthPromise.catch(() => undefined)
        prefetchedHealthRef.current = healthPromise
        if (tab === "overview") {
          void import("@/components/admin-overview")
          const statsPromise = adminApi.stats(preAuth)
          const trendsPromise = adminApi.trends(range, undefined, preAuth)
          void statsPromise.catch(() => undefined)
          void trendsPromise.catch(() => undefined)
          prefetchedOverviewRef.current = {
            range,
            stats: statsPromise,
            trends: trendsPromise,
          }
        }
      }
      const user = currentUser ?? (await fetchMe())
      if (!user) {
        prefetchedHealthRef.current = null
        prefetchedOverviewRef.current = null
        router.replace("/login")
      } else if (user.role !== "admin") {
        prefetchedHealthRef.current = null
        prefetchedOverviewRef.current = null
        router.replace("/dashboard")
      }
    } catch (reason) {
      prefetchedHealthRef.current = null
      prefetchedOverviewRef.current = null
      setAuthError(
        reason instanceof Error ? reason.message : "暂时无法验证登录状态。"
      )
    }
  }, [currentUser, fetchMe, range, router, tab])
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void authorize()
    })
    return () => {
      active = false
    }
  }, [authorize])
  const consumePrefetchedOverview = useCallback(
    (requestedRange: AdminTrendRange) => {
      const entry = prefetchedOverviewRef.current
      if (!entry || entry.range !== requestedRange) return null
      prefetchedOverviewRef.current = null
      return entry
    },
    []
  )
  useEffect(() => {
    if (currentUser?.role !== "admin") return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      const healthPromise =
        revision === 0 && prefetchedHealthRef.current
          ? prefetchedHealthRef.current
          : adminApi.health()
      prefetchedHealthRef.current = null
      healthPromise
        .then((value) => {
          if (active) {
            setHealth(value)
            setHealthError("")
          }
        })
        .catch((reason) => {
          if (active)
            setHealthError(
              reason instanceof Error ? reason.message : "健康检查暂时不可用。"
            )
        })
    })
    return () => {
      active = false
    }
  }, [currentUser?.role, revision])
  async function create(event: React.FormEvent) {
    event.preventDefault()
    if (form.username.trim().length < 3 || form.password.length < 8) {
      setFormError("用户名至少 3 位，初始密码至少 8 位。")
      return
    }
    setPending(true)
    setFormError("")
    try {
      const user = await adminApi.createUser({
        ...form,
        username: form.username.trim(),
      })
      setCreateOpen(false)
      setForm({ username: "", password: "", role: "user" })
      notify.success("用户已创建")
      router.push(`/admin?tab=users&user=${encodeURIComponent(user.id)}`)
    } catch (reason) {
      setFormError(
        reason instanceof Error ? reason.message : "创建用户失败，请重试。"
      )
    } finally {
      setPending(false)
    }
  }
  if (currentUser?.role !== "admin")
    return (
      <AppShell title="管理工作区" description="正在确认访问权限。">
        {authError ? (
          <WorkbenchError message={authError} retry={() => void authorize()} />
        ) : (
          <WorkbenchLoading label="正在验证账户" />
        )}
      </AppShell>
    )
  const openUser = (id: string) =>
    router.push(
      `/admin?tab=users&user=${encodeURIComponent(id)}&section=diagnostics`
    )
  const activeDomain =
    ADMIN_DOMAINS.find((domain) =>
      domain.tabs.some((item) => item.id === tab)
    ) ?? ADMIN_DOMAINS[0]

  return (
    <AppShell
      title={pages[tab][0]}
      description={pages[tab][1]}
      activeSection={tab as WorkbenchSection}
      actions={
        <>
          {tab === "users" && (
            <WorkbenchButton
              disabled={!online}
              onClick={() => {
                setFormError("")
                setCreateMounted(true)
                setCreateOpen(true)
              }}
            >
              <PlusIcon size={15} />
              创建用户
            </WorkbenchButton>
          )}
          <WorkbenchButton
            variant="outline"
            disabled={!online}
            onClick={() => setRevision((value) => value + 1)}
          >
            <RefreshCwIcon size={15} />
            更新状态
          </WorkbenchButton>
        </>
      }
    >
      <div className="wb-standard-page wb-admin-page">
        <nav className="wb-admin-studio-bar" aria-label="管理工作区分区">
          <div
            className="wb-seg-rail"
            role="group"
            aria-label={`${activeDomain.label}视图`}
          >
            {activeDomain.tabs.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={`wb-seg-btn ${tab === item.id ? "wb-seg-active" : ""}`}
                aria-current={tab === item.id ? "page" : undefined}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>

        {(tab === "overview" || tab === "operations") && (
          <div className="wb-admin-healthline">
            <AdminHealthStatus
              health={health}
              onRecheck={async () => setHealth(await adminApi.health())}
            />
            <span>
              {healthError || "主服务、数据库与公共 Cookie 池的最近检查结果"}
            </span>
          </div>
        )}
        <div key={`${tab}-${revision}`}>
          {tab === "overview" ? (
            <OverviewData
              range={range}
              onUser={openUser}
              consumePrefetched={
                revision === 0 ? consumePrefetchedOverview : undefined
              }
            />
          ) : tab === "incidents" ? (
            <div className="wb-continuous">
              <AdminIncidents onUser={openUser} />
            </div>
          ) : tab === "pool" ? (
            <PublicPool />
          ) : tab === "piles" ? (
            <SharedPiles />
          ) : tab === "users" ? (
            <AdminUsers currentUserId={currentUser.id} />
          ) : tab === "operations" ? (
            <Operations />
          ) : tab === "settings" ? (
            <Policies />
          ) : tab === "announcements" ? (
            <Announcements />
          ) : tab === "invites" ? (
            <Invites />
          ) : (
            <Audit />
          )}
        </div>
        {createMounted && (
          <CreateUserDialog
            open={createOpen}
            pending={pending}
            online={online}
            form={form}
            formError={formError}
            onOpenChange={setCreateOpen}
            onFormChange={setForm}
            onSubmit={create}
          />
        )}
      </div>
    </AppShell>
  )
}

function OverviewData({
  range,
  onUser,
  consumePrefetched,
}: {
  range: AdminTrendRange
  onUser: (id: string) => void
  consumePrefetched?: (
    range: AdminTrendRange
  ) => {
    stats: Promise<AdminStats>
    trends: Promise<AdminTrendsResponse>
  } | null
}) {
  const [stats, setStats] = useState<AdminStats | null>(null),
    [trends, setTrends] = useState<AdminTrendsResponse | null>(null)
  const [error, setError] = useState<string | null>(null),
    [pending, setPending] = useState(true),
    [revision, setRevision] = useState(0)
  const initialPrefetchRef = useRef<{
    range: AdminTrendRange
    stats: Promise<AdminStats> | null
    trends: Promise<AdminTrendsResponse> | null
  } | null>(null)
  const initialRangeRef = useRef(range)
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (!active) return
      if (revision === 0 && !initialPrefetchRef.current && consumePrefetched) {
        const prefetched = consumePrefetched(initialRangeRef.current)
        if (prefetched) {
          initialPrefetchRef.current = {
            range: initialRangeRef.current,
            stats: prefetched.stats,
            trends: prefetched.trends,
          }
        }
      }
      const statsPromise =
        revision === 0 && initialPrefetchRef.current?.stats
          ? initialPrefetchRef.current.stats
          : adminApi.stats()
      if (initialPrefetchRef.current) {
        initialPrefetchRef.current.stats = null
      }
      statsPromise
        .then((value) => {
          if (active) setStats(value)
        })
        .catch((reason) => {
          if (active) notify.error(reason, { title: "运行概览暂时无法读取" })
        })
    })
    return () => {
      active = false
    }
  }, [consumePrefetched, revision])
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (!active) return
      if (revision === 0 && !initialPrefetchRef.current && consumePrefetched) {
        const prefetched = consumePrefetched(range)
        if (prefetched) {
          initialPrefetchRef.current = {
            range,
            stats: prefetched.stats,
            trends: prefetched.trends,
          }
        }
      }
      const trendsPromise =
        revision === 0 &&
        initialPrefetchRef.current?.range === range &&
        initialPrefetchRef.current.trends
          ? initialPrefetchRef.current.trends
          : adminApi.trends(range)
      if (initialPrefetchRef.current?.range === range) {
        initialPrefetchRef.current.trends = null
      }
      trendsPromise
        .then((value) => {
          if (!active) return
          setTrends(value)
          setError(null)
        })
        .catch((reason) => {
          if (!active) return
          setError(
            reason instanceof Error ? reason.message : "趋势暂时无法读取。"
          )
        })
        .finally(() => {
          if (active) setPending(false)
        })
    })
    return () => {
      active = false
    }
  }, [consumePrefetched, range, revision])
  return (
    <AdminOverview
      stats={stats}
      trends={trends}
      trendRange={range}
      trendLoading={pending}
      trendError={error}
      onTrendRangeChange={(value) => {
        setPending(true)
        updatePageQuery({ range: value === "24h" ? null : value })
      }}
      onTrendReload={() => {
        setPending(true)
        setRevision((value) => value + 1)
      }}
      onUser={onUser}
    />
  )
}
