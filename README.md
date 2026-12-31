# PolySki

A low poly downhill ski time trial, in the spirit of PolyTrack. Official, community and custom levels, a ghost of your best time, replays of it ("Watch best run" on the Levels screen, and behind the menu), a skier you can dress, and a track editor with share codes.

## Play

There is nothing to build. Serve the folder with any static server and open it:

```bash
npm start
```

Then go to http://localhost:8080.

## Controls

| Key | On snow | In the air |
| --- | --- | --- |
| Left, right | Tap to carve. After 0.5 s of holding, the skis swing sideways and brake, harder the longer you hold | Roll |
| Up | Walk below 15 km/h, with extra push, even uphill. Push off below about 40 km/h, tuck above it | Tip forward |
| Down | Lean back and dig both poles into the snow ahead, which slows you to a stop. Weaker on ice | Tip back |
| R or T | Start over | |
| C | First or third person, also while paused. In first person the view leans, rolls and falls with the skier | |
| Esc | Pause | |
| 1 | Admins only: on or off the snowmobile | |
| 2 | Admins only: the snowmobile's laser gun, on or off | |
| 3 | Admins only: a missile from the snowmobile | |

"Touch buttons" on the menu puts four buttons on the screen for left, right, down and up. They come on by themselves on phones and tablets, and stay off on computers, until you tick or untick the box yourself. Hold several at once, or slide from one to the next.

WASD does the same as the arrows everywhere, by where the keys are on the keyboard. Effects and music each have a volume, on the menu and on the pause card. "Music on levels" lets the menu music carry on there instead of fading out.

Every arrow leans the skier, on the snow and off it.

In the air the arrows are for lining up the landing: holding one for a second turns you about 60 degrees. Let go and the spin dies down. A full flip takes a very long fall.

On landing it is the height you fall that hurts, not how fast you are going forward. Coming down askew only costs speed, unless you land on your back or head. Running into a rock below about 45 km/h only takes most of your speed. Hard landings, walls, trees and rocks at speed knock you down, which costs speed and a second or two. Hit anything else before you are back on your skis and the run is over. The worst ones, such as a bad landing from a great height, end the run. Even then the clock keeps running, and the body still hits whatever is in its way, checkpoints and the finish included. In the most powerful crashes arms, legs and even the head come off, more of them the harder the hit. It stops almost where it lands, though. The path is solid exactly where it is drawn: it holds you up to the outer edge of the coloured strip, and its sides, underside and walls can be hit from any direction. Each ski is held up by itself, so with one out over the edge you can still steer back, with less grip, and any further out you tip off sideways. Cones only slow you a little, and go flying. Ice gives the skis almost nothing to hold.

Every part of the body has its own hitbox: head, torso, upper and lower arms and legs, and skis. Clip a tree with an arm and it knocks you aside and turns you a little, while the same tree with your head, body or legs takes you down.

A level is finished by touching the finish line, or the posts or crossbar of the finish gate, with any part of the body. Flying past without touching either does not count, but you can go back for it. Checkpoints are not places to restart from. They show how your time and speed compare with your best run, and all of them have to be passed, in order, for the finish to count.

The snowmobile is for admins. It goes where it points, does 0 to 100 km/h in about a second, stops as hard, climbs anything, and backs up when you hold down at a standstill. It grips a good third better than skis, and slews a little in fast bends. Nothing knocks you off it: only leaving the run ends the ride. It mows down cones, rocks, trees and signs, which are gone until you start over, and bears run out of its way. Its laser gun fires about 15 times a second at the middle of the picture, which faces the way the snowmobile does, and destroys whatever is there: the track itself, ramps, gates, poles, signs, everything standing on the run, trees and rocks on the mountain, and bears. Its missiles find their own way to whatever is nearest, either something standing on the run or a whole piece of track, but never the piece you are on. Starting over puts it all back. A run with any time on it is never kept as a best run.

## Skier

The Skier button on the menu changes headgear, jacket style, bib number, scarf, backpack and every colour. Drag the picture to turn it. The choice is kept in the browser.

## Difficulty

Levels carry the signs of a ski hill: green circle, blue square, single black diamond, and double black diamond. Levels graded on the old scale move over by themselves: red became single black, and black became double black.

## Length

Every level gets a length label by itself: very short (under 10 s), short (under 30 s), medium (under 1 min), long (under 2 min), extra long (under 4 min) or marathon. The bot plans and skis the whole level in the background, flat out except where it has to slow down, and its time is the length. It gets five tries. If none of them reach the finish, no length is shown. The official black and double black levels come with a finished run (`src/runs.js`) that is checked first, as finding one takes the bot too long. Changing one of those levels, or the physics, needs a new run.

## Editor

