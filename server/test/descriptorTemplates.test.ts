import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DescriptorTemplateIndex } from '../src/services/descriptorTemplates.js';

describe('offline descriptor-template binding', () => {
  it('binds symbolic arguments before values are supplied, preserving their order and signed formatter', () => {
    const index = new DescriptorTemplateIndex();
    index.add('Adds {0} to {1} [Chaos|Chaos] Damage', '造成{0}至{1}混沌傷害', 'stats.csv');
    assert.equal(index.bind('Adds {1} to {0} Chaos Damage')?.text, '造成{1}至{0}混沌傷害');
    index.add('+{0} to maximum Life', '最大生命+{0}', 'stats.csv');
    assert.equal(index.bind('{0:+d} to maximum Life')?.text, '最大生命{0:+d}');
  });
  it('retains literal constants and does not bind concrete rolls as general templates', () => {
    const index = new DescriptorTemplateIndex();
    index.add('Gain {0}% for 2 seconds', '持續2秒，獲得{0}%', 'stats.csv');
    assert.equal(index.bind('Gain {0}% for 3 seconds'), undefined);
    index.add('Gain 10 Life', '獲得10生命', 'tree.csv');
    assert.equal(index.bind('Gain {0} Life'), undefined);
  });
  it('rejects mismatched/missing arguments, unknown formatting and conflicting bindings', () => {
    const index = new DescriptorTemplateIndex();
    index.add('Gain {0} Life and {1} Mana', '生命{0}', 'bad.csv');
    assert.equal(index.bind('Gain {0} Life and {1} Mana'), undefined);
    index.add('Gain {0} Life', '生命{1}', 'bad.csv');
    assert.equal(index.bind('Gain {0} Life'), undefined);
    index.add('Repeat {0} and {0}', '重複{0}', 'stats.csv');
    assert.equal(index.bind('Repeat {0} and {1}'), undefined);
    index.add('{0} Life', '生命{0}', 'a.csv');
    index.add('{0} Life', '失去生命{0}', 'b.csv');
    assert.equal(index.bind('{0} Life'), undefined);
    assert.equal(index.bind('{0:+} Life'), undefined);
  });
  it('only uses inferred candidates when no unambiguous explicit template wins', () => {
    const index = new DescriptorTemplateIndex();
    index.add('Gain {0} Life', '獲得{0}生命', 'inferred', -2);
    index.add('Gain {0} Life', '獲得生命{0}', 'statDescriptions.csv');
    assert.deepEqual(index.bind('Gain {0} Life'), {
      text: '獲得生命{0}', source: 'Gain {0} Life', origin: 'statDescriptions.csv',
    });
  });
  it('never invents a numeric formatter or erases meaningful English word boundaries', () => {
    const index = new DescriptorTemplateIndex();
    index.add('{0} Life', '生命+{0}', 'stats.csv');
    assert.equal(index.bind('{0} Life'), undefined);
    assert.equal(index.bind('{0} Life', { formattedArguments: true })?.text, '生命{0}');
    assert.equal(index.bind('+{0} Life')?.text, '生命+{0}');
    assert.equal(index.bind('{0:+d} Life')?.text, '生命{0:+d}');
    assert.equal(index.bind('{0:-d} Life'), undefined);
    index.add('Gain {0} Life', 'Life Regeneration{0}', 'a.csv');
    index.add('Gain {0} Life', 'LifeRegeneration{0}', 'b.csv');
    assert.equal(index.bind('Gain {0} Life'), undefined);
  });
  it('keeps named arguments symbolic for PoB to resolve rather than matching an English skill name', () => {
    const index = new DescriptorTemplateIndex();
    index.add('{0} to Level of all {1} Skills', '{0}至所有{1}技能的等級', 'stats.csv');
    assert.equal(index.bind('{0:+d} to Level of all {1} Skills')?.text, '{0:+d}至所有{1}技能的等級');
  });
});
