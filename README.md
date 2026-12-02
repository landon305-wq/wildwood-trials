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
- **Two arenas, picked at random each match:** the Wildwood forest with its golden Cornucopia, or the Sunken Sands: dunes, sandstone mesas, a ruined stepped temple, and an oasis where the Cornucopia is an old ship you have to swim out to.
- **Combat feel:** hit-stop and camera shake on contact, 3-hit combos with animation canceling and buffered input, sprint lunges, finishing blows on downed tributes, lock-on targeting (L / middle mouse); attack sounds only play when a hit lands.
- **From the books and films:** the fallen projected in the night sky with an anthem, mud camouflage at riverbanks, and stinger nests in the trees that you can drop on enemies (dive into water to escape the swarm).
- **Combat:** quick attacks with several variations per weapon, hold-to-charge power attacks that break guards, blocking with timed parries that stagger the attacker, dodge rolls with i-frames, grabs that throw enemies to the ground, hold-to-aim weapon throws, and flinch/knockdown reactions.
- **Audio-first:** almost no on-screen text during matches (you can turn it on in Settings). Events are heard instead: crows, howls, barking mutts, feast bells, cannons.
- **Body armor:** leather armor, scale mail and iron helmets that show on your character and wear down as they absorb hits.
- **Voices:** tributes grunt, cry out when hit, and scream when badly hurt. Everyone nearby can hear it, and bots come to investigate.
- **All loot starts at the Cornucopia;** there are no supply crates in the woods. Tributes start on an arc of plates facing its mouth, and every match has a feast marked by a pillar of golden light. Food, water, medicine and ammo are picked up automatically; weapons and armor use E.
- **Training Center:** a 2-minute session on straw dummies and archery targets; your 1–12 score sets your strength (damage) in every game.
- **Tracking kit:** one per match inside the Cornucopia; its holder sees other tributes' footprints and gets a minimap ping on the nearest one.
- **Victory ceremony:** the victor is crowned on a separate stage with columns, banners, a cheering crowd, spotlights and fireworks.
- **Living world:** butterflies, fireflies, circling birds, drifting leaves, contact shadows and idle animations.
- **Private lobbies:** host a game, share the 5-letter code, and friends join peer-to-peer (WebRTC via PeerJS). If someone disconnects, a bot takes over their tribute.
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
