# The ten base fighters

What each of LF2's ten starting fighters is, for drafting write-ups about the project (the user, 2026-11-08: "worthy
to add to the comments/docs so they could be later used when drafting an article or a post"). The profiles are
summarised in our own words from the LF2 Blitz wiki's character pages
([list](https://lf2blitz.fandom.com/wiki/LF2_Characters), pages named "<Fighter> Character", text under CC BY-SA),
which follow the game's original character blurbs.

The move tables put the wiki's move name next to the name the game's data files give it, which is the name the
harness, its logs and the model's menu use (`build/_profiles.json`). Keys: D Defend, A Attack, J Jump, > forward,
^ up, v down. MP is the game's own figure on its 500-point bar, read from the data files; the wiki quotes the old
100-point figures, a fifth of these, and a few of its numbers differ from the data.

## Davis

A young fighter of the Dragon school and the game's lead. He wins up close: very fast punch strings, then a
finishing blow, the dragon punch, that can counter almost anything. His balls are weak and are mostly a distraction.
The wiki's caution is that he over-commits and leaves openings.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A (+A…) | Rapid Shot | ball1 | 40 |
| D v A | Thousand Knuckles | many_punch | 75 |
| D ^ J | Brain Ripper (leap attack) | jumphit | 25 |
| D ^ A | Dragon Fang (dragon punch) | singlong | 225 |

## Woody

Davis's rival, of the Tiger school. A duellist whose teleport feints and well-timed tiger dash make him one of the
best combo fighters; his plain punches are slow.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D ^ A | Heel Cutter | super_punch_Ua | 0 |
| D v A | Breakdance | cleg | 50 |
| D > A | Hot Shot | ball1 | 125 |
| D ^ J / D v J | Teleport, to the enemy / to a friend | teleport_Uj / teleport_Dj | 50 |
| D > J | Tiger Dash | fly_crash | 200 |

## Dennis

The other Dragon descendant: fast, kick-based and balanced, with no real weakness. Single hits are light, so his damage
comes from strings of kicks and a homing ball that keeps pressure on.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A (+A…) | Boom Shot | ball1 | 40 |
| D v A | Leg Storm | many_foot | 75 |
| D ^ A | Tiny Bomb (homing ball) | chase_ball | 100 |
| D > J (+J…) | Wyvern's Claw (whirlwind kick) | c_foot | 75 |

## Freeze

The ice mage. Anything his spells or ice sword touch freezes and can't move, which makes him very strong one on one;
his spells are slower and more indirect than Firen's. Out of MP he is weak.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A | Ice Blast | ball1 | 100 |
| D v J | Summon Sword | Sword | 150 |
| D > J | Icicle (ice column) | Down_punch | 150 |
| D ^ J | AZ Blizzard (whirlwind) | Whirlwind | 300 |

## Firen

The fire mage, nicknamed the Arsonist. His spells hit harder than most and burning enemies set others alight; his
explosion costs him HP as well as MP. Without MP he has little, and the wiki's advice is to grab a weapon.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A (+A…) | Fireball | ball1 | 75 |
| D > J | Blaze (burning run) | burn_run | 75 |
| D v J | Inferno (flame breath) | flame | 150 |
| D ^ J | Explosion | explosion | 300 |

## Louis

An armoured knight and martial artist, good at both combos and charges. The armour takes most of a hit's damage, he
jumps higher than the others, and below 150 of his 500 HP he can throw the armour off and fight as Louis EX.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A | Phoenix Palm | blastpush | 150 |
| D > J | Thunder Kick | 1000foot | 50 |
| D ^ J (+J…) | Phoenix Swing (whirlwind throw) | r-catch | 100 |
| D J A | Armour off (into Louis EX) | transform | 0 |

## Rudolf

A ninja descended from samurai. Very fast, fights from a distance with throwing stars, and relies on tricks:
invisibility, clones, and turning into the fighter he holds. Weak in plain melee.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > J | Shadow Edge (leap slash) | jump_sword | 0 |
| D > A (+A) | Storm of Stars | punch_Fa | 100 |
| D J A, holding a fighter | Transform | transform | 150, charged on the turn's frame (the move's entry shows 0) |
| D ^ J | Hide | disappear | 350 |
| D v J | Double (two clones) | +man | 350 |

## Henry

The archer. Superb at long range and against groups, poor in close combat, and his strongest moves drain MP fast.
His flute lifts everyone around him into the air.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A | Dragon Palm | blastpush | 150 |
| D J A (+A…) | Shotgun Arrow (five arrows) | 5_arrow | 150 |
| D > J | Fatal Arrow (piercing) | super_arrow | 200 |
| D ^ J | Sonata of the Death (flute) | flute | 350 |

## John

The wizard. A weak attacker but the most versatile caster: a homing disk that passes through obstacles, a shield that
reflects balls, and heals for himself or a teammate. Out of MP he has little.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A | Force Shot | DA_action | 75 |
| D > J | Sacred Shield (force field) | force_field | 100 |
| D ^ A | Slicer (homing disk) | biscuit | 250 |
| D ^ J / D v J | Mystic Heal, a teammate / himself | heal_other / heal_self | 350 |

## Deep

A famed swordsman and the strongest pure melee fighter, easy to control and recommended for beginners. He is slower
than most, which his strength makes up for.

| Keys | Wiki name | Data name | MP |
|---|---|---|---|
| D > A (+A…) | Aero Cutter | blast | 75 |
| D v A (+A…) | Champ Strike | jump_sword_Da | 75 |
| D ^ J | Rock Crusher | jump_sword_Uj | 75 |
| D > J | Heaven & Earth (dashing strafe) | dash_sword | 150 |
