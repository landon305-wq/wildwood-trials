# Wildwood Trials

A third-person survival arena game that runs in the browser. 24 tributes (players or bots) start around a golden Cornucopia in a large forest. The last one alive wins.

**Play:** open `index.html` through any static web server, or the GitHub Pages link for this repo.

## Features
- **1 km² lush forest map:** rivers, five lakes, mountains, ~7,000 trees, berry bushes, rocks, ferns, mushrooms, wind-blown grass, and a day/night cycle.
- **24 tributes.** Bots fill every empty spot. They loot the bloodbath or flee, hunt, forage, drink, heal, kite with bows, block, and run from the fire.
- **Survival systems:** health, stamina, hunger and thirst, plus injuries: bleeding, infection, broken legs, arm wounds, concussion, poison and burns.
- **16 melee and ranged weapons** (no guns): knife, throwing knives, machete, longsword, sickle, hatchet, battle axe, spear, trident, spiked mace, club, hunting bow, longbow, crossbow, slingshot, blowgun. Head hits, backstabs, blocking, and throwable weapons. Arrows can be recovered.
- **Shrinking safe zone:** a glowing wall closes in six times, moving each time. Outside it, mutts hunt you, even up a tree: diving crow flocks, wolves that leap at climbers, unkillable poison wisps and big pale hunters. The longer you stay out, the faster they come.
- **Mutts only hunt outside the safe zone** and retreat the moment you step back in.
- **(Retired) isolation herders.** Stray too far from every other tribute *and* the Cornucopia and crows start cawing around you. Then a **herder mutt** hunts you down, driving you back toward them. You can kill it, but it's risky. Mutt packs, toxic fog, a feast at the Cornucopia, and sponsor parachute drops also push players together.
- **Hunting & camping:** rabbits, deer and boars (which fight back). Butcher kills for meat and cook it at a campfire you build.
- **Sleep & tree climbing:** a Rest stat that you restore by sleeping. Climb trees to perch out of reach of mutts and shoot from above. Others can climb up after you or chop and shake the trunk until you fall.
- **Water combat:** fight while swimming (no bows or blocking), dive under to dodge arrows while watching your Breath, and grab swimmers to hold them under.
- **Custom sounds:** drop audio files into `sounds/` and list them in `sounds/sounds.json` to replace any built-in sound.
- **Three arenas, random or chosen in a private lobby:** the Wildwood forest with its golden Cornucopia; the Sunken Sands: dunes, sandstone mesas, a ruined stepped temple, and an oasis where the Cornucopia is an old ship you have to swim out to; and **The Hollow**, the forest gone wrong: endless night under a blood moon, dead trees, graveyards, candle shrines, a tarnished black horn ringed by red braziers, and things in the dark: watchers in the fog, eyes that blink and vanish, footsteps behind you, red lightning, and something that runs at you.
- **Combat feel:** hit-stop and camera shake on contact, 3-hit combos with animation canceling and buffered input, sprint lunges, finishing blows on downed tributes, lock-on targeting (L / middle mouse); attack sounds only play when a hit lands.
- **From the books and films:** the fallen projected in the night sky with an anthem, and stinger nests in the trees that you can drop on enemies (dive into water to escape the swarm).
- **Combat:** quick attacks with several variations per weapon, hold-to-charge power attacks that break guards, blocking with timed parries that stagger the attacker, dodge rolls with i-frames, grabs that throw enemies to the ground, hold-to-aim weapon throws, and flinch/knockdown reactions.
- **Audio-first:** almost no on-screen text during matches (you can turn it on in Settings). Events are heard instead: crows, howls, barking mutts, feast bells, cannons.
- **Body armor:** leather armor, scale mail and iron helmets that show on your character and wear down as they absorb hits.
- **Shields:** wooden and iron shields worn on the left arm with any one-handed weapon. Block to raise it: it stops nearly all of a hit, survives power attacks and catches arrows from the front. Block + click to shield-bash. Shields splinter with use and hang on your back with two-handers and bows.
- **Weapon animation:** wind-up, fast strike and follow-through with hips leading the shoulders, a wrist snap through each cut, and a motion trail on the blade during the strike.
- **Voices:** tributes grunt, cry out when hit, and scream when badly hurt. Everyone nearby can hear it, and bots come to investigate.
- **All loot starts at the Cornucopia;** the best weapons and shields stand on weapon racks around the horn, and sealed supply crates hold more (pry them open with E). There are no crates in the woods. Tributes start on an arc of plates facing its mouth, and every match has a feast marked by a pillar of golden light. Food, water, medicine and ammo are picked up automatically; weapons and armor use E.
- **Training Center:** a 2-minute session on straw dummies and archery targets; your 1–12 score sets your strength (damage) in every game.
- **Tracking kit:** one per match inside the Cornucopia; its holder sees other tributes' footprints and gets a minimap ping on the nearest one.
- **Victory ceremony:** the victor is crowned on a separate stage with columns, banners, a cheering crowd, spotlights and fireworks.
- **Living world:** butterflies, fireflies, circling birds, drifting leaves, contact shadows and idle animations.
- **Quick Match and private lobbies:** Quick Match drops you into an open public lobby (or opens one) that starts after a short countdown, with bots filling the rest. Private lobbies: share the 5-letter code and pick the map. Peer-to-peer over WebRTC (PeerJS). If someone disconnects, a bot takes over their tribute.
- **Phones and tablets:** play in landscape with a floating joystick, drag-to-look and on-screen buttons; the computer controls are unchanged.
- **Procedural soundtrack and sound effects,** synthesized live with the Web Audio API.

