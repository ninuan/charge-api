"use client"

import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import { notify } from "@/lib/feedback"

import { Button } from "@/components/ui/button"
import type { AdminHealth } from "@/lib/types"

const LazyAdminHealthDialog = dynamic(
  () => import("./admin-health-dialog").then((m) => m.AdminHealthDialog),
  { ssr: false }
)

const serviceKeys = ["charge", "database", "yyb"] as const

function healthSummary(health: AdminHealth | null) {
  if (!health) {
    return {
      label: "检查中",
      dotClassName: "bg-muted-foreground/40 motion-safe:animate-pulse",
    }
  }

  const states = serviceKeys.map((key) => health[key].state)
  const healthyCount = states.filter((state) => state === "healthy").length

  if (states.includes("unavailable")) {
    return {
      label: `${healthyCount}/3 正常`,
      dotClassName: "bg-destructive motion-safe:animate-pulse",
    }
  }
  if (states.includes("degraded")) {
    return {
      label: `${healthyCount}/3 正常`,
      dotClassName: "bg-warning motion-safe:animate-pulse",
    }
  }
  return {
    label: "全部正常",
    dotClassName: "bg-success",
  }
}

export function AdminHealthStatus({
  health,
  onRecheck,
}: {
  health: AdminHealth | null
  onRecheck?: () => Promise<void>
}) {
  const summary = healthSummary(health)
  const previousHealthy = useRef<boolean | null>(null)
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [checking, setChecking] = useState(false)
  const [recovered, setRecovered] = useState(false)

  useEffect(() => {
    const allHealthy =
      Boolean(health) &&
      serviceKeys.every((key) => health?.[key].state === "healthy")
    if (allHealthy && previousHealthy.current === false) {
      setRecovered(true)
      const timer = window.setTimeout(() => setRecovered(false), 700)
      previousHealthy.current = true
      return () => window.clearTimeout(timer)
    }
    previousHealthy.current = allHealthy
  }, [health])

  async function recheck() {
    setChecking(true)
    try {
      await onRecheck?.()
      notify.success("服务状态已更新", { id: "admin-health-check" })
    } catch (reason) {
      notify.error(reason, {
        title: "检查服务状态失败",
        id: "admin-health-check",
        action: { label: "重试", onClick: () => void recheck() },
      })
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-start px-2 text-muted-foreground hover:text-foreground"
        aria-label={`服务健康：${summary.label}，查看详情`}
        aria-expanded={open}
        onClick={() => {
          setMounted(true)
          setOpen(true)
        }}
      >
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${summary.dotClassName}`}
        />
        <span aria-live="polite">
          服务<span className="hidden md:inline">健康：</span>
          <span className="md:hidden"> </span>
          {summary.label}
        </span>
      </Button>
      {mounted && (
        <LazyAdminHealthDialog
          open={open}
          onOpenChange={setOpen}
          health={health}
          recovered={recovered}
          checking={checking}
          onRecheck={() => void recheck()}
        />
      )}
    </>
  )
}
