# Custom sounds

Drop `.mp3`, `.ogg` or `.wav` files in this folder and list them in `sounds.json`:

```json
{
  "cannon": "my-cannon.mp3",
  "voice_scream": ["scream1.wav", "scream2.wav"]
}
```

Any name listed here replaces the built-in synthesized sound. When a name has several files, one is picked at random each time.

| Group | Sound names |
|---|---|
| Arena | `cannon`, `thud` (countdown), `siren` (start), `gong` (nightfall), `bell` (feast), `chime` (sponsor gift), `hiss` (toxic fog) |
| Voices | `voice_grunt`, `voice_pain`, `voice_scream`. Add `_low` or `_high` (e.g. `voice_pain_low`) for separate deep and high voices. |
| Mutts & animals | `howl`, `bark`, `growl`, `bite`, `caw` (isolation warning crows), `deer`, `boar` |
| Combat | `swing`, `heavySwing`, `hit`, `slashHit`, `clang` (block), `parry`, `bow`, `throw`, `thunk`, `grab`, `roll`, `chop` (tree), `break`, `armor` |
| Movement & world | `step`, `splash`, `dunk`, `gasp`, `climb`, `ignite`, `crate`, `crackle` |
| Items | `pickup`, `eat`, `drink`, `bandage`, `click` |
| Music | `menu_music` (loops on the main menu) |
