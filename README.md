# agent-gates

[![test](https://github.com/dowdje/agent-gates/actions/workflows/test.yml/badge.svg)](https://github.com/dowdje/agent-gates/actions/workflows/test.yml)

Small, working versions of the controls I put around coding agents. They come from shipping an AI coaching app and from running a lab of agents that build small products. Each one started as a mistake that got through once, and each became a program with a test instead of another line in a prompt. Here they are extracted and generalised: plain Node 20 or later, no dependencies, one folder per pattern. The rule behind all of them: mechanics become programs, and the creative work stays free.

Written up on my page: https://dubdai.com/jacob/

Run every test from the root:

```
node --test
```

## guard/

**What went wrong.** In my lab, ten cost lines an agent wrote by hand were invalid. The cost ledger is now written only by the program that spends, and a hook refuses any hand edit. The same hook keeps git commits and pushes behind the owner's written approval, and sends paid generation through one runner that holds the spending cap.

`guard.mjs` is a Claude Code PreToolUse hook. It reads the tool call as JSON on standard input, checks it against `rules.json`, and exits 2 with a message when a rule fires (Claude Code shows the message to the model and the call does not run). A rule names the tools, the input field, one or more regular expressions that must all match, the message, and optionally `unless_file`: a file, relative to the project, that lets the call through while it exists and holds text. The shipped rules use example names (`tools/run_paid.mjs`, `api.paid-model.example`, `.approvals/commit-ok`); change them to yours. It fails closed: unreadable rules or input block the call.

Install by adding this to `.claude/settings.json` (also in `guard/settings.example.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Edit|Write|NotebookEdit",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR\"/agent-gates/guard/guard.mjs \"$CLAUDE_PROJECT_DIR\"/agent-gates/guard/rules.json"
          }
        ]
      }
    ]
  }
}
```

Try it: `echo '{"tool_name":"Bash","tool_input":{"command":"git push"}}' | node guard/guard.mjs`

Test: `node --test guard/`

## verify-gate/

**What went wrong.** A well written report from a dispatched agent is persuasive, and nothing made skipping the check visible. So a dispatched run cannot be closed as done without evidence that something was re-run, and the verdict (trusted, corrected, rejected, unverified) belongs to the orchestrator, never the worker.

```
$ node verify-gate/finish.mjs finish r0006 --status done --verdict trusted
finish: --verify is required. A worker's own green is not evidence.
```

`--verify` takes an evidence file: either JSON with `rerun` (a sentence on what was re-run), `command` and `exit_code`, or the text output of a test run. A missing file, a non-zero exit, a `not ok` line, a `# fail` count above zero, or no passing tests at all is refused. `--log runs.jsonl` appends the closed run.

Test: `node --test verify-gate/`

## promises/

**What went wrong.** An agent starts every session blank, so a promise held only in a session's memory (read the numbers on a date, follow up next week) has nothing keeping it. In my lab every promise an agent makes is a row with a due time that a program checks.

```
node promises/promises.mjs --file promises.jsonl add '{"id":"read-batch-2","kind":"reading","what":"Read the batch 2 numbers at 48 hours","carrier":"session","source":"plan for batch 2","due":"2026-12-01T12:00:00Z"}'
node promises/promises.mjs --file promises.jsonl overdue
node promises/promises.mjs --file promises.jsonl close read-batch-2 readings/batch-2.json
```

Every field is required and each missing one is named. The same id twice is refused. A close needs proof of where the result is, and a close after the due time is recorded as late. The file is append only. `overdue` exits 1 while anything is overdue, so a scheduled job can fail on it.

Test: `node --test promises/`

## blind-panel/

**What went wrong.** A judge, model or human, will put a score on anything. If it cannot pick out items known to be model-made, its verdict on yours says nothing. So finished work is set blind beside real work from the market and a control group of model-made items, and a judge's answers count only if it separates the control.

```
node blind-panel/blind.mjs pack blind-panel/fixtures/items.json out/ 7
node blind-panel/blind.mjs score blind-panel/fixtures/key.json blind-panel/fixtures/answers.json 20
```

`pack` shuffles the items with a seed and writes `pack.json` (numbers and files only, for the judges) and `key.json` (what each number is, kept private). Each judge scores every item 0 to 100 for how likely it is model-made. `score` voids any judge whose control median is less than the threshold above its real-item median, then reports each candidate against each counted judge's real median: at or under it passes. It also prints each judge's agreement with the known answers: over every pair of a control item and a real one, the share where the judge scored the control higher (the same number as ROC AUC). The fixture has one judge that cannot tell and is voided.

Test: `node --test blind-panel/`

## paired-eval/

**What went wrong.** A change to how a coaching agent spoke passed at 24 paired comparisons, then failed its confirmation at 48. It was rolled back the same day. Every change since has its pass line written before the run, and a confirmation at twice the size.

```
$ node paired-eval/paired.mjs paired-eval/fixtures/plan.json paired-eval/fixtures/rolled-back.json
rolled-back: passed at 24 (17 of 24 decided pairs to B, 70.8% against a line of 60.0%), failed confirmation at 48 (26 of 48 decided pairs to B, 54.2% against a line of 60.0%)
```

The plan holds the pass line (the share of decided pairs the new version must win; ties count for neither) and the first run's size, with the time it was written. A plan written after the first run started is refused, as is a confirmation smaller than twice the first run. The result is `pass`, `fail`, `rolled-back`, or `pending` when a first pass is still waiting for its confirmation. The fixture numbers are made up to mirror the real case; only the 24 and 48 are from it.

Test: `node --test paired-eval/`

## License

MIT. See `LICENSE`.
