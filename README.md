# Echo Thief

A time-loop heist puzzle for the browser. Rob each vault with your past selves: every run you REWIND becomes a red echo that replays your moves beside you, holding plates and doors open for the next you. 15 vaults, ink-noir paper-cut art, synthesized noir jazz.

- Play locally: `npm run dev`, then open http://127.0.0.1:8080/ (`?all` unlocks every vault, `?vault=9` jumps to one).
- Design and scope: `GAME.md`. Repo rules: `CLAUDE.md`.
- Check everything: `tools/verify.sh` (rules playtest, vault proofs, web build, a bot that clicks through all 15 vaults in Chromium).
- Vault report: `node tools/vaults.mjs` (solver par and proofs for every vault).
- Cover: `node tools/cover.mjs` writes `itch/cover.png` (630x500).

Made from `MiBingy/web-game-template`. Merged PRs ship to https://mibingy.itch.io/echo-theif.
