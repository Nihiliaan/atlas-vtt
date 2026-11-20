# 活动窗口交互调试手册（CDP）

面向 Atlas VTT 的 Pixi 交互层排障。Pixi 交互没有可断言的 DOM，合成 DOM 事件进不了 Pixi 的派发管线，CDP 的输入模拟又与真实鼠标存在差异——本手册沉淀的是经过实战验证的调试循环、事件链路知识与踩坑清单。模板脚本见文末。

## 一、鼠标事件链路（先读：这决定了探针怎么挂）

### 1.1 事件的两个通道

浏览器对每个鼠标动作派发**两族事件**：Pointer Events（`pointerdown/up/move/cancel`）与兼容的 Mouse Events（`mousedown/up/move`、`auxclick`、`contextmenu`）。正常情况下两者成对出现，Pixi 只监听 pointer 族。

### 1.2 Chorded Buttons（关键陷阱）

**主按钮（左键）按住期间，同一指针的次按钮（右键）不派发任何 pointer 事件**——`pointerdown/pointerup/pointercancel` 全部缺失，只有兼容 mouse 层有事件：`mousedown`（`button: 2`，`buttons: 3` 即双键同按位掩码）、`mouseup`、`auxclick`、`contextmenu`。Electron 138 实测（2026-11-21，右键拐点功能破案）。

后果与规范：
- 任何"拖拽中右键"的交互**不能挂在 pointer 事件上**——pointer-only 探针会报告"没事件"，从而得出错误结论；
- 正确做法是挂 canvas 的 DOM `mousedown`，判 `event.button === 2`（范例：`TokenRenderer.onCanvasMouseDown` 的拖拽拐点）；
- 左键未按住时右键正常派发 pointer 事件——同一交互在"拖拽中"与"空闲"两条路径要分别接线；
- macOS 的 Ctrl+点击是主按钮语义（`isCtrlClick`），永远不受 chorded 影响；
- 次按钮的释放同样不发 `pointerup`——拖拽不会被右键抬起终止；`InteractionController.onPointerUp` 仍以 `isPrimaryPress` 过滤，防护 macOS Ctrl+click。

### 1.3 层次与传播

DOM 事件按 window → document → … → canvas → 目标 冒泡/捕获。**捕获探针挂得越外层，看到的越全**——深层任何 `stopPropagation` 都不影响 window 层先收到。Pixi 的事件系统监听 canvas 元素（`EventSystem` 注册于 `domElement`），应用内各 handler 再挂 viewport 的 federated 事件。

## 二、调试循环（实战验证的协议）

### 2.1 黄金协议：用户实操，agent 后台读记录

模拟输入不可靠（见第三节），**用户真实鼠标 + 探针后台记录是唯一可靠协议**：

1. **武装探针**（见 2.2），告诉用户一个具体手势（"拖住一个棋子，中途点一下右键，松开左键后告诉我"）；
2. 用户操作一轮；
3. 读记录（事件序列 + 控制台日志），对比预期链路定位断点；
4. 需要深入时在嫌疑分支加一行 `console.log('[XXX-DEBUG] …')` 打印守卫值 → 构建 → 让用户再操作一轮 → 读日志 → **提交前撤除**（并检查 `git diff` 确认撤干净）。

一轮用户操作能定案模拟输入数轮都定不了的事。每轮只让用户做一个明确手势，做完重新武装探针再下一轮。

### 2.2 探针规范

**层次对比定位死层**（一次对比排除一整类假设）：
- 探针 A 挂 `window` capture：任何深层的 `stopPropagation` 都不影响它先收到；
- 探针 B 挂 canvas capture：A 听到而 B 没听到 → 事件死在两层之间（目标不是 canvas 或被重定向）；
- 两层都听到而行为不对 → 问题在 handler 逻辑，转入源码日志。

**记录字段**：`type`、`button`、`buttons`（位掩码暴露按住伴随键——chorded 判定的铁证）、取整的 `clientX/Y`、`target.tagName` 与类名片段。

**全通道**：`pointerdown/pointerup/pointermove` 与 `mousedown/mouseup/auxclick/contextmenu` 一并记录。只监听 pointer 族会在 chorded 场景得出"事件不存在"的误判。

**应用自身信号**：`window.addEventListener('error', …)`（截断文本）；应用自定义事件是状态探针——如 `atlas-tokens-drag-update` 在 token 拖拽期间每帧派发并携带 tokenIds，是"拖拽是否存活"的最廉价探针。

**eval 防错**：CDP `Runtime.evaluate` 返回对象（`({ d: … })` 形式）并在封装里检查 `exceptionDetails`——页内异常若不检查，三步之后才在解构处爆出与真因无关的错。

### 2.3 探针的丢失与重武装

