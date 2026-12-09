"use client"

import { ArrowRightIcon, ChevronRightIcon, SearchIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode, RefObject } from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import type { WorkbenchSearchItem } from "@/components/app-shell"

export function AppShellMobileDrawer({
  open,
  onOpenChange,
  isAdmin,
  ready,
  username,
  primaryLinks,
  secondaryLinks,
  onCloseMenu,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isAdmin: boolean
  ready: boolean
  username?: string
  primaryLinks: ReactNode
  secondaryLinks: ReactNode
  onCloseMenu: () => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="wb-theme workbench-drawer overflow-y-auto"
      >
        <div className="wb-drawer-header">
          <SheetTitle>账户与操作</SheetTitle>
        </div>
        <nav aria-label="移动导航" className="wb-drawer-nav">
          {primaryLinks}
          <div className="wb-nav-group-label wb-nav-second">
            {isAdmin ? "系统管理" : "偏好与连接"}
          </div>
          {secondaryLinks}
        </nav>
        <div className="wb-menu-account">
          {ready && (
            <p>
              {username} · {isAdmin ? "管理员" : "普通用户"}
            </p>
          )}
          <Link href="/account?tab=security" onClick={onCloseMenu}>
            账户安全
            <ChevronRightIcon size={14} />
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  )
}

export function AppShellCommandDialog({
  open,
  onOpenChange,
  isAdmin,
  query,
  onQueryChange,
  searchIndex,
  onSearchIndexChange,
  results,
  searchRef,
  onChoose,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isAdmin: boolean
  query: string
  onQueryChange: (value: string) => void
  searchIndex: number
  onSearchIndexChange: (index: number) => void
  results: WorkbenchSearchItem[]
  searchRef: RefObject<HTMLInputElement | null>
  onChoose: (item: WorkbenchSearchItem) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="wb-theme wb-dialog wb-dialog-wide wb-search-dialog"
        initialFocus={searchRef}
      >
        <DialogHeader className="wb-dialog-header">
          <DialogTitle className="wb-dialog-title">快速定位</DialogTitle>
          <DialogDescription className="wb-dialog-description">
            {isAdmin ? "搜索用户或页面。" : "搜索充电桩名称、桩号或页面。"}
          </DialogDescription>
        </DialogHeader>
        <div className="wb-command">
          <div className="wb-command-input">
            <SearchIcon size={16} />
            <Input
              ref={searchRef}
              className="wb-input"
              aria-label="快速搜索"
              placeholder={
                isAdmin ? "输入用户名或页面…" : "输入名称、桩号或页面…"
              }
              value={query}
              onChange={(event) => {
                onQueryChange(event.target.value)
                onSearchIndexChange(0)
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault()
                  const next = Math.max(
                    0,
                    Math.min(searchIndex + 1, results.length - 1)
                  )
                  onSearchIndexChange(next)
                  event.currentTarget
                    .closest(".wb-command")
                    ?.querySelectorAll(".wb-command-results > button")
                    [next]?.scrollIntoView({ block: "nearest" })
                } else if (event.key === "ArrowUp") {
                  event.preventDefault()
                  const next = Math.max(0, searchIndex - 1)
                  onSearchIndexChange(next)
                  event.currentTarget
                    .closest(".wb-command")
                    ?.querySelectorAll(".wb-command-results > button")
                    [next]?.scrollIntoView({ block: "nearest" })
                } else if (event.key === "Enter" && results[searchIndex]) {
                  if (event.nativeEvent.isComposing) return
                  event.preventDefault()
                  onChoose(results[searchIndex])
                }
              }}
            />
          </div>
          <div className="wb-command-results">
            {results.length ? (
              results.map((item, index) => (
                <button
                  key={item.href}
                  className={index === searchIndex ? "wb-command-active" : ""}
                  onClick={() => onChoose(item)}
                  onFocus={() => onSearchIndexChange(index)}
                >
                  <span>
                    {item.title}
                    <small>{item.description}</small>
                  </span>
                  <ArrowRightIcon size={14} />
                </button>
              ))
            ) : (
              <p className="wb-search-empty">没有找到结果，换个关键词试试。</p>
            )}
          </div>
          <div className="wb-command-footer">
            <span>↑ ↓ 选择</span>
            <span>Enter 打开</span>
            <span>Esc 关闭</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
