"use client"

import type { FormEvent } from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { WorkbenchButton } from "@/components/workbench/surfaces"
import type { UserRole } from "@/lib/types"

export function AdminCreateUserDialog({
  open,
  pending,
  online,
  form,
  formError,
  onOpenChange,
  onFormChange,
  onSubmit,
}: {
  open: boolean
  pending: boolean
  online: boolean
  form: { username: string; password: string; role: UserRole }
  formError: string
  onOpenChange: (open: boolean) => void
  onFormChange: (next: {
    username: string
    password: string
    role: UserRole
  }) => void
  onSubmit: (event: FormEvent) => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="workbench-dialog">
        <DialogHeader>
          <DialogTitle>创建用户</DialogTitle>
          <DialogDescription>
            每个账户独立保存设备和凭据。管理员可以维护其他账户与系统策略。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="new-username">用户名</FieldLabel>
              <Input
                id="new-username"
                required
                autoComplete="off"
                minLength={3}
                value={form.username}
                onChange={(event) =>
                  onFormChange({ ...form, username: event.target.value })
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">初始密码</FieldLabel>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={form.password}
                onChange={(event) =>
                  onFormChange({ ...form, password: event.target.value })
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-role">账户角色</FieldLabel>
              <select
                id="new-role"
                className="wb-input"
                value={form.role}
                onChange={(event) =>
                  onFormChange({
                    ...form,
                    role: event.target.value as UserRole,
                  })
                }
              >
                <option value="user">普通用户</option>
                <option value="admin">管理员</option>
              </select>
            </Field>
            {formError && (
              <p className="wb-form-error" role="alert">
                {formError}
              </p>
            )}
            <DialogFooter>
              <WorkbenchButton
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                取消
              </WorkbenchButton>
              <WorkbenchButton type="submit" busy={pending} disabled={!online}>
                确认创建
              </WorkbenchButton>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
