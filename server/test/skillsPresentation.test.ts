import assert from 'node:assert/strict';
import { it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gemDetails } from '../../shared/gemPresentation.js';
import type { GemInfo, SkillGroupInfo } from '../../shared/types.js';
import { SkillsView } from '../../web/src/components/views/SkillsView.js';
import { CalculationSelector } from '../../web/src/components/CalculationSelector.js';

const active: GemInfo = { index: 1, name: 'Spark', nameCn: '電球', enabled: true, isSupport: false,
  level: 20, quality: 0, color: 'blue', tags: ['Spell'], tagsCn: ['法術'],
  description: 'An untranslated English description.', statText: ['Deals 10 to 20 Damage'],
  statSections: [{ label: 'Spark', labelCn: '電球', lines: ['Deals 10 to 20 Damage'],
    displayLines: ['造成10至20傷害', 'An untranslated property'] }], removable: true };
const support: GemInfo = { ...active, index: 2, name: 'Support', nameCn: '輔助', isSupport: true };
const group: SkillGroupInfo = { index: 1, label: 'Spark', enabled: true, includeInFullDPS: true, mainActiveSkill: 1, gems: [active, support] };

it('shows Chinese gem details without appending English prose or duplicate translation lines', () => {
  const details = gemDetails(active);
  assert.equal(details.description, '');
  assert.deepEqual(details.tags, ['法術']);
  assert.deepEqual(details.sections[0].lines, ['造成10至20傷害']);
  assert.equal(active.description, 'An untranslated English description.', 'original data is retained');
  assert.equal(gemDetails({ ...active, descriptionCn: '發射電球。' }).description, '發射電球。');
  assert.deepEqual(gemDetails({ ...active, statSections: undefined, statTextCn: ['造成10至20傷害'] }).sections[0].lines, ['造成10至20傷害']);
});

it('renders removable active/support gems and 5 editable support slots without library checkboxes, main-skill controls or an inspector sidebar', () => {
  const html = renderToStaticMarkup(React.createElement(SkillsView, {
    skillGroups: [group], onRemoveGem: () => {}, onUpsertGem: () => {}, onAddSocketGroup: () => {}, onLookupPoe2Db: async () => null,
    onSearchGemCatalog: async () => [],
  }));
  assert.match(html, /移除電球/);
  assert.match(html, /移除輔助/);
  assert.match(html, /修改輔助/);
  assert.match(html, /添加輔助寶石到槽位 2/);
  assert.match(html, /添加輔助寶石到槽位 5/);
  assert.doesNotMatch(html, /type="checkbox"|<aside|设为主技能|啟用|启用/);
  assert.equal((html.match(/data-gem-trigger/g) || []).length, 2);
});

it('limits calculator selectors to active gems and keeps the output included', () => {
  const secondGroup: SkillGroupInfo = {
    index: 2, label: 'Arc', enabled: false, includeInFullDPS: false, mainActiveSkill: 1,
    gems: [{ ...active, index: 1, name: 'Arc', nameCn: '電弧', enabled: false }],
  };
  const closedHtml = renderToStaticMarkup(React.createElement(CalculationSelector, {
    skillGroups: [group, secondGroup], output: { groupIndex: 1, gemIndex: 1 }, onChange: () => {},
  }));
  assert.match(closedHtml, /aria-expanded="false"/);
  assert.match(closedHtml, /電球/);
  assert.match(closedHtml, /1\/2/);
  assert.doesNotMatch(closedHtml, /type="checkbox"/);

  const html = renderToStaticMarkup(React.createElement(CalculationSelector, {
    skillGroups: [group, secondGroup], output: { groupIndex: 1, gemIndex: 1 }, defaultOpen: true, onChange: () => {},
  }));
  assert.match(html, /aria-label="輸出技能"/);
  assert.match(html, /參與計算：電球/);
  assert.match(html, /參與計算：電弧/);
  assert.doesNotMatch(html, /參與計算：輔助/);
  assert.doesNotMatch(html, /第 \d+ 組|組 \d+/);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
  assert.match(html, /checked=""/);
});
