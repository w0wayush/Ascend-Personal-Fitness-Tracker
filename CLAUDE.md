# ASCEND project instructions for Claude Code

Read [`docs/CLAUDE_CODE_HANDOFF.md`](docs/CLAUDE_CODE_HANDOFF.md) before changing this project. It contains the product goal, personal context, architecture, current behavior, known limitations, and a requested review and implementation plan.

## How to work in this repository

- Treat the current checkout as the source of truth. The user has made edits since earlier versions; inspect the current code and preserve those edits and all existing local data.
- Begin with an in-depth codebase and product review. Follow it with a prioritized, concrete implementation plan, then continue working through the highest-value items. Do not stop after producing a proposal when implementation can proceed safely.
- Keep the application an iPhone-first, always-dark personal app. Check safe areas, keyboard behavior, small screens, long content, landscape, and overflow as work changes.
- Preserve the local-first model. Keep photos and personal records on device. Any online AI request must send only the minimum necessary context, disclose what is sent, and never persist a proposal without explicit user approval.
- Treat health and supplement information as user-entered context, not a basis for diagnosis or prescriptions. Never activate supplements, increase active ingredients, change workout or care plans, or add purchases automatically. Show evidence and ask for explicit approval before applying plan or inventory changes.
- Preserve migration and backup guarantees. Before changing schemas or migration behavior, inspect existing snapshots and migration tests. Make changes idempotent and non-destructive; never replace user-edited or verified products with defaults.
- Never expose, copy into source, print, commit, or place in reports any API key, signing secret, personal record, photo, or backup. `.env.local` is private. If the online provider needs checking, inspect variable names without showing values and keep credentials server-side.
- Do not claim native iPhone behavior is verified from browser emulation. Record what needs a signed Xcode build and a physical iPhone.
- Use existing project tooling and conventions. Run the build and relevant/full tests when requested or when needed to verify a change; report exact results and limitations. Do not blindly overwrite files or reset the working tree.

## First commands

From the repository root, inspect `git status`, `README.md`, `docs/CLAUDE_CODE_HANDOFF.md`, `src/`, `netlify/`, `scripts/`, `tests/`, and `ios/`. Then establish a baseline with `npm test` and `npm run build` before editing. Do not print `.env.local` contents.
