"use client"

import { useState, type FormEvent } from "react"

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

export function PileModalDialog({
  modal,
  pileName,
  name,
  address,
  formError,
  saving,
  online,
  onClose,
  onNameChange,
  onAddressChange,
  onSave,
  onRemove,
}: {
  modal: "edit" | "remove" | null
  pileName: string
  name: string
  address: string
  formError: string
  saving: boolean
  online: boolean
  onClose: () => void
  onNameChange: (value: string) => void
  onAddressChange: (value: string) => void
  onSave: (event: FormEvent) => void
  onRemove: () => void
}) {
  const [lastModal, setLastModal] = useState<"edit" | "remove">("edit")
  if (modal !== null && modal !== lastModal) {
    setLastModal(modal)
  }
  const displayModal = modal ?? lastModal
  return (
    <Dialog
      open={modal !== null}
      onOpenChange={(open) => !open && !saving && onClose()}
    >
      <DialogContent className="workbench-dialog">
        <DialogHeader>
          <DialogTitle>
            {displayModal === "edit" ? "编辑充电桩" : `移除 ${pileName}？`}
          </DialogTitle>
          <DialogDescription>
            {displayModal === "edit"
              ? "名称与位置备注只影响你的常用列表。"
              : "移除后关联提醒会结束，不会操作现场设备。"}
          </DialogDescription>
        </DialogHeader>
        {displayModal === "edit" ? (
          <form onSubmit={onSave}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="wb-pile-name">名称</FieldLabel>
                <Input
                  id="wb-pile-name"
                  value={name}
                  onChange={(event) => onNameChange(event.target.value)}
                  maxLength={40}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="wb-pile-address">位置备注</FieldLabel>
                <Input
                  id="wb-pile-address"
                  value={address}
                  onChange={(event) => onAddressChange(event.target.value)}
                  maxLength={80}
                />
              </Field>
              {formError && (
                <p role="alert" className="wb-form-error">
                  {formError}
                </p>
              )}
              <DialogFooter>
                <WorkbenchButton
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={onClose}
                >
                  取消
                </WorkbenchButton>
                <WorkbenchButton
                  type="submit"
                  busy={saving}
                  disabled={!online}
                >
                  保存更改
                </WorkbenchButton>
              </DialogFooter>
            </FieldGroup>
          </form>
        ) : (
          <>
            {formError && (
              <p role="alert" className="wb-form-error">
                {formError}
              </p>
            )}
            <DialogFooter>
              <WorkbenchButton
                variant="outline"
                disabled={saving}
                onClick={onClose}
              >
                取消
              </WorkbenchButton>
              <WorkbenchButton
                variant="destructive"
                busy={saving}
                disabled={!online}
                onClick={onRemove}
              >
                确认移除
              </WorkbenchButton>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
