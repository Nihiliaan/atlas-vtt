import React from "react"
import { Brush, ChevronsDown, ChevronsUp, Eraser, Layers, Minus, Paintbrush, Plus, Spline } from "lucide-react"
import { useAtlasStore } from "../../../react/ViewStoreContext"
import { BUILT_IN_TERRAIN_TYPES } from "../../../terrain/terrainTypes"
import type { TerrainToolMode } from "../../../terrain/terrainToolChoices"
import { ToolButton } from "../primitives/ToolButton"
import { TooltipProvider } from "../primitives/tooltip"
import { ChoiceButtons, GroupBreak, ToolOptionsBars } from "./ToolOptionsBar"

const TERRAIN_MODES: ReadonlyArray<{ value: TerrainToolMode; icon: typeof Paintbrush; label: string }> = [
  { value: 'paint', icon: Paintbrush, label: 'Paint Terrain' },
  { value: 'erase', icon: Eraser, label: 'Erase Terrain' },
  { value: 'contour-brush', icon: Brush, label: 'Contour Brush' },
  { value: 'contour', icon: Layers, label: 'Contour Line' },
  { value: 'stairs', icon: Spline, label: 'Stairs / Slope' },
]

/**
 * Floating options bar above the main toolbar while Terrain or Lighting is active (GM only).
 * Stacked alongside LightingToolBar as a two-row Terrain + Lighting workspace.
 */
export function TerrainToolBar(): React.ReactElement {
  const shown = useAtlasStore((state) => (state.activeTool === 'wall' || state.activeTool === 'terrain')
    && !state.isPlayerView && !state.isToolbarEditing && !state.isMapLoading)
  return <ToolOptionsBars shown={shown} className="atlas-tool-bars--upper"><TerrainBars /></ToolOptionsBars>
}

function TerrainBars(): React.ReactElement {
  const active = useAtlasStore((state) => state.activeTool === 'terrain')
  const tool = useAtlasStore((state) => state.terrainTool)
  const setTerrainTool = useAtlasStore((state) => state.setTerrainTool)
  const setActiveTool = useAtlasStore((state) => state.setActiveTool)

  const stepHeight = (delta: number): void => {
    setActiveTool('terrain')
    setTerrainTool({ elevation: tool.elevation + delta, applyElevation: true })
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div role="toolbar" aria-label="Terrain modes" className="atlas-tool-bar atlas-tool-bar--modes">
        <ChoiceButtons
          kind="mode"
          locked={null}
          value={active ? tool.mode : ('' as TerrainToolMode)}
          choices={TERRAIN_MODES.map((m) => ({ value: m.value, icon: m.icon, label: m.label, tip: m.label }))}
          onChange={(mode) => {
            setActiveTool('terrain')
            setTerrainTool({ mode })
          }}
        />
      </div>

      {active && (
        <div role="toolbar" aria-label="Terrain options" className="atlas-tool-bar atlas-tool-bar--tools">
          {(tool.mode === 'paint' || tool.mode === 'contour' || tool.mode === 'contour-brush') && (
            <>
              <ToolButton
                icon={ChevronsDown}
                label="Decrease height (-5ft)"
                isActive={false}
                onClick={() => stepHeight(-5)}
              />
              <ToolButton
                icon={Minus}
                label="Decrease height (-1ft)"
                isActive={false}
                onClick={() => stepHeight(-1)}
              />
              <input
                type="number"
                aria-label="Terrain height (ft)"
                step={1}
                value={tool.elevation}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  if (!Number.isNaN(val)) {
                    setActiveTool('terrain')
                    setTerrainTool({ elevation: Math.round(val), applyElevation: true })
                  }
                }}
                style={{ width: 52, height: 24, fontSize: 12, textAlign: 'center', fontWeight: 600 }}
              />
              <span style={{ fontSize: 11, opacity: 0.75, marginRight: 2 }}>ft</span>
              <ToolButton
                icon={Plus}
                label="Increase height (+1ft)"
                isActive={false}
                onClick={() => stepHeight(1)}
              />
              <ToolButton
                icon={ChevronsUp}
                label="Increase height (+5ft)"
                isActive={false}
                onClick={() => stepHeight(5)}
              />
            </>
          )}

          {tool.mode === 'paint' && (
            <>
              <GroupBreak />
              <select
                aria-label="Terrain type"
                value={tool.applyType ? (tool.typeId ?? '') : ''}
                onChange={(e) => {
                  const val = e.target.value
                  setTerrainTool(val ? { typeId: val, applyType: true } : { applyType: false })
                }}
                style={{ height: 26, fontSize: 12 }}
              >
                <option value="">No type</option>
                {BUILT_IN_TERRAIN_TYPES.map((tt) => (
                  <option key={tt.id} value={tt.id}>{tt.name}</option>
                ))}
              </select>
            </>
          )}

          {tool.mode === 'contour' && (
            <span style={{ fontSize: 11, opacity: 0.75, paddingInline: 6 }}>
              Click vertices · Close loop or Right-click for 1-cell contour
            </span>
          )}

          {tool.mode === 'stairs' && (
            <span style={{ fontSize: 11, opacity: 0.75, paddingInline: 6 }}>
              Draw 2 rails from one contour to another · Right-click to finish rail
            </span>
          )}

          {(tool.mode === 'paint' || tool.mode === 'erase' || tool.mode === 'contour-brush') && (
            <>
              <GroupBreak />
              <ToolButton
                icon={Minus}
                label="Smaller brush"
                isActive={false}
                disabled={tool.brushSize <= 1}
                onClick={() => setTerrainTool({ brushSize: tool.brushSize - 1 })}
              />
              <span style={{ fontSize: 12, minWidth: 18, textAlign: 'center', fontWeight: 600 }}>{tool.brushSize}</span>
              <ToolButton
                icon={Plus}
                label="Larger brush"
                isActive={false}
                disabled={tool.brushSize >= 5}
                onClick={() => setTerrainTool({ brushSize: tool.brushSize + 1 })}
              />
            </>
          )}
        </div>
      )}
    </TooltipProvider>
  )
}
