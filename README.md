# PolySki

A low poly downhill ski time trial, in the spirit of PolyTrack. Official, community and custom levels, a ghost of your best time, replays of it ("Watch best run" on the Levels screen, and behind the menu), and a track editor with share codes.

## Play

There is nothing to build. Serve the folder with any static server and open it:

```bash
npm start
```

Then go to http://localhost:8080.

## Controls

| Key | On snow | In the air (weak) |
| --- | --- | --- |
| Left, right | Tap to carve. After 0.5 s of holding, the skis swing sideways and brake, harder the longer you hold | Roll and turn a little |
| Up | Walk below 5 km/h, with extra push, even uphill. Push off below about 40 km/h, tuck above it | Tip forward |
| Down | Lean back, which slows you | Tip back |
| R | Back to the last checkpoint at a standstill, clock still running. You wait there until you press an arrow. Press R again before moving to start over | |
| T | Restart | |
| C | First or third person | |
| Esc | Pause | |

Every arrow leans the skier, on the snow and off it.

Hard landings, walls and rocks knock you down, which costs speed and a second or two. The worst ones, such as a bad landing from a great height, end the run. Cones only slow you a little, and go flying. Ice gives the skis almost nothing to hold.

## Editor

A level is a chain of pieces. New pieces snap onto the end of the selected one, and everything after a change moves with it. Click a piece in the view or the strip to edit it. "Test from here" starts at the selected piece with some speed. "Place cone" and "Place rock" put one wherever you click on the track. Drag it, nudge it with the arrow keys, or use the sliders. Dragging one out of an automatic row works too. Levels save in the browser as you work. Share gives a code to send to others.

## Code

| File | What it does |
| --- | --- |
| `src/physics.js` | The skier simulation. All handling numbers are in `TUNE` at the top |
| `src/course.js` | Turns pieces into a 3D ribbon and answers "what is under me" |
| `src/pieces.js` | Piece types, their limits, and share codes |
| `src/online.js` | Shared levels, submissions and approvals |
| `src/firebase.js` | The same, stored in Firebase when the game is not on claude.ai |
| `firestore.rules` | Who may read and write there. Paste into the Firebase console |
| `src/admin.js` | Admin sign-in |
| `src/tracks.js` | Built-in runs |
| `src/skier.js` | Skier model, poses and ragdoll |
| `src/cones.js` | Cones that tumble when hit |
| `src/blur.js` | Speed blur above 70 km/h |
| `src/race.js` | One attempt: camera, effects, ghost, checkpoints |
| `src/effects.js` | Trails that merge where they overlap, lumps of snow, and powder |
| `src/confetti.js` | Confetti for a new personal best |
| `src/replay.js` | Records the keys held on each step, to play a best run back exactly |
| `src/editor.js` | Track editor |
| `src/bot.js` | Skis runs with the same four keys. Used on the menu and by the tests |

```bash
npm test
```

The tests check the handling, and have the bot finish every built-in run without falling.

three.js 0.187.0 (MIT) and the parts of the Firebase SDK 13.5.1 the game uses (Apache 2.0) are included in `vendor/`.
