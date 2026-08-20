# Ebbinghaus Review Planner

Deterministic spaced-repetition skill for English vocabulary learning.

## Actions

- `plan` — build today's study queue (due words first, then new words up to daily limit)
- `submit` — update learning_record and session after one answer
- `stats` — coverage, accuracy, due count, stage distribution, hard words
- `wrong` — ranked wrong/forgotten words

## Rules

- Intervals: 1, 2, 4, 7, 15, 30 days; stage 7 means graduated
- Due words always before new words
- If due count ≥ daily limit, do not add new words
- Correct → advance stage (unless already settled today or wrong-then-correct same day)
- Wrong → schedule next-day review; requeue after ~3 items in the same session (max 2 requeues per word per session)
- Business date comes from the caller (`today`); never use system clock as business date
- Pure function: no file, DB, network, ima, or model access
- Returns full updated `learning_record` / `session` for the product layer to persist
