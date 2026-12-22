# ZincUsage Dashboard — 整理与规划

> 2026-12-22 更新：Phase 1–4 已经做好（`lib/history.js`、`dashboard-server.js`、`dashboard.html`，紫色）。还没做：Phase 5 Settings、Phase 6 删旧版型。

> 2026-12-14 整理。你说「后续我再弄」，所以这里**只整理、不动手**：有什么、缺什么、建议怎么做。
> 要开始时跟 Claude 说「照 DASHBOARD-PLAN 做 ZincUsage dashboard」就可以接着做。

---

## 1. 你已经有的东西（Inventory）

### 1.1 数据来源（Data sources）— 都已经能用
| 数据 | 从哪里来 | 怎么拿 |
|---|---|---|
| Claude 5h / 7d % + reset 时间 | Claude Code status line cache（`~/.claude/usage-cache.json`）+ 官方 usage API（每 5 分钟最多一次） | `lib/usage.js` → `readUsage()` |
| Codex %（Go plan 是 **30d** 一个 window） | Codex usage API（每 60 秒最多一次）+ 本地 session `.jsonl.zst` | 同上 |
| Gemini（agy）weekly % | `agy usage --json`（最多每 15 秒） | `usage-guard.js` → `geminiUsage()` |
| Guard 状态（ok / blocking / overridden） | `usage-guard.js` | `allGuardStatus()` |
| 今天 tokens、这个 billing month tokens 和估计 % | `ccusage daily --json --offline` | `lib/tokens.js`、`lib/month.js` |
| Plan 续费 / 到期日 | `billing.json`（你手写） | `lib/billing.js` |
| Spotify 续费 | `billing.json` | `lib/spotify.js` |
| 被 guard 停下时写的总结 | `~/.claude/usage-stops/*.md` | 读文件夹 |

**一行拿全部：** `node usage-json.js` 输出一个 JSON，字段有 `claude, codex, gemini, tokens, month, spotify, guard`。
Dashboard 只要读这个就够了，不用重写任何数据逻辑。

### 1.2 现在的显示（Views）
| 哪里 | 文件 | 状况 |
|---|---|---|
| Terminal 标题栏 strip（现在的默认） | `lib/titlebar.ps1` | ✅ 主要用这个 |
| Tray icon 两条 bar + 红点 | `lib/titlebar.ps1` → `Update-TrayIcon` | ✅ |
| Claude Code status line | `statusline.js` | ✅ |
| **旧的 Dashboard 版型** | `lib/dashboard.ps1` | ⚠️ 是 click-through overlay，点不了、不能互动，只是大字版 |
| Details 窗口 | `widget.ps1` → `Show-Details` | ⚠️ 只是一个纯文字 TextBox |
| Mini / Bar / Pole / Square / Tall panel 版型 | `widget.ps1` | 还在，但已经不是主角 |

### 1.3 以前每个功能的说明
`Desktop\ai\command-center\docs\usage-monitor\` 有 14 份（at-this-rate、billing-month、limit-warnings、dark-mode……），是当时做每个功能的理由。

---

## 2. 缺什么（Gaps）

1. **没有历史记录（history）。** 现在只知道「现在」几 %，不知道过去 7 天怎么用。→ 想画图就要**先开始存数据**。
2. **没有一个能「点」的地方。** Dashboard 版型是 click-through，Details 是纯文字。
3. **被 guard 停下的总结**（`usage-stops`）没有地方集中看。
4. **预测**（「按这个速度几点用完」）只写在 Details 文字里。

---

## 3. 建议的 Dashboard

### 3.1 形式：独立窗口，不是 overlay
- 从 **tray icon 左键** 打开（现在左键是打开 Details，到时直接换成 dashboard）。
- 普通窗口：可以点、可以关、不会一直挡着。
- 字大、对比够（沿用现在的无障碍规则：不用黑色、数字 ≥ 10pt、label 对比 ≥ 5:1）。

### 3.2 技术选择（二选一）
| | A. 继续 WinForms（PowerShell） | B. 本地网页（Node + HTML） **← 建议** |
|---|---|---|
| 好看程度 | 难做圆角、阴影、图表 | 很容易做漂亮的卡片和图表 |
| 图表 | 要自己画 | 用 SVG 自己画即可（不需要外部 library） |
| 打开方式 | 窗口 | `msedge --app=http://localhost:5199`（看起来像一个 app，没有网址栏） |
| 数据 | 已有 | 直接 `require('./usage-json')` 的逻辑，开一个 `/api/usage` |
| 风险 | 低 | 要多跑一个小 node server（只在打开 dashboard 时跑） |