A level is a chain of pieces. New pieces snap onto the end of the selected one, and everything after a change moves with it. Click a piece in the view or the strip to edit it. Levels save in the browser as you work. Share gives a code to send to others.

Cmd+C and Cmd+V (Ctrl on Windows) copy and paste whatever is picked, also into another level. A piece goes in after the selected one, with everything that is on it. Cones, rocks, trees, signs, bears and ramps land where the mouse points, or next to the original if it has not moved.

Turns come with signs: a board at the start with the way round, the speed good skis can hold through it and its slope, and arrows along the outside. They stand clear of the run. "Turn signs" switches them off for one turn, and "On all turns" for the whole level.

Jumps have a board where they begin, with about the least speed to pass it at to reach the other side with nothing held, and the width of the gap. "Jump sign" and "On all jumps" switch those off. A jump that no speed can clear has no board.

"Sides" curves any piece from side to side: raised makes a half-pipe that leads you back to the middle, and lowered makes a ridge that lets you slide off. One piece flows into the next.

The buttons above the strip put things on the track:

- Cone, Rock, Tree and Sign go wherever you click, on every part except the finish, the upside down part of a loop, and the spot where the skier starts. Drag them, nudge them with the arrow keys, or use the sliders.
- A sign shows any message you type, up to 80 letters, and can be turned and resized. Its post is solid. A level can have 40.
- "Test from here" starts at the picked piece, at the start speed set above it (0 to 200 km/h).
- Bear walks a path you set. "Add stops" lets you click the track to lengthen the path, and stops can be dragged. It goes there and back, or round, at the speed you pick, and carries on into the pieces next to its own. It keeps off gaps, loops and the finish. Touch one at any speed and it mauls you, which ends the run. A level can have 20.
- Ramp goes on straights only, and can stand across the joint where one straight meets the next. Its rotation is free: "Jump" points it up the way you ski, "Landing" turns it to slope down. Side tilt leans it over, which throws you into a roll as you leave it. Its back and sides are solid.
- Mogul brush heaps up snow where you press and hold: the longer you hold, the higher it gets, up to about a third of its width. Its Flatten setting takes snow away again.
- Texture brush paints ice, soil or snow where you press and hold, as wide as you set it. Drag beside the track to look around while you paint. The "All ice" and "All soil" boxes of a piece cover all of it at once.
- Skis hold about half as well on soil as on snow, and it drags more and more the longer you are in it. A short patch only costs speed, but after a few seconds you are stuck, on any slope, and can only walk out with the up arrow. It is bumpy to ski on wherever it lies.

Levels made when there were still pieces with rows of cones or rocks load as straights with the same cones and rocks on them.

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
| `src/body.js` | How the skier stands, and the hitbox of each part of the body |
| `src/snowmobile.js` | The admins' snowmobile: its looks, and where it ends up without its rider |
| `src/laser.js` | The snowmobile's laser gun, and what it breaks |
| `src/missiles.js` | The snowmobile's missiles, and what they go for |
| `src/wreckage.js` | What the snowmobile mows down or shoots, flying off |
| `src/boost.js` | Fire, sparks and smoke |
| `src/looks.js` | What the skier can wear |
| `src/wardrobe.js` | The Skier screen's view |
| `src/signs.js` | Signs beside turns and before jumps, and the ones with messages |
| `src/cones.js` | Cones that tumble when hit |
| `src/bears.js` | Bears: looks, walk and attack |
| `src/length.js` | Times levels in the background, and their length labels |
| `src/snowfall.js` | Snow falling around the camera |
| `src/matter.js` | What things are made of: the colours of the bits that fly off them |
| `src/motion.js` | When things on screen slide in. The slides themselves are at the end of `style.css` |
| `src/blur.js` | Speed blur above 70 km/h |
| `src/race.js` | One attempt: camera, effects, ghost, checkpoints |
| `src/effects.js` | Trails that merge where they overlap, lumps of snow, and powder |
| `src/confetti.js` | Confetti for a new personal best |
| `src/replay.js` | Records the keys held on each step, to play a best run back exactly |
| `music/lobby.mp3` | The music on the menus. It has its own volume, and can be set to play on levels as well. `src/sound.js` plays it |
| `src/editor.js` | Track editor |
| `src/community.js` | Community levels that come with the game, as codes. Add one there with its difficulty, maker and length |
| `src/keys.js` | Arrows and WASD |
| `src/bot.js` | Skis runs with the same four keys. Used on the menu and by the tests |
| `src/pilot.js` | Plans the menu skier's run ahead of time, trying other ways past every fall |

```bash
npm test
```

The tests check the handling, and have the bot finish every built-in run without falling.

three.js 0.187.0 (MIT) and the parts of the Firebase SDK 13.5.1 the game uses (Apache 2.0) are included in `vendor/`.
