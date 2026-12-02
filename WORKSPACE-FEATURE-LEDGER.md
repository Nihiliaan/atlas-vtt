# Atlas-VTT 工作区功能与改动总账（中英双语）
# Atlas-VTT Workspace Feature & Change Ledger (Bilingual)

> **基线说明 / Baseline Note**：基于截至 `2026-12-02` 的 Git 盘点结果与上游 `0.21.3`（`upstream/main` @ `0a80f6575`）合并基点整理，用于向 Atlas VTT 开源社区开发者共享本地实验、改动全貌与跑团需求背景。
> **重要声明 / Important Note**：这些改动主要由非专职开发者借助 AI 针对个人（PF1 网团）及固定小圈子跑团需求探索而成，部分设计偏离上游核心架构且缺乏完整变更日志，因此**不适合直接作为整体 PR 提交**；但其中的痛点与实验原型可供社区交流与设计参考。

---

## 一、 仓库与分支基线 / Repositories & Branch Baseline

| 仓库 / 路径 (`Repo / Path`) | 分支 / 状态 (`Branch / Status`) | 相对上游改动量 (`Diff vs Upstream`) | 说明 (`Notes`) |
|---|---|---|---|
| `atlas-vtt`（主仓 / Main） | `main`（对齐 `upstream/main` @ `0a80f6575`） | 基线 / Baseline | 同步至上游 `0.21.3` |
| `atlas-vtt-ext`（Worktree） | `ext/local-api`（当前开发分支 / Active Dev Branch） | **445 files** (`+24,512` / `-1,122`) | 本地扩展 API、Remote View、权限/镜像、地形与高度、以及未提交的 Token UI 主题模块 |
| `atlas-vtt-connect` | `main`（@ `3259d0f`，含 12 个已修改 + 13 个未跟踪文件） | **101 files** (`+4,515` / `-2,634`) | P2P 联机改造、热重载花名册恢复、量板中继与镜像、桌面日志、棋子锁/权限控制 |

---

## 二、 核心功能与改动模块（中英对照） / Core Features & Modules

### 1. 扩展 API 与 Remote View / Extension API & Remote View
- **中文**：在 `ext/local-api` 中构建了扩展宿主与发布机制（`src/api/`、`src/app/extensions/`、`src/app/remote-view/`），支持在 Obsidian 内打开 `RemoteMapView` 用 Atlas 渲染管线展示远程场景、同步视角跟随（`ViewportFollower`）、背景与状态栏，并收敛玩家视图工具与权限（`useIsPlayerView`、`src/shared/playerViewRules.ts`）。
- **English**: Built an extension host/publisher layer (`src/api/`, `src/app/extensions/`, `src/app/remote-view/`) providing `RemoteMapView` inside Obsidian using Atlas's rendering stack, viewport following (`ViewportFollower`), remote backdrop/status bar, and player-view UI/permission gating (`useIsPlayerView`, `src/shared/playerViewRules.ts`).

### 2. 地形、移动代价与键盘/标尺交互 / Terrain, Movement Cost & Ruler/Keyboard Controls
- **中文**：新增 `src/app/terrain/`（等高线合并 `contourMerge` / `contourRing`、有效地形 `effectiveTerrain`、楼梯几何 `stairGeometry`、生物卡移动 `statblockMovement`、棋子移动画像 `tokenMovementProfile`）与 `TerrainToolBar.tsx`、`TerrainLayer.ts`、`TerrainToolController.ts`；新增键盘步进（`keyboardStep.ts`）与自定义移动键位（`movementKeys.ts`、`movementKeySettingsSection.ts`）；新增拖拽标尺路径与方向自动拐点/右键拐点（`dragRulerPath.ts`）。
- **English**: Added `src/app/terrain/` (contour merging/rings, effective terrain, stair geometry, statblock movement, token movement profiles) with `TerrainToolBar.tsx`, `TerrainLayer.ts`, and `TerrainToolController.ts`; added keyboard stepping (`keyboardStep.ts`) and customizable movement keys (`movementKeys.ts`, `movementKeySettingsSection.ts`); added drag-ruler path handling with automatic turn waypoints and right-click waypoints (`dragRulerPath.ts`).

### 3. 墙体/视线高度与光影增强 / Wall & Eye Elevation, Sight & Lighting
- **中文**：新增墙体高度（`wallHeight.ts`）、视线高度（`eyeElevation.ts`）、独立/单人视野（`soloSight.ts`）及高度数据/着色器（`HeightData.ts`、`heightGlsl.ts`）；新增墙体剪贴板与网格/拖拽吸附（`wallClipboard.ts`、`wallGridSnap.ts`、`wallDragSnap.ts`）；在 `remote-view` 与 `connect` 中探索原生光影数据传递（墙、光源、光区、探索记忆）。
- **English**: Added wall height (`wallHeight.ts`), eye elevation (`eyeElevation.ts`), solo sight (`soloSight.ts`), and height data/shaders (`HeightData.ts`, `heightGlsl.ts`); added wall clipboard and grid/drag snapping (`wallClipboard.ts`, `wallGridSnap.ts`, `wallDragSnap.ts`); experimented with passing native lighting data (walls, lights, light zones, explored memory) across remote/online flows.

