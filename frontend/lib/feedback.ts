"use client"

import type { ReactNode } from "react"
import type { ExternalToast } from "sonner"

import {
  dismissFeedbackBanner,
  showFeedbackBanner,
  type FeedbackBannerSeverity,
} from "@/lib/feedback-banner"

type ToastMethod = "success" | "info" | "warning" | "error"
type SonnerToast = (typeof import("sonner"))["toast"]
type PendingToast = {
  method: ToastMethod
  title: string
  options: ExternalToast
}

let loadedToast: SonnerToast | null = null
let toastLoader: Promise<SonnerToast | null> | null = null
let toasterDemandListener: (() => void) | null = null
let toasterMounted = false
const pendingToasts: PendingToast[] = []

function loadSonnerToast(): Promise<SonnerToast | null> {
  if (loadedToast) return Promise.resolve(loadedToast)
  toastLoader ??= import("sonner")
    .then((mod) => {
      loadedToast = mod.toast
      return mod.toast
    })
    .catch(() => {
      toastLoader = null
      return null
    })
  return toastLoader
}

function flushPendingToasts() {
  if (!loadedToast || !pendingToasts.length) return
  const queue = pendingToasts.splice(0, pendingToasts.length)
  for (const item of queue) {
    loadedToast[item.method](item.title, item.options)
  }
}

export function subscribeToasterDemand(listener: () => void) {
  toasterDemandListener = listener
  if (pendingToasts.length > 0 || loadedToast || toastLoader) {
    listener()
  }
  return () => {
    if (toasterDemandListener === listener) {
      toasterDemandListener = null
    }
  }
}

export function markToasterMounted(sonnerToast?: SonnerToast) {
  toasterMounted = true
  if (sonnerToast) {
    loadedToast = sonnerToast
    flushPendingToasts()
  } else {
    void loadSonnerToast().then((toast) => {
      if (toasterMounted && toast) flushPendingToasts()
    })
  }
  return () => {
    toasterMounted = false
  }
}

function dispatchToast(
  method: ToastMethod,
  title: string,
  options: ExternalToast
) {
  if (toasterDemandListener && !toasterMounted) {
    pendingToasts.push({ method, title, options })
    toasterDemandListener()
    void loadSonnerToast()
    return undefined
  }
  if (loadedToast) {
    return loadedToast[method](title, options)
  }
  void loadSonnerToast().then((toast) => {
    toast?.[method](title, options)
  })
  return undefined
}

type FeedbackOptions = Omit<ExternalToast, "description"> & {
  description?: ReactNode
}

type ErrorFeedbackOptions = FeedbackOptions & {
  fallback?: string
  title?: string
  persistent?: boolean
  bannerId?: string
  details?: ReactNode
}

const fallbackErrorMessage = "操作没有完成，请稍后重试"

export function feedbackMessage(
  reason: unknown,
  fallback = fallbackErrorMessage
) {
  if (reason instanceof Error && reason.message.trim()) return reason.message
  if (typeof reason === "string" && reason.trim()) return reason
  return fallback
}

function withDuration(
  title: string,
  options: FeedbackOptions,
  duration: number
) {
  const hasAction = Boolean(options.action || options.cancel)
  return {
    duration: hasAction ? Math.max(duration, 10_000) : duration,
    ...options,
    description:
      typeof options.description === "string" &&
      options.description.trim() === title.trim()
        ? undefined
        : options.description,
  }
}

export const notify = {
  success(title: string, options: FeedbackOptions = {}) {
    return dispatchToast("success", title, withDuration(title, options, 3_500))
  },
  info(title: string, options: FeedbackOptions = {}) {
    return dispatchToast("info", title, withDuration(title, options, 4_500))
  },
  warning(title: string, options: FeedbackOptions = {}) {
    return dispatchToast("warning", title, withDuration(title, options, 5_500))
  },
  error(reason: unknown, options: ErrorFeedbackOptions = {}) {
    const {
      fallback,
      title,
      persistent,
      bannerId,
      details,
      ...toastOptions
    } = options
    const message = feedbackMessage(reason, fallback)
    if (persistent) {
      const bannerAction =
        toastOptions.action &&
        typeof toastOptions.action === "object" &&
        "label" in toastOptions.action &&
        "onClick" in toastOptions.action
          ? toastOptions.action
          : undefined
      return showFeedbackBanner({
        id: bannerId ?? `error:${title ?? message}`,
        title: title ?? "操作没有完成",
        description:
          toastOptions.description ??
          (title && title !== message ? message : "请稍后重试。"),
        severity: "critical",
        action: bannerAction
          ? {
              label: bannerAction.label,
              onClick: () => bannerAction.onClick(undefined as never),
            }
          : undefined,
        details,
      })
    }
    return dispatchToast("error", title ?? message, {
      ...withDuration(title ?? message, toastOptions, 6_500),
      description:
        toastOptions.description ??
        (title && title !== message ? message : undefined),
    })
  },
  dismiss(id?: string | number) {
    if (id !== undefined) {
      for (let i = pendingToasts.length - 1; i >= 0; i -= 1) {
        if (pendingToasts[i]?.options.id === id) {
          pendingToasts.splice(i, 1)
        }
      }
    } else {
      pendingToasts.length = 0
    }
    return loadedToast?.dismiss(id)
  },
  banner({
    id,
    title,
    description,
    severity = "info",
    action,
    details,
  }: {
    id: string
    title: string
    description: ReactNode
    severity?: FeedbackBannerSeverity
    action?: { label: ReactNode; onClick: () => void }
    details?: ReactNode
  }) {
    return showFeedbackBanner({
      id,
      title,
      description,
      severity,
      action,
      details,
    })
  },
  dismissBanner(id?: string) {
    dismissFeedbackBanner(id)
  },
}
