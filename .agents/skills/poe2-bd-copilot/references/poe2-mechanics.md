# PoE2 Mechanics & Upstream Data Lookup Map

Always verify PoE2 mechanics and exact numbers in the local PathOfBuilding-PoE2 submodule rather than relying on memory or PoE1 habits.

## Key Paths in `thirdparty/PathOfBuilding-PoE2/src/`

| Topic | Path |
| --- | --- |
| Active & Support Gems (including Meta / Trigger gems like Cast on Ailment / Critical / Freeze / Shock) | `thirdparty/PathOfBuilding-PoE2/src/Data/Skills/` (`act_int.lua`, `act_dex.lua`, `act_str.lua`, `sup_int.lua`, `sup_dex.lua`, `sup_str.lua`, `other.lua`, `minion.lua`) |
| Gem metadata, tag strings, level/attribute scaling | `thirdparty/PathOfBuilding-PoE2/src/Data/Gems.lua` |
| Unique items (exact mods & roll ranges) | `thirdparty/PathOfBuilding-PoE2/src/Data/Uniques/` |
| Base item types (armour/ES/evasion/weapon bases, implicit mods, level reqs) | `thirdparty/PathOfBuilding-PoE2/src/Data/Bases/` |
| Runes & Soul Cores (including Bonded mods) | `thirdparty/PathOfBuilding-PoE2/src/Data/ModRunes.lua` |
| Passive Tree nodes, notables, keystones, ascendancies | `thirdparty/PathOfBuilding-PoE2/src/TreeData/1_0/tree.lua` |
| Calculation engine (DPS, Crit, Speed, Hit, Ailment, Trigger/Energy, Defences, EHP) | `thirdparty/PathOfBuilding-PoE2/src/Modules/CalcOffence.lua`, `CalcDefence.lua`, `CalcActiveSkill.lua`, `CalcPerform.lua`, `CalcSetup.lua` |
| Traditional Chinese (`zh-rTW`) game terminology | `thirdparty/PoeCharm2/Data/Translate/zh-rTW/` |

## Important PoE2 vs. PoE1 Pitfalls to Always Verify

1. **Support Gem Uniqueness**: Most PoE2 support gems can only be socketed **once per character** (unless a specific class/ascendancy/item overrides it). Never recommend duplicating the same support across multiple skill groups without checking.
2. **Spirit (`精魂`)**: Persistent buffs, heralds, minions, and meta trigger skills (CoA / CoC / Blasphemy) reserve **Spirit**, not Mana. Always check `lab.stats().spiritUnreserved >= 0`.
3. **Weapon Set Passives (`武器組 1 / 2`)**: Weapon-set points (`allocMode = 1` or `2`) are shared budget up to the character's weapon set points cap, and Keystones / Jewel Sockets / Ascendancy nodes cannot be weapon-set-only unless flagged `isOnlyWeaponSet`.
4. **Energy-Based Meta Triggers (e.g. Cast on Ailment / Critical / Shock / Freeze)**:
   - Trigger frequency depends on **Energy gained per ailment/hit** (scaled by monster power, ailment magnitude/chance, meta energy gain modifiers) divided by **Energy threshold** (scaled by the triggered spell's base cast time).
   - Always inspect the meta skill definition in `Data/Skills/` and the build's `lab.calcs().env` before advising on trigger cadence!
5. **Life & Defences**: PoE2's passive tree has far fewer `% maximum Life` nodes than PoE1; survivability relies heavily on flat Life on gear, Energy Shield / Grim Feast / Recharge, Armour / Evasion / Block, capped Elemental + Chaos Resistances, and Stun / Ailment thresholds.
6. **Item Mod Syntax**: PoB2 expects **English** item text inside `lab.importItem(...)`. Check `Data/Uniques/*.lua` or `Data/ModItem.lua` when constructing reference rare items so every mod line parses cleanly without turning red/unrecognized.