### 3.3 版面（Layout 草图）

```
┌──────────────────────────────────────────────────────────────┐
│ ZincUsage                         ● All good · next reset 4h │  ← 一句话标题（同 strip 规则）
├───────────────────┬───────────────────┬──────────────────────┤
│ Claude  🛡        │ Codex  🛡         │ Gemini  🛡(red)       │  ← 3 张卡片
│ 5h ▬▬▬|▬▬  57%    │ 30d ▬▬▬▬▬  0%     │ 7d ▬▬▬▬▬▬ 100%        │     bar + 时间标记
│    back in 4h12m  │    not started    │    back in 6d 22h     │
│ 7d ▬▬▬▬|▬ 68%     │                   │    STOPPED by guard   │
│ ≈ full Fri 2PM    │                   │                       │  ← 预测
├───────────────────┴───────────────────┴──────────────────────┤
│ 过去 7 天（Claude 7d %）  ▁▂▃▅▆▇█                            │  ← 需要 history
├──────────────────────────────────────────────────────────────┤
│ Tokens today 77M · this month ~94% of plan · renews 22 Dec   │
├──────────────────────────────────────────────────────────────┤
│ Guard 停下时写的总结                                          │  ← usage-stops 列表，点开看
│  • 2026-12-14 03:10  gemini · EMF                             │
├──────────────────────────────────────────────────────────────┤
│ Settings: guard 门槛 5h 90% / 7d 95% · 继续用 · strip / card / pet 开关   │
└──────────────────────────────────────────────────────────────┘
```

### 3.4 做的顺序（Phases）
1. **History sampler（建议最先做，越早开始越多数据）**：每 5 分钟把 `usage-json` 的 %（不含 tokens）加一行到 `~/.claude/usage-history.jsonl`；保留 60 天。可以直接放进 widget 的 poll 里，不用新程序。
2. **Dashboard 骨架**：本地 server + 3 张卡片 + 一句话标题，tray 左键打开。
3. **预测 + 7 天图**。
4. **usage-stops 列表**（点开看 markdown）。
5. **Settings 区**：把现在散在 tray 菜单里的选项搬过来（guard 门槛、card 开关、theme）。
6. 旧的 `dashboard` 版型和用不到的版型可以考虑删掉，减少维护。

### 3.5 不要做的（避免以前踩过的坑）
- 不要更快地 poll Claude / Codex API（20 秒一次曾经被 429 封一个多小时）。Dashboard 只读 cache。
- 不要再做「一直浮在上面」的大面板：你已经说过挡位置。
- 参考别人的工具只拿**想法**，不抄代码和外观（你说过不要涉嫌抄袭）。参考过的：CodexBar、usage-monitor-for-claude、usage-bar、claude-pet、agentpet、claudlet。

---

## 4. 相关文件一览
- 主程序：`Desktop\ai\usage-monitor\widget.ps1`（+ `lib\*.ps1`）
- 数据：`usage-json.js`、`lib\*.js`、`usage-guard.js`
- Pet：`Desktop\ai\pet-usage\`、`Desktop\ai\desktop-pet\events.py`
- 设定文件都在 `C:\Users\User\.claude\usage-*.json / usage-widget-*.txt`
