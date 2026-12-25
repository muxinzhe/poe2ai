# Localization review: Bonded and string-based translation

Historical investigation before the descriptor/schema migration. For the current implementation and remaining compatibility boundaries, see [localization.md](localization.md).

Scope: investigation of the checked-out sources; no production behavior changes in this review, no poe2db scraping. PoB revision inspected: `cce19dd` (commit timestamp 2026-12-24). Translation snapshot: PoeCharm2 `2e6bdc4` (commit timestamp 2026-11-25). Commit dates identify snapshots, not guaranteed game-version compatibility.

## 1. What Bonded actually means

Bonded is a semantic category of conditional Rune/Idol modifiers, not arbitrary decorative text invented by the UI.

Evidence in the current upstream checkout:

- `thirdparty/PathOfBuilding-PoE2/src/Data/KeywordPopups.lua`, entry `ShamanOnlyMods`: titled **Bonded Modifiers**; describes modifiers on Runes/Idols available to players with the Shaman's **Wisdom of the Maji** Ascendancy notable.
- `src/TreeData/1_0/tree.lua`, node **42253**: `ascendancyName="Shaman"`, `name="Wisdom of the Maji"`, `stringId="AscendancyDruid2Notable8"`; effect is `Gain the benefits of Bonded modifiers on Runes and Idols`.
- `src/Data/ModRunes.lua`: normal modifiers and `bonded` modifiers are separate data. Some Idols unlock Bonded modifiers on **other** Idols in the same item.
- `src/Classes/Item.lua`, `GetActiveModListForSlotNum`: adds eligible Bonded modifiers only when the global unlock is active, or when the item has an Idol-specific unlock. The latter excludes the Idol granting the unlock.
- `src/Modules/ModParser.lua` and `CalcSetup.lua`: implement `CanUseBonded` and `SocketedIdolsUseBondedModifiers` and pass the unlock state into item calculations.

`Item.lua` really does construct the displayed text with `"Bonded: " .. line`, but it simultaneously retains `modLine.bonded=true`. Therefore “PoB prepends the label” and “this is a real game mechanic” are both true. Removing/forgetting its semantic condition would be incorrect. The wording “just an added prefix” was misleading.

This establishes its meaning in the pinned game-data snapshot. It does not establish the original release/season or an official Chinese standalone heading. The current local `羈絆` label is a glossary choice backed by a translated sentence in the CSV; the CSV also contains another Bonded-related sentence using `命定`. That is terminology evidence, not proof of the official tooltip heading.

## 2. Structural information we currently lose

The app exports most item modifiers as strings. Although extraction now merges PoB continuation orders, it does not expose the Bonded category, source Rune/Idol, activation state or activation reason as first-class UI data. The page cannot reliably distinguish an available conditional effect from a currently active effect just from a translated line.

Gem extraction has stat IDs/values and a description scope before rendering. Upstream `StatDescriber` then selects a descriptor, applies numeric transforms and produces English text. Our translator receives mostly the resulting strings rather than the descriptor identity and argument bindings.

Consequently the pipeline is currently:

`structured game/PoB data -> formatted English -> infer structure again -> Chinese`

Formatting cleanup fixes some losses, but cannot recover all context reliably.

## 3. A concrete example of the better source of truth

In `src/Data/StatDescriptions/stat_descriptions.lua`, descriptor `[4523]` has the stable stat name:

`additional_infusion_gain_chance_%`

It explicitly defines:

- value **1..99**: `{0}% chance when collecting an Elemental Infusion to gain an\nadditional Elemental Infusion of the same type`;
- value **100 or higher**: `When collecting an Elemental Infusion, gain an additional Elemental Infusion of the same type`.

This schema supplies the parameter, line boundary and branch condition. They should not be inferred from two rendered examples if the schema is available. The existing 5%/10% inference fixes the reported case, but is a compatibility heuristic, not a proof that every inferred template is valid for every value/context.

`src/Modules/StatDescriber.lua` also contains limits, negation, scaling/unit conversions and named lookup formatting. A future localization renderer must reuse those semantics rather than apply numeric conversion twice or choose a different branch.

## 4. What data is and is not available locally

- PoB contains English stat descriptors with IDs, limits and formatting rules.
- PoeCharm2's CSVs contain English/Chinese text pairs, including concrete values, fragments and inconsistent entries; they are not a complete zh-rTW schema keyed by game stat ID.
- `src/Export/Scripts/statdesc.lua` explicitly discards named language blocks (`curLang = nil` when encountering `lang ...`). The current exported Lua data is not a hidden ready-to-use Traditional Chinese language pack.
- No original `.csd`/`stat_descriptions.txt` files were found under the current `thirdparty/` tree.

Thus “simply use IDs” is not a finished solution: IDs identify content but do not supply missing Chinese templates. A same-version multilingual game-data source or a verified offline compilation from the available dictionaries is still needed.

## 5. Recommended direction

Keep working behavior stable while moving the primary path away from runtime English guessing:

1. Preserve semantic metadata at the adapter boundary: stat IDs/values/scope where available, logical modifier grouping, source, Bonded flag and activation status. Do not invent missing IDs for arbitrary imported text.
2. Compile a versioned localization pack offline. Bind translation candidates to the actual PoB descriptor/branch and validate argument indices, fixed numbers, units, boundaries and named references. Treat normalization as a way to bind entries during compilation, not as the primary runtime identity.
3. Prefer same-version structured zh-rTW descriptors when a maintainable authorized source is available. No automatic website scraping or bulk requests.
4. Keep text matching as an explicitly lower-confidence fallback for legacy/imported free text and missing mappings. Keep manual terminology, inferred templates and verified descriptor mappings distinguishable in diagnostics.
5. Translate independently from activation. Displaying a Bonded modifier in Chinese must not make it active, hide its condition or imply it contributes to DPS.
6. Migrate incrementally and compare old/new results; do not replace the currently working system wholesale without fixtures.

## 6. Testing correction

The prior corpus test proves individual dictionary rows can round-trip through the matcher. It does not prove actual PoB extraction produces the same input representation. The API audit compares API enrichment with the same matcher, so zero mismatches means “no wiring loss,” not “no translation bugs.”

Acceptance should additionally include independent end-to-end fixtures:

- real upstream item/gem/tree records -> engine extraction -> localized API -> displayed fields;
- Bonded locked/unlocked and Idol-only unlock, without changing calculated contributions;
- complete multiline modifiers and correct grouping across different modifier sources;
- descriptor boundaries (including 99/100 above), signed/ranged values, units and multiple arguments;
- collisions where identical English text belongs to different scopes;
- source-version changes, missing Chinese, and incompatible translations;
- source templates/expected results fixed independently of the matcher being tested.

The screenshot-specific regression is a useful start, but it is not sufficient evidence for general completeness. This review intentionally does not claim that all upstream translations are semantically correct.
