import assert from 'node:assert/strict';
import { it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compileLocalizationPack } from '../src/services/localizationCompiler.js';

it('rebuilds version-bound packs on source changes, reuses valid packs, and never silently uses a failed export', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2ai-pack-'));
  const write = (name: string, text: string) => {
    const target = path.join(root, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, text);
  };
  const pob = 'thirdparty/PathOfBuilding-PoE2/src/';
  const dictionary = 'thirdparty/PoeCharm2/Data/Translate/zh-rTW/statDescriptions.csv';
  try {
    for (const file of [
      'engine/export_localization.lua', 'engine/localized_describer.lua',
      'server/src/services/localizationCompiler.ts', 'server/src/services/descriptorTemplates.ts',
      'server/src/services/translator.ts', 'server/src/services/translationIndex.ts',
      'server/src/services/numericTranslationVariants.ts', 'shared/localization.ts',
      pob + 'Data/StatDescriptions/stat_descriptions.lua', pob + 'Data/StatLookups.lua', pob + 'Data/ModScalability.lua',
      pob + 'Modules/StatDescriber.lua', pob + 'Modules/ItemTools.lua',
    ]) write(file, 'fixture');
    write(dictionary, '"+{0} to maximum Life","生命+{0}"\n');
    const catalogue = { scopes: [{ module: 'Data/StatDescriptions/stat_descriptions', descriptors: [{
      index: 1, stats: ['base_maximum_life'], branches: [{ text: '{0:+d} to maximum Life', limit: [['#', '#']] }],
    }] }], trees: [], itemSchemas: {}, terms: [] };
    // Isolate compiler/cache behavior from the Lua interpreter (tested separately).
    write('scripts/run_headless.sh', `#!/bin/sh\nprintf '%s' '${JSON.stringify(catalogue)}' > "$3"\n`);
    fs.chmodSync(path.join(root, 'scripts/run_headless.sh'), 0o755);
    const first = compileLocalizationPack(root)!;
    assert.equal(first.cached, false);
    assert.equal(first.pack.scopes['Data/StatDescriptions/stat_descriptions']['1'].branches['1'].text, '生命{0:+d}');
    assert.equal(compileLocalizationPack(root)!.cached, true);
    write(dictionary, '"+{0} to maximum Life","最大生命+{0}"\n');
    const updated = compileLocalizationPack(root)!;
    assert.equal(updated.cached, false);
    assert.notEqual(updated.pack.inputHash, first.pack.inputHash);
    write(pob + 'Modules/StatDescriber.lua', 'different upstream formatter');
    const formatterUpdate = compileLocalizationPack(root)!;
    assert.equal(formatterUpdate.cached, false);
    assert.equal(formatterUpdate.pack.formatterSource, 'different upstream formatter');
    fs.writeFileSync(formatterUpdate.path, '{broken');
    const recovered = compileLocalizationPack(root)!;
    assert.equal(recovered.cached, false);
    const lastValid = fs.readFileSync(recovered.path, 'utf8');
    write('scripts/run_headless.sh', '#!/bin/sh\nexit 1\n');
    write(pob + 'Modules/StatDescriber.lua', 'force rebuild');
    assert.throws(() => compileLocalizationPack(root), /schema export failed/);
    assert.equal(fs.readFileSync(recovered.path, 'utf8'), lastValid, 'failed compilation cannot replace a working artifact');
    fs.unlinkSync(path.join(root, dictionary));
    assert.equal(compileLocalizationPack(root), undefined, 'missing source dictionaries cannot silently use an old pack');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
