# Traditional Chinese localization

## Display contract

- Keep engine XML, original names/IDs, raw stats and original text unchanged for calculations/import/export.
- Display the zh-rTW rendering where available; otherwise preserve the original. Do not duplicate the same field in both languages or put translation errors into tooltips.
- `shared/localization.ts` provides text/line fallback for legacy fields. A compiled rendering is a complete block and may have a different line count from the English text; do not zip those arrays by position.
- Per the later skills-page requirement, **gem detail popovers are Chinese-only**: English-only description/stat lines without a Chinese rendering are omitted from this view, not erased from the API or engine. Names still fall back to their original identifier when untranslated. `shared/gemPresentation.ts` applies this view-specific policy; equipment/tree retain the normal original-text fallback.
- External poe2db caches are not a verified locale source for canonical stat descriptions.

## Current paths

| Data | Primary path | Compatibility path |
| --- | --- | --- |
| Gem stat effects | Scope + stat IDs/raw values → original PoB branch/formatting interpreter, with bound zh-rTW templates | Unchanged English output can use the legacy text matcher |
| Item modifiers | Bind original modifier to a compiled **PoB ModScalability schema**; render with the values produced by the original `itemLib` formatter | Arbitrary imported/unmapped text retains text matching |
| Passive tree | Offline compilation keyed by tree version + node ID, guarded by original name/stats | Text lookup if no compatible catalogue record |
| Names/paragraph descriptions | Existing domain dictionaries (also compiled for engine named lookups) | Original text when unavailable |

This is not a claim that every imported item supplies original game stat IDs. Most item records are already textual. The item adapter deliberately does **not** invent IDs or inverse-calculate raw values. It uses the real scalability schema as a binding/validation bridge. In particular, never feed Chinese text into `itemLib.applyRange`: its scalability and antonym logic is English-dependent.

## Offline compilation

`server/src/services/localizationCompiler.ts` exports the pinned PoB schema through `engine/export_localization.lua`, then binds templates symbolically with `DescriptorTemplateIndex`. It does not use arbitrary numeric probe values to establish argument correspondence.

- Literal numbers stay literal; placeholder identity, ordering, repeated arguments and supported signed formats are checked.
- Explicit templates outrank normalized aliases and inferred concrete examples.
- Concrete-example inference may only bind to an **existing upstream descriptor/schema** in the primary path. It cannot invent the attribute, parameter position, branch condition or conversion rule.
- Invalid/ambiguous candidates remain untranslated. Dictionary semantic correctness is not automatically guaranteed.
- A SHA-256 fingerprint covers descriptors, tree catalogues, lookup/scalability data, both relevant PoB formatters, CSVs and compiler/adapter code.
- Output is atomically replaced at ignored `data/localization/zh-rTW.json`. `report.json` lists unbound descriptor branches.

The backend checks/rebuilds the pack before starting its worker. Missing dictionaries permit English/text fallback; failed schema export is reported instead of silently claiming successful compilation. `npm run compile:i18n` can also generate/check the pack explicitly. After data updates, restart the backend to load the new worker snapshot.

## Runtime isolation

`engine/localized_describer.lua` loads a separate instance of the **unchanged upstream StatDescriber** with a presentation-only environment. It supplies descriptor tables with only `.text` replaced. Original limits, quality selection, unit conversions, named lookups and number/range formatting remain PoB's responsibility.

- Global `data.describeStats`, stat lookup tables, item calculation tables and main tree are never replaced or mutated.
- Nested values and named lookup tables must be deep-copied. In PoB, `copyTable(table, true)` is **shallow** (`true` means `noRecurse`); it must not be used at this isolation boundary.
- Bindings validate stat IDs and the original branch record before substitution. Changed records fall back to English.
- An incompatible upstream formatter disables the relevant pack path.
- Actual selected descriptor identities and whether they were translated are recorded for audits, after PoB has selected its branch.

## API and UI

Gem `statSections` retain English `lines` and compatibility `linesCn`. The authoritative `displayLines` contains the complete primary rendering plus any permitted fallback. Sections include `scope`, raw `stats`, actual `descriptors` and `packId` for diagnostics. The skills tooltip/copy action consumes `displayLines` as a block, not as index-aligned substitutions.

Item `modifierDetails` preserve logical modifier boundaries, unformatted source, formatted source, Bonded flag, source type, schema identity and translation provenance. The backend composes the localized category label with the translated body; legacy `*ModsCn` arrays remain available to existing views.

Bonded is a real conditional Rune/Idol mechanic, not decoration. `conditionMet` follows PoB's evaluated item unlock state for equipped non-swap slots. Pool/unevaluated swap items omit that assertion. The equipped-item view dims a Bonded effect and labels its unmet condition; translation never enables the effect. Idol-only unlocks exclude the granting Idol and do not unlock Runes.

PoB fractional stat orders join only adjacent continuation lines within the same group/category/source/disabled state. Unrelated sentences are not joined by English-word heuristics. The source-backed `Bonded:` → `羈絆:` glossary remains a terminology choice, not a claim to have an official standalone heading in the supplied CSV.

## Verification

```sh
npm run typecheck
npm test
npm run test:localization
./scripts/run_headless.sh engine/test_worker.lua
npm run build
# With the local backend running on port 3001:
npm run audit:i18n
```

Tests include:

- symbolic template/argument binding, literals, signs, ambiguity and unsupported syntax;
- real PoB branches for `additional_infusion_gain_chance_%` at 0, 1, 12, 99, 100 and 150;
- real per-minute conversion, signed and ranged values, unchanged raw values/global tables;
- stale descriptor and formatter guards;
- item formatting/scaling through its original English schema, not Chinese recomputation;
- source→engine→API fixtures for complete Rune/Bonded modifiers;
- localization enabled vs disabled: identical calculated build stats;
- native Bonded locked/unlocked/relocked and Idol-only exceptions;
- compiled UI blocks with different English/Chinese line counts, plus fallback preservation.

The corpus round-trip test remains useful for matcher mechanics, but is not proof of full in-game coverage. The local audit separately counts descriptor/schema/catalogue use and compatibility fields. Zero wiring mismatches does not certify upstream translation semantics. Reports can include personal build content and must stay under ignored `data/`.

## Background

[localization-review.md](localization-review.md) records the investigation that motivated this migration. The old final-text matcher remains deliberately available for unstructured/missing data; it is no longer the sole primary rendering path.
