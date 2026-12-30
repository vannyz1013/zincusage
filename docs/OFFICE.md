# Zinc Office

A small 3D office inside ZincUsage. Each AI you use sits at a desk; you give out tasks, look at what came back, and
accept it or send it back.

![Zinc Office with demo records](office.png)

**Open it:** click the tray icon, then **Office** at the top of the dashboard. Or run `node dashboard-server.js --office`.

## Who is there
| Member | Role | How work reaches them |
|---|---|---|
| Luo | CEO / Founder | You. Only you can accept work |
| Nova | COO / Chief of Staff | By hand: copy the prompt into any chat, bring the result back |
| Claude | CTO | A real run of Claude Code, or by hand |
| Codex | Chief Engineer | A real run of Codex CLI, or by hand |
| Gemini | Head of Research | A real run of Antigravity CLI (agy), read-only, or by hand |

## A task, from start to finish
1. **New task:** say what, for whom, who reviews, when, and which tasks come first.
2. **Run** it, or use **Prompt by hand** and then **Bring back a result** (with evidence).
3. The result goes to **In review**. Ask the reviewer for a real review, or record one. Nobody reviews their own work.
4. **Accept**, or **Send back** with what to change. That starts the next round, and earlier rounds stay on record.

Accepting without a passed review is possible, but only by ticking that you mean it, and it is recorded.

## What you can trust
- **Real run**: the office started that program itself and saw it end. **By hand** (amber): you recorded it.
- **Session of yours**: you opened it outside the office, and it was seen (next section).
- A run that fails, is stopped, or ends without an answer is never turned into a result.
- Usage numbers are ZincUsage's own, with their source and age. No reading is shown as "no reading", never as 0.
- In the 3D view, typing and a green light mean work that is going on, a raised hand and a pink light mean it waits for you.
  A sheet flies to another desk only after a task changed hands. Papers are open tasks. The rest is decoration.
- The briefing is counted from the records. No AI writes it.

## Sessions you open yourself
The line at the top left says what needs you and which Claude Code, Codex and agy sessions are open. Click it for the list:
project, state and last activity. The office only reads. It installs no hook and changes no setting.

| Program | How it is known | Working | Waiting for you | Idle |
|---|---|---|---|---|
| Claude Code | The status it writes down itself | yes | yes | yes |
| Codex CLI | The kind of the last events in its log | yes | only for a question it asks you | yes |
| agy | The kind of the last step in its log. Its folder isn't known | yes | no | yes |

- **Unclear** means it can't be told, and says why. Codex and agy don't write down that they ask for permission, so three
  quiet minutes in the middle of a turn are unclear: a long step, or a question on the screen.
- A running program alone is never counted as work.
- What was said is not kept, shown or sent. Runs started by the office are not counted twice.
- These files belong to the programs and may change with an update. The session then becomes unclear or disappears.
- Tested with real sessions on 2026-12-31 (Claude Code 2.1.358, Codex 0.180, agy 1.6.6). Codex's question to you was only
  tested on made-up files.

## What a real run may do
- Nothing starts by itself. You see the exact prompt and command first.
- **It works in a throwaway copy of the project's last commit**, so uncommitted work and ignored files such as `.env`
  are not in it. Changed files come back as a patch. You apply it yourself, with the command shown.
- One run at a time, at most 20 minutes, and only with 2 GB of memory free. The usage guard's limits count here too.
- Changing files needs a tick. Tasks that mention things like deploying, deleting, secrets or live data, or that you mark
  as high risk, need the word `APPROVE`.
- It uses the sign-in and plan each program already has. API keys in your environment are never passed on.

| Program | Limits set on it |
|---|---|
| Claude Code | `--restricted`: file tools only, inside the copy. No shell, web or connectors |
| Codex CLI | Its own sandbox (`read-only` or `workspace-write`), no web search, your `config.toml` ignored |
| agy | Plan mode and its sandbox. Trying a command ends the run without an answer |

## Records and backups
Everything is in `%LOCALAPPDATA%\ZincOffice`, apart from your usage numbers and every other app:
`office.json`, `backups\` (one a day for 14 days, and one before each restore) and `runs\` (what each run got and said).
**Records → Save a backup file** makes a copy to keep elsewhere. It holds the tasks, not the files in `runs\`.
If `office.json` is ever damaged, it is kept aside and the newest good backup is used, and the page says so.

## Known limits
- **You can only work in it on this PC.** The phone page can show a read-only copy once that is set up and switched on:
  [OFFICE-PHONE.md](OFFICE-PHONE.md).
- Codex's read-only sandbox can read other files on this PC, though not change them. Claude's file tools stay in the copy.
- The copy has no installed packages, so an AI often can't run a project's tests. It is told to say so.
- If ZincUsage is killed from Task Manager during a run, the AI program may keep going until it ends. The run is then marked
  as cut off.
- The risky-word check is a reminder, not a security wall. The limits above are what protect the project.

## Files
| File | Job |
|---|---|
| `office/rules.js` | What may happen to a task: the only way to change one |
| `office/store.js` | Saving, daily backups, repair and restore |
| `office/runner.js`, `agents.js`, `prompts.js` | Real runs: checks, the copy, the programs and what they are told |
| `office/projects.js`, `members.js`, `briefing.js` | Projects, members and the daily briefing |
| `office/sessions.js` | Finds the sessions you open yourself |
| `office/api.js` | The `/office` part of `dashboard-server.js`, with its own key |
| `office/page/` | The page. `scene.js` and `people.js` are the 3D view; `vendor/three.js` is three.js (MIT) |

What other projects do, and what was taken from them: [OFFICE-RESEARCH.md](OFFICE-RESEARCH.md).

## Tests
`node --test test/*.test.js` needs no AI and no network. `node test/office-page.check.js [folder]` goes through the page
in a real browser with stand-in programs, and saves screenshots there. It borrows Playwright from `..\ZincMoney`.

**Cost: RM0.** No new service, account or install.
