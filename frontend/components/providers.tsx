"use client"

import dynamic from "next/dynamic"
import { useEffect, useState, type ReactNode } from "react"

import { ThemeProvider } from "@/components/theme-provider"
import { AuthProvider } from "@/lib/auth-context"
import { subscribeToasterDemand } from "@/lib/feedback"
import { MotionPreference } from "@/lib/motion-preference"

const Toaster = dynamic(
  () => import("@/components/ui/sonner").then((module) => module.Toaster),
  { ssr: false }
)

function DeferredToaster() {
  const [needed, setNeeded] = useState(false)

  useEffect(() => subscribeToasterDemand(() => setNeeded(true)), [])

  return needed ? <Toaster /> : null
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <MotionPreference />
      <AuthProvider>{children}</AuthProvider>
      <DeferredToaster />
    </ThemeProvider>
  )
}