**hot-reload 会清空全部 window 状态**（探针对象、已挂监听、计数器），且发生在任何时刻（另一会话构建、自动部署）。因此：
- 武装脚本必须幂等：摘除上一轮监听、重建记录对象、再注册；
- **每轮实验开头都重新武装**，不要依赖"应该还在"；
- `window.__probe` 被旧版本对象占据（字段结构不符）是常见坑——彻底重建而非增量修补。

## 三、连接与环境

- Obsidian 需带 `--remote-debugging-port=9223` 启动；`ECONNREFUSED` 说明重启时没带参数。
- 目标列表：`http://127.0.0.1:9223/json/list`，每个窗口一个条目（`title` 含 vault 名区分 Pathfinder/Test），各自 `webSocketDebuggerUrl` 建立 WebSocket；多客户端并发连接互不干扰。
- 客户端用系统 Node 跑脚本（`node .temp/x.mjs`）：Node ≥ 22 内置 `WebSocket` 与 `fetch`。**agent 的内嵌 JS 内核没有**（`WebSocket is not defined`）——写文件落盘用 Bash 跑，不要在内嵌内核里纠缠。
- 长跑脚本把日志写入文件再读文件：管道接 `head` 会缓存全部输出直到退出，挂住的脚本只会留下空文件。

## 四、输入模拟的边界（教训清单）

| 手段 | 能做什么 | 不可信之处 |
|---|---|---|
| CDP `Input.dispatchMouseEvent`（trusted） | 按下/拖动/跨调用保持按键状态 | 与真实鼠标在关键角落不同：合成右键释放可能因原生菜单路径根本不进 DOM；按下状态跨脚本死亡残留（被杀的探针让页面以为键还按着） |
| 页面内合成 `PointerEvent`（`dispatchEvent`） | 能进 Pixi 的监听器（Pixi 不查 `isTrusted`） | 对"哪些事件会派发"的结论一律无效——浏览器层路由被完全跳过 |
| `Page.captureScreenshot` | — | 在 GPU 加速页面**无限挂起**（无超时、空输出）。不要围绕截图设计验证；用事件、状态探针与日志代替 |
| 全图扫描找 Pixi token | token 无 DOM，可用"按点拖拽 + 监听 `atlas-tokens-drag-update`"扫描定位 | 大图全扫耗时分钟级；命中一次棋子会被移动约 50px，需拖回。先问用户大概位置，或在已知坐标附近小窗扫描 |

## 五、插件加载失败与恢复

顶层代码抛错的插件**加载一次即失败并停在禁用态**，hot-reload 不会重试。典型触发：模块顶层 `t()` 一个 en 语言表没有的键（`formatMessage(undefined)` 崩在 `reading 'other'`，ICU 复数兜底字段）。防御性规约：**i18n 键与其调用方必须同一提交**。

修复构建进入 vault 后，用 CDP 恢复：

```js
await app.plugins.disablePlugin('atlas-vtt');
await app.plugins.enablePluginAndSave('atlas-vtt');
```

验证标准：`loaded: true`、`enabledPlugins.has('atlas-vtt') === true`，且**重启用之后**没有新 console 错误——控制台里的 `Plugin failure: …` 是历史记录，不数进去。每个窗口独立失败、独立恢复，逐一处理。

## 六、i18n 键的崩溃形态

`t(key)` 的缺键路径：活动语言缺键 → 回退 `en[key]`；**en 也缺** → `formatMessage(undefined)` → `message.other` 抛 TypeError。因为 `MessageKey` 类型由 en 派生，TypeScript 会拦住拼写错误，但拦不住"键忘了写进提交"。三语言中 zh/ru 是 `Partial<Translation>`，缺键只影响本地化质量。

## 七、模板脚本

`.temp/` 下（git-ignored），复制使用，不要重新推导管线：

| 文件 | 内容 |
|---|---|
| `cdp-lib.mjs` | 连接封装：按 title 选窗口、`send`/`eval`（含 `exceptionDetails` 检查）、console 流捕获、`shot`（注意挂起风险） |
| `test-rc2.mjs` | 全通道探针武装 + 幂等重建 + 活动窗口实测的完整范例 |
| `arm-probe2.mjs` / `arm-probe3.mjs` | document 级 / 全通道探针的最小武装脚本 |
| `scan.mjs` | 拖拽扫描找 token |
| `re-enable.mjs` / `verify-load.mjs` | 插件恢复与加载验证 |
| `errors2.mjs` | 读控制台错误历史 |

## 附：本案复盘索引

- 右键拐点"完全没反应"：chorded buttons（§1.2）+ pointerdown 拦截走不通 + 用户实测两轮定案；
- 插件加载失败：i18n 键漏提交（§5、§6）+ 热重载卡禁用态（§5）；
- 画墙半格吸附：`wallGridSnap.snapWallCorner` 半格化后 `wallDragSnap` 的分桶基数必须同步（half 而非 size），否则拖拽类别判定与落点规则不一致。
