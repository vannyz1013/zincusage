# Zinc Office on the phone page

A read-only copy of the office at `<your page>/office/`, behind the phone page's sign-in. The author's page has had it
since 2026-12-31.

## How it works
1. In **Office → Records → Phone page** you switch it on. It is off until then. **Show exactly what is sent** shows the copy.
2. While the ZincUsage widget runs, the PC sends a snapshot about a minute after a change, and every 5 minutes as a sign of life.
3. The page shows the last snapshot, with its time. After 11 minutes without news it says **PC offline or ZincUsage closed**, and
   a run that was going is shown as "at the last sync", not as going.
4. **Switch off and remove it there** deletes the copy in the database at the next contact.

| Sent | Never sent |
|---|---|
| Titles, project names, priority, dates, state, round | Task details, notes, results, evidence, what a review said |
| Assignee, reviewer, "blocked" yes/no, review passed or not | Why something is blocked, deliverables, handoff notes |
| Which member is in a real run, and since when | Prompts, program output, changed files, folders and paths |
| Open AI sessions: program, state, an office project's name, last activity | Other folders' names ("Another folder"), what a session is about |
| Meeting title, time, people, state; the briefing's counts | Meeting agendas and decisions |

A title is sent as you wrote it, so keep secrets out of titles.

**The page can only look.** It has two reads and no way to change a task or start an AI, whether the PC is on or off. It holds no address
on the PC, and its security policy allows only its own files and the Supabase project.

## Who can see it
Table `zincoffice_state` has row security: a signed-in person reads their own row and nobody can write. The PC writes
through `zincoffice_push`, with the key it already has for the usage numbers. A wrong key changes nothing.

## Going live
Each step waits for the one before. Stop at the first surprise.

| # | Step | Expected |
|---|---|---|
| 1 | SQL Editor: run `cloud/office-verify.sql` (reads only) | `usage_ok` true, the other five false. Keep the result |
| 2 | SQL Editor: run `cloud/office-schema.sql` once | Success. It is one transaction: all or nothing |
| 3 | Run `cloud/office-verify.sql` again | All six true, and `everything_else` the same as in step 1. If not, stop and find out why before undoing anything |
| 4 | Set `"office": true` in `cloud/config.json`, run `node cloud/build.js` | `cloud/dist/office/` exists |
| 5 | Commit the contents of `cloud/dist` on top of `gh-pages`, keep `.nojekyll`, push normally | The site shows an **Office** link; usage works as before |
| 6 | Restart ZincUsage, open Office → Records → Phone page → **Switch on** | "Last sent" within about a minute |
| 7 | On the iPhone: the list below | |

Run the SQL by hand in the SQL Editor, like `schema.sql`. It must **not** become a migration of another app in the same project, and
`supabase db push` or `config push` are not needed.

**iPhone check:** sign in; 3D office, both floors, pinch and drag; a member, the wall, a task, the briefing; turn it sideways; open it from the
home screen; quit ZincUsage, wait 11 minutes and look at the time and the amber line; flight mode; sign out; usage page still right.

## Going back
| What | How | Effect |
|---|---|---|
| The page | `git revert` the commit on `gh-pages` and push | Old site after about a minute (browsers keep files up to 10 minutes) |
| Sending | Office → Records → Switch off | Copy deleted, nothing more is sent |
| The database | First the two above, then `cloud/office-schema.down.sql` | Removes only the `zincoffice` table and function. The records on the PC stay |

## If other tools watch the same database
A tool that compares the database with a known list, such as a backup tool, sees one new table with its columns and constraints, one policy and
one function. Tell it about them before its next run. For a backup that needs a quiet database, close ZincUsage: that stops both senders.

If the PC was disconnected by hand (`zincusage_disconnect`), it can't remove the office copy any more. Connect it again, then switch off.

## Cost: RM0
At most about 150 KB every 5 minutes, and the page fetches a snapshot only when there is a new one.

## Tests
- `node --test test/office-cloud.test.js`: the real SQL with two accounts, the undo script, what is sent, when it is sent.
- `node test/office-web.check.js [folder]`: the built page in Chromium and in WebKit at iPhone size, with a stand-in for Supabase that runs the
  real SQL. WebKit on a PC is close to an iPhone, not the same.
