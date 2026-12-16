# Game design

- **Title:** Echo Thief
- **One-line pitch:** Rob a vault in time loops. Every run you rewind becomes an echo that replays your moves, holding plates and doors open for the next you.
- **Core mechanic (the one verb):** step (or wait) on a grid, then REWIND to turn the run into an echo.
- **Loop:** a vault is one screen. Each loop has a turn limit; every echo replays its recorded inputs turn for turn beside you. Record 1 or 2 echoes, then make the final run to the jewel. 15 vaults (the last three need three echoes), 20 to 90 seconds each; a vault is a 1 to 3 minute puzzle.
- **Rules:** plates (a, b) open matching doors while anybody stands on them and slam matching striped shutters. A door never closes on someone standing in it. Everyone moves at once, against the doors as they were at the start of the turn. Bodies pass through each other.
- **Win / lose / score:** reach the jewel before the turns run out. Out of turns: rewind (if echoes are left) or retry. Stars per vault: 1 cracked, 2 with par echoes, 3 with par echoes and in par turns (par comes from the exact solver). Progress and stars are saved.
- **Controls:** arrows/WASD move, Space waits, R rewind, Z undo, Backspace retry the loop. The case-file panel has the same buttons.
- **Screen:** top bar (case number, vault name, total stars). The board canvas (crisp, full resolution). The case-file side panel: turn clock, the echo timeline, controls, the vault tip. Modals: title, vault select, vault cracked.
- **Art style:** ink-noir paper cut. Cream paper floor, black ink cut-out walls with long cast shadows, one accent red (jewel, plates, scarf, echoes). Plates and gates pair by a cut-out symbol (circle, triangle) since there is only one accent color. Everything is drawn in code at full resolution; no pixel art (z, 2026-12-16: each game gets its own style).
- **Fonts:** Bebas Neue (headings), Special Elite (typewriter body).
- **Juice:** bodies glide between cells, dust puffs, bump shakes, doors slide, plates sink, echoes leave red after-images, rewind wipe, jewel burst and a red stamp on win.
- **Sound:** all synthesized in `audio.js`: footsteps (ghostly for echoes), plates, gates, tape rewind, a vibraphone win, and a generative noir jazz loop that tightens as the clock runs down.
- **Out of scope:** guards, level editor, more than 3 plate symbols.
- **Playtest bot:** solves each vault with the exact solver (`solver.js`), records each echo's plan as a loop, rewinds, then plays the thief's plan. Checks: rules, every vault solvable at par, no vault solvable with fewer echoes, the bot cracks every vault with 3 stars, an idle player cracks none.
