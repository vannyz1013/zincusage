<img src="brand-assets/zincusage-icon.svg" alt="" width="72">

# ZincUsage

See how much of your **Claude, Codex and Gemini** plans you have used, when each limit resets, and whether you will
run out before then. For Windows.

![The ZincUsage dashboard, with example numbers](docs/screenshot.png)

*Example numbers.*

## What it does
- **Widget:** a small always-on-top panel with every limit, and a tray icon.
- **Dashboard:** click the tray icon for limits, a forecast, a 7-day chart and your plan dates.
- **Forecast:** "Claude runs out about 2:20 pm at this rate", and which other AI has the most left.
- **Notices:** when a limit you nearly used up is back, and 3 days before a plan ends or renews.
- **Usage guard (optional):** stops an AI near its limit and has it write a summary first, so work isn't cut off halfway.
- **Phone page (optional):** the same dashboard on your phone, behind a sign-in.
- **Zinc Office (optional):** a small 3D office on this PC where you give tasks to Claude, Codex and Gemini, have the
  work reviewed, and accept it yourself. See [docs/OFFICE.md](docs/OFFICE.md).

It is free and needs no API key. You only need the AIs you use; the others are left out.

## Install
You need Windows 10 or 11, and at least one of these signed in on this PC: Claude Code, Codex CLI, or Antigravity CLI
(Gemini).

1. Install [Node.js](https://nodejs.org) 22.15 or newer.
2. Install [ccusage](https://github.com/ryoppippi/ccusage), which counts tokens. In a terminal:
   ```
   npm install -g ccusage
   ```
3. Get ZincUsage: **Code → Download ZIP** on this page, and unzip it somewhere it can stay. Or:
   ```
   git clone https://github.com/vannyz1013/zincusage.git
   ```
4. Double-click **`start-widget.vbs`**.

The first numbers take a few seconds. The widget appears on screen and its icon in the tray, near the clock (maybe
behind the **^** arrow).

| Do this | To |
|---|---|
| Click the tray icon | Open the dashboard |
| Right-click the tray icon, or click **≡** | Open the menu: what to show, shape, theme, exit |
| Drag **≡** | Move the widget |

**Start with Windows:** press `Win + R`, type `shell:startup`, and put a shortcut to `start-widget.vbs` in that folder.

## Plan dates (optional)
To see when your plans end or renew, copy `billing.example.json` to `billing.json` and keep only the plans you pay for:

```json
{
  "claude": { "payDay": 5, "cancels": false },
  "spotify": { "payDay": 10, "cancels": true, "name": "Spotify", "price": "$11.99" }
}
```

- `payDay`: the day of the month you pay. `cancels`: `true` if you cancelled and it will end.
- `"until": "2026-12-24"`: optional, the exact date from the billing page.
- **Gemini** works the same way, with a `"gemini"` entry. For a yearly plan, add `"until"`.
- **Codex** needs no entry: its date comes from ChatGPT.
- **Claude** gives no date, only whether the plan is active, so ZincUsage follows it from the date you enter. This
  assumes a monthly plan.

## Usage guard (optional)
At **90%** of a 5-hour limit or **95%** of a longer one, the AI is told to write a summary into `~/.claude/usage-stops`
and stop. To let that one conversation go on, type `继续用` ("keep using") in it.

It is off until you add it. For Claude Code, put this in `~/.claude/settings.json`, with your own path (merge it if you
already have `hooks`):

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "*", "hooks": [{ "type": "command", "command": "node C:/path/to/zincusage/usage-guard.js", "timeout": 10 }] }
    ],
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "node C:/path/to/zincusage/usage-guard.js", "timeout": 10 }] }
    ]
  }
}
```

For Codex, use the same in `~/.codex/hooks.json` with `--agent codex` after `usage-guard.js`. Keep the widget running,
because the guard uses its numbers.

## Phone page (optional)
This takes more setup: your own free Supabase project and GitHub Pages site. See [cloud/README.md](cloud/README.md).

## Privacy
- Everything stays on your PC unless you set up the phone page.
- ZincUsage uses the sign-ins Claude Code and Codex already keep on this PC, and sends each one only to its own
  provider, to ask for your usage and plan.
- These are not official public APIs, so a change by a provider can break the numbers until ZincUsage is updated.
- The dashboard is only reachable from this PC (`127.0.0.1`).

## If something is wrong
| You see | Try |
|---|---|
| Nothing starts | Run `node -v` in a terminal. If it isn't found, install Node.js and restart Windows |
| No numbers for an AI | Open that AI's command-line tool, sign in and send one message, then click ⟳ |
| Grey numbers with a `?` | They are the last known ones; the provider didn't answer. They return by themselves |
| Token counts are 0 | Install ccusage (step 2) |

More: [all controls, layouts and files](docs/REFERENCE.md).

Built with AI coding tools (Claude Code); the idea, design choices and testing are mine.
