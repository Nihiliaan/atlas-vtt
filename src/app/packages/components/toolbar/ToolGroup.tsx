import React, { useCallback, useRef } from "react"
import { ToolButton } from "../primitives/ToolButton"
import { DropdownMenu } from "../primitives/DropdownMenu"
import { useHudPlacement } from "../primitives/hudPlacement"
import type { Tool, ToolFace } from "./toolFaces"

/** What MainToolbar hands every tool group: the active tool and its options menu. */
export interface ToolGroupControls {
  activeTool: Tool
  /** Selects a tool and closes every toolbar menu. */
  selectTool: (tool: Tool) => void
  menuOpen: boolean
  toggleMenu: () => void
  closeMenu: () => void
}

interface ToolGroupProps {
  /** What the tool button shows; the click's tool is `onSelect`'s business. */
  face: Pick<ToolFace, "icon" | "label" | "isActive">
  shortcut: string
  menuLabel: string
  menuOpen: boolean
  onSelect: () => void
  onMenuToggle: () => void
  children: React.ReactNode
}

const LONG_PRESS_MS = 260
const DRAG_OUT_PX = 10

/**
 * The tool itself, and beside it a chevron opening the tool's options.
 * 支持类似 Photoshop 工具栏的长按（260ms）或按住向外侧划出手势直接展开子菜单，
 * 并根据父级停靠边缘自动调整菜单弹出方向。
 */
export function ToolGroup({ face, shortcut, menuLabel, menuOpen, onSelect, onMenuToggle, children }: ToolGroupProps): React.ReactElement {
  const { edge, orientation } = useHudPlacement()
  const timerRef = useRef<number | null>(null)
  const suppressClickRef = useRef(false)
  const startPointRef = useRef<{ x: number; y: number } | null>(null)

  const clearLongPress = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    startPointRef.current = null
  }, [])

  const openFromGesture = useCallback((): void => {
    clearLongPress()
    suppressClickRef.current = true
    if (!menuOpen) onMenuToggle()
  }, [clearLongPress, menuOpen, onMenuToggle])

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.ctrlKey || e.button !== 0) return
    suppressClickRef.current = false
    startPointRef.current = { x: e.clientX, y: e.clientY }
    clearLongPress()
    timerRef.current = window.setTimeout(openFromGesture, LONG_PRESS_MS)
  }, [clearLongPress, openFromGesture])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>): void => {
    const start = startPointRef.current
    if (!start) return
    const dx = Math.abs(e.clientX - start.x)
    const dy = Math.abs(e.clientY - start.y)
    if (orientation === "vertical" ? dx >= DRAG_OUT_PX : dy >= DRAG_OUT_PX) {
      openFromGesture()
    }
  }, [openFromGesture, orientation])

  const handleButtonClick = useCallback((): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    onSelect()
  }, [onSelect])

  const menuPosition: "top" | "bottom" = edge === "top" ? "bottom" : "top"
  const verticalMenuStyle: React.CSSProperties | undefined =
    orientation === "vertical"
      ? {
          top: 0,
          bottom: "auto",
          left: edge === "left" ? "calc(100% + 10px)" : "auto",
          right: edge === "left" ? "auto" : "calc(100% + 10px)",
          transform: "none",
          minWidth: "220px",
          width: "max-content",
        }
      : undefined

  return (
    <div className="atlas-tool-group">
      <div
        className="atlas-tool-group__primary"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        onPointerLeave={clearLongPress}
      >
        <ToolButton icon={face.icon} label={face.label} shortcut={shortcut} isActive={face.isActive} onClick={handleButtonClick} />
      </div>
      <DropdownMenu
        isOpen={menuOpen}
        onToggle={onMenuToggle}
        position={menuPosition}
        align="left"
        label={menuLabel}
        chevronClassName="atlas-tool-group__chevron"
        menuClassName="min-w-[220px] shadow-ob"
        {...(verticalMenuStyle !== undefined && { menuStyle: verticalMenuStyle })}
      >
        {children}
      </DropdownMenu>
    </div>
  )
}