## Controls
WASD move · Shift sprint · Space jump · C crouch · Alt dodge roll · V grab · Mouse look · LMB attack (hold = power)/draw · RMB block, parry or aim · 1–5 weapons · hold R aim throw · E interact · T climb · Z sleep · B campfire · Q heal · F eat · G drink · X drop · Tab backpack · M map · Enter chat · Esc pause

## Tech
Plain ES modules plus [three.js](https://threejs.org) r160 and [PeerJS](https://peerjs.com), loaded from CDNs. No build step. All models are built procedurally. A future step is to replace them with Blender-made glTF assets (export as `.glb` and load them with `GLTFLoader`).

| File | Purpose |
|---|---|
| `js/world.js` | Terrain, water, sky, instanced forest with LOD, grass shader, Cornucopia, fire ring |
| `js/character.js` | Skinned humanoid, mutt and rabbit models with procedural animation |
| `js/weapons.js` | Weapon stats, loot tables, weapon and item models |
| `js/game.js` | Simulation, combat, survival, bots, events, networking |
| `js/hud.js` | HUD, minimap, compass, inventory |
| `js/audio.js` | Procedural music and sound effects |
| `js/net.js` | Private lobbies over WebRTC |

## Credits
Real sound recordings (crows, bow, sword swoosh, punch, splash, church bell, fire, dogs, deer) from [BigSoundBank](https://bigsoundbank.com), CC0 public domain.

### Sound credits (OpenGameArt.org, CC0)
- Swishes Sound Pack by artisticdude — weapon swings: https://opengameart.org/content/swishes-sound-pack
- 10 Impact/Shield Blocks by StarNinjas — wooden shields: https://opengameart.org/content/10-impactshield-blocks
- Metal Impact Sounds by BMacZero — iron shields: https://opengameart.org/content/metal-impact-sounds
- open chest SFX by Oiboo — supply crates: https://opengameart.org/content/open-chest-sfx
- Loopable Dungeon Ambience by JaggedStone — The Hollow: https://opengameart.org/content/loopable-dungeon-ambience
- Tree Creaking by AntumDeluge: https://opengameart.org/content/tree-creaking
- Ghost breath by qubodup: https://opengameart.org/content/ghost-breath
- Ghost Monster Voice Moaning & Growling by qubodup: https://opengameart.org/content/ghost-monster-voice-moaning-growling
- Heartbeat sounds by bart: https://opengameart.org/content/heartbeat-sounds
- Horror SFX by TinyWorlds — jump scares: https://opengameart.org/content/horror-sfx
- Cannon fire by Thimras: https://opengameart.org/content/cannon-fire
- Muffled Distant Explosion by NenadSimic: https://opengameart.org/content/muffled-distant-explosion
- 5 Hit Sounds + Dying by TinyWorlds — voices: https://opengameart.org/content/5-hit-sounds-dying
- Hurt / Death sound effect for character by Badre-Eddine: https://opengameart.org/content/hurt-death-sound-effect-for-character
- Male Grunt/Yelling sounds by HaelDB (used under CC0): https://opengameart.org/content/male-gruntyelling-sounds
- Female Hurt Grunts & Groans by Nocturnal_Vanguard: https://opengameart.org/content/female-hurt-grunts-groans
- Female high-pitched scream SFX by WuxiaScrub: https://opengameart.org/content/female-high-pitched-scream-sfx
- Horror scream1 by Vinrax: https://opengameart.org/content/horror-scream1
