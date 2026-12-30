# What other AI offices do, and what Zinc Office took from them

Looked at on 2026-12-31 through GitHub: READMEs, file lists and licences, and for a few of them parts of the source.
None of them was installed or run. **No code was copied from any of them**; only ideas were used.
Licences are what GitHub reports for each repository, with stars on that day.

| Repository | Licence | Stars | What it is |
|---|---|---|---|
| [pixel-agents](https://github.com/pixel-agents-hq/pixel-agents) | MIT | 10,834 | Pixel office; hooks, with transcripts as a fallback |
| [claw-empire](https://github.com/GreenSheep01201/claw-empire) | Apache-2.0 | 1,491 | Company simulator with a CEO desk that gives out work |
| [Claude-Code-Agent-Monitor](https://github.com/hoangsonww/Claude-Code-Agent-Monitor) | MIT | 1,291 | Session dashboard; hooks and transcript discovery |
| [pixtuoid](https://github.com/pixtuoid/pixtuoid) | MIT | 641 | Several programs, Antigravity included; hooks and session logs |
| [my-virtual-office](https://github.com/eliautobot/my-virtual-office) | AGPL-3.0 | 538 | Office with meetings and projects |
| [agentbox](https://github.com/savannahfeder/agentbox) | GPL-3.0 | 500 | Running several agents |
| [Claude-Office](https://github.com/W17ant/Claude-Office) | MIT | 492 | Office view of Claude Code |
| [kander](https://github.com/dualface/kander) | MIT | 364 | Task board with a separate copy per task and independent review |
| [dev-3.0](https://github.com/h0x91b/dev-3.0) | Apache-2.0 | 352 | Task board for agents |
| [claude-code-karma](https://github.com/JayantDevkar/claude-code-karma) | Apache-2.0 | 345 | Session dashboard |
| [matou](https://github.com/icesword0760/matou) | GPL-3.0 | 217 | Agent workspace |
| [cubefarm](https://github.com/leonvanzyl/cubefarm) | MIT | 186 | Office view |
| [agent-office-3d](https://github.com/vitormenoli/agent-office-3d) | MIT | 179 | 3D office with separate waiting, error and disconnected states |
| [kanvibe](https://github.com/rookedsysc/kanvibe) | AGPL-3.0 | 159 | Task board |
| [agetor](https://github.com/alamops/agetor) | MIT | 156 | Task board |
| [claude-control](https://github.com/sverrirsig/claude-control) | MIT | 139 | Finds running sessions from the process table, events and logs |
| [officepals](https://github.com/guluguludog0-commits/officepals) | MIT | 104 | 3D office built around "who is waiting for you" |
| [agent-virtual-office](https://github.com/KbWen/agent-virtual-office) | MIT | 95 | Claude, Codex and Gemini; the end of a turn is idle, not done |
| [agent-floor](https://github.com/develop212/agent-floor) | MIT | 66 | Hooks that only observe, with a short time limit |
| [agent-office](https://github.com/yc2049/agent-office) | MIT | 52 | Office view |

AGPL and GPL projects were only read about, because using their code would put ZincUsage under the same licence.
Projects without a licence were left out.

## Compared with Zinc Office
From their READMEs, not tested one by one.

| | Common there | Zinc Office |
|---|---|---|
| Finding sessions | Install hooks in each program | Reads what the programs already write. No hook, no setting |
| States | Working or idle, some also waiting | Working, waiting for you, idle, and **unclear** with the reason |
| Finished work | Differs; some treat the end of a turn as done | Only a result that was reviewed and accepted by you |
| Starting work | In the project, or a separate Git worktree per task | A throwaway copy, one at a time, after you confirm |
| Away from the PC | Not compared | A read-only copy behind a sign-in |

Hooks would tell more, for example that Codex is asking for permission. They were left out because they run inside every
session, slow it when they fail, and would change settings the usage guard already uses.

## Ideas taken
| Idea | Seen in | Here |
|---|---|---|
| What waits for you comes first | officepals | The line at the top left, the raised hand, the pink light |
| Separate, honest states | agent-office-3d, claude-control | "Unclear" instead of a guess |
| The end of a turn is not "done" | agent-virtual-office | Shown as open, idle |
| Watch, never slow the agent down | agent-floor | Only reads |
| Logs when there is no better source | pixel-agents, pixtuoid | Codex and agy |

New here without a model: papers on the desk for open tasks, a sheet that goes to the next desk when a task really changes hands,
notes on the wall that open their task, and the next confirmed meeting on the meeting room's board.

Left out on purpose: agents that chat, wander or hold meetings by themselves (made-up activity), many agents at once
(16 GB of memory), sound, and anything that needs a server or a paid API.

## Measured
Same script, same PC, software drawing in Chromium at 900 × 600, 5 seconds per view. Compare the columns only with each other.

| | Before | After |
|---|---|---|
| Draw calls per picture, studio | 418 | 42 |
| Draw calls per picture, whole house | 810 | 75 |
| Triangles per picture, studio | 76,388 | 55,094 |
| Triangles per picture, whole house | 141,850 | 104,079 |
| Script time per second, studio | 43 ms | 16 ms |
| Script time per second, whole house | 50 ms | 13 ms |
| Memory of the page's script | 9 to 13 MB | 14 to 15 MB |

While nobody works it now also draws 15 pictures a second instead of 30. The memory went up because the
single parts are kept to find what was clicked.

Finding sessions costs about 6 ms of processor time per second with the office open (one look every 5 seconds), in the
dashboard's own process.
