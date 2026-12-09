"use client"

import {
  CircleCheckIcon,
  CircleXIcon,
  DatabaseIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  ServerIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { AdminHealth, HealthState } from "@/lib/types"

const services = [
  { key: "charge", label: "充电服务", icon: ServerIcon },
  { key: "database", label: "数据库", icon: DatabaseIcon },
  { key: "yyb", label: "公共 Cookie 池", icon: KeyRoundIcon },
] as const

const statePresentation: Record<
  HealthState,
  {
    label: string
    iconClassName: string
    badgeClassName: string
    icon: typeof CircleCheckIcon
  }
> = {
  healthy: {
    label: "正常",
    iconClassName: "bg-success/15 text-success-foreground",
    badgeClassName: "bg-success/15 text-success-foreground",
    icon: CircleCheckIcon,
  },
  degraded: {
    label: "异常",
    iconClassName: "bg-warning/15 text-warning-foreground",
    badgeClassName: "bg-warning/15 text-warning-foreground",
    icon: TriangleAlertIcon,
  },
  unavailable: {
    label: "不可用",
    iconClassName: "bg-destructive/10 text-destructive",
    badgeClassName: "bg-destructive/10 text-destructive",
    icon: CircleXIcon,
  },
}

export function AdminHealthDialog({
  open,
  onOpenChange,
  health,
  recovered,
  checking,
  onRecheck,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  health: AdminHealth | null
  recovered: boolean
  checking: boolean
  onRecheck: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          recovered
            ? "motion-safe:animate-[health-recovered_700ms_ease-out]"
            : undefined
        }
      >
        <DialogHeader>
          <DialogTitle>服务健康</DialogTitle>
          <DialogDescription>
            {health?.checkedAt
              ? `最近检查于 ${new Date(health.checkedAt).toLocaleString("zh-CN")}。`
              : "正在获取最新服务状态。"}
            状态详情不会暴露上游连接地址或凭据。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2" aria-label="服务健康详情">
          {services.map(({ key, label, icon: ServiceIcon }) => {
            const service = health?.[key]
            const presentation = service
              ? statePresentation[service.state]
              : null
            const StateIcon = presentation?.icon ?? LoaderCircleIcon

            return (
              <div
                key={key}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg border p-3"
              >
                <span
                  className={`grid size-9 place-items-center rounded-lg ${
                    presentation?.iconClassName ??
                    "bg-muted text-muted-foreground"
                  }`}
                >
                  <ServiceIcon className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {service?.message ?? "正在检查服务状态"}
                  </p>
                  {service && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      24 小时可用率{" "}
                      <span className="tabular-nums">
                        {(service.availability24Hours ?? 0).toFixed(1)}%
                      </span>
                      {" · "}
                      连续失败 {service.consecutiveFailures ?? 0} 次
                    </p>
                  )}
                  {service?.lastRecoveredAt && (
                    <p className="mt-1 text-xs text-success-foreground">
                      最近恢复于{" "}
                      {new Date(service.lastRecoveredAt).toLocaleString(
                        "zh-CN"
                      )}
                    </p>
                  )}
                  {service?.recoveryAdvice && (
                    <p className="mt-1 rounded-md bg-warning/10 p-2 text-xs leading-5 text-warning-foreground">
                      {service.recoveryAdvice}
                    </p>
                  )}
                </div>
                <Badge
                  variant="secondary"
                  className={presentation?.badgeClassName}
                >
                  <StateIcon
                    className={
                      presentation ? undefined : "motion-safe:animate-spin"
                    }
                  />
                  {presentation?.label ?? "检查中"}
                </Badge>
              </div>
            )
          })}
        </div>
        <Button variant="outline" disabled={checking} onClick={onRecheck}>
          <LoaderCircleIcon
            className={checking ? "motion-safe:animate-spin" : undefined}
          />
          {checking ? "正在重新检查…" : "重新检查"}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