### 4. 实体权限与标注/量板镜像 / Entity Permissions & Annotation/Measure Mirroring
- **中文**：新增实体权限判定（`entityPermissions.ts`）、权限授权行组件（`PermissionGrantsRows.tsx`）、标注权限（`annotationPermissions.tsx`）以及标注与量板镜像（`mirrorAnnotations.ts`、`mirrorMeasures.ts`、`MarksRelay.ts`、`RemoteMarksLink.ts`、`marksMessages.ts`）。
- **English**: Added entity permission helpers (`entityPermissions.ts`), permission grant UI rows (`PermissionGrantsRows.tsx`), annotation permissions (`annotationPermissions.tsx`), and mirroring/relay modules for annotations, measures, and drag rulers (`mirrorAnnotations.ts`, `mirrorMeasures.ts`, `MarksRelay.ts`, `RemoteMarksLink.ts`, `marksMessages.ts`).

### 5. HUD 停靠面板与扩展槽位 / Dockable HUD Panels & Extension Slots
- **中文**：新增可停靠 HUD 面板（`DockablePanel.tsx`）、DOM 槽位宿主（`DomSlotHost.tsx`、`hudDom.ts`、`hudLayout.ts`、`useHudLayout.ts`）及扩展槽位/菜单/工具栏挂载（`SlotRegistry.ts`、`menuEntries.ts`、`toolbarBodies.ts`、`ExtensionDashboardTiles.tsx`、`ExtensionPanels.tsx`）。
- **English**: Added dockable HUD panels (`DockablePanel.tsx`), DOM slot hosting and layout hooks (`DomSlotHost.tsx`, `hudDom.ts`, `hudLayout.ts`, `useHudLayout.ts`), and extension slot/menu/toolbar mounting (`SlotRegistry.ts`, `menuEntries.ts`, `toolbarBodies.ts`, `ExtensionDashboardTiles.tsx`, `ExtensionPanels.tsx`).

### 6. Token UI 主题与自定义控件 / Token UI Themes & Custom Widgets (Uncommitted / Untracked)
- **中文**：工作区 `atlas-vtt-ext` 中存在未提交/未跟踪的 Token UI 模块（`src/app/tokenUI/`、`src/api/types/tokenTheme.ts`、`docs/TOKEN_UI_THEME_API.md`），涵盖主题校验与解析（`themeValidation.ts`、`themeResolver.ts`、`defaultThemes.ts`）、内置模板（`builtinTemplates.ts`）、表达式引擎（`expressionEngine.ts`）、自定义资源渲染器（`CustomResourceRenderer.ts`）、棋子动作层/自定义控件层（`TokenActionLayer.ts`、`TokenCustomWidgetLayer.ts`、`tokenActionRegistry.ts`）及样式/设置改动。
- **English**: Uncommitted/untracked Token UI modules exist in `atlas-vtt-ext` (`src/app/tokenUI/`, `src/api/types/tokenTheme.ts`, `docs/TOKEN_UI_THEME_API.md`), including theme validation/resolution (`themeValidation.ts`, `themeResolver.ts`, `defaultThemes.ts`), built-in templates (`builtinTemplates.ts`), an expression engine (`expressionEngine.ts`), custom resource rendering (`CustomResourceRenderer.ts`), action/custom widget layers (`TokenActionLayer.ts`, `TokenCustomWidgetLayer.ts`, `tokenActionRegistry.ts`), and related UI/setting updates.

### 7. Connect 联机改造、热重载恢复与桌面日志 / Connect Sync, Hot-Reload Recovery & Table Log
- **中文**：在 `atlas-vtt-connect` 中新增主机花名册与热重载恢复支持（`hostRoster.ts`、`sceneRetryPrompt.ts`、`confirmLeaveModal.ts`）、棋子锁/密钥库/权限控制与拖拽处理（`tokenLock.ts`、`tokenKeyVault.ts`、`tokenPermissions.ts`、`TokenDragHandler.ts`）、桌面日志（`TableLogHost.ts`、`logPlayerId.ts`、`tableLogTypes.ts`、`online-client/tableLogMount.tsx`），并大幅调整了原 Canvas 投射方案（删除了旧 `CanvasScene.ts` / `CanvasSceneView.ts` / `canvasSceneDom.ts` 等）。
- **English**: Added host roster and reload recovery support (`hostRoster.ts`, `sceneRetryPrompt.ts`, `confirmLeaveModal.ts`), token lock/key vault/permissions and drag handling (`tokenLock.ts`, `tokenKeyVault.ts`, `tokenPermissions.ts`, `TokenDragHandler.ts`), and table logging (`TableLogHost.ts`, `logPlayerId.ts`, `tableLogTypes.ts`, `online-client/tableLogMount.tsx`) in `atlas-vtt-connect`, while removing legacy canvas-cast files (`CanvasScene.ts`, `CanvasSceneView.ts`, `canvasSceneDom.ts`, etc.).
