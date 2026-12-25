-- Real upstream interpreter/schema regression tests. Compile the locale pack first.
local json = require('dkjson')
dofile('HeadlessWrapper.lua')
local root = assert(arg[0]:match('^(.*)/engine/test_localization%.lua$'))
local create = dofile(root .. '/engine/localized_describer.lua')
local packPath = arg[1] or root .. '/data/localization/zh-rTW.json'
local originalLookupTables = json.encode(data.statLookups)
local locale = create(packPath)
assert(json.encode(data.statLookups) == originalLookupTables, 'initializing localization must not mutate global lookup names')
assert(locale.available, 'Run npm run compile:i18n before the localization tests')
local function text(lines) return table.concat(assert(lines), '\n') end
local function contains(value, needle) assert(value:find(needle, 1, true), value .. ' should contain ' .. needle) end
local function render(stats)
  local lines, trace = locale.describe(stats, 'stat_descriptions')
  assert(lines, trace)
  return text(lines), trace
end
local key = 'additional_infusion_gain_chance_%'
for _, value in ipairs({ 1, 12, 99 }) do
  local output, trace = render({ [key] = value })
  contains(output, '有' .. value .. '%機率')
  contains(output, '同類型')
  assert(trace[1].translated and trace[1].key:match(':1$'), 'actual probability branch translated before rendering')
end
for _, value in ipairs({ 100, 150 }) do
  local output, trace = render({ [key] = value })
  contains(output, '會獲得額外一個同類型')
  assert(not output:find('%%'), 'guaranteed branch must not retain a fabricated percentage')
  assert(trace[1].translated and trace[1].key:match(':2$'), 'actual guaranteed branch selected by PoB')
end
assert(render({ [key] = 0 }) == '', 'zero-value stat remains hidden')
local inherited, inheritedTrace = locale.describe({ [key] = 12 }, 'active_skill_gem_stat_descriptions')
assert(text(inherited) == render({ [key] = 12 }), 'inherited scopes use the original parent descriptor')
assert(inheritedTrace[1].key:match('^Data/StatDescriptions/stat_descriptions:'))
local scoped, scopedTrace = locale.describe({ [key] = 12 }, 'skill_stat_descriptions')
assert(text(scoped) ~= text(inherited), 'the same stat ID may have a different scope-local sentence')
assert(scopedTrace[1].key:match('^Data/StatDescriptions/skill_stat_descriptions:'))
local masked = locale.describe({ ['base_actor_scale_+%'] = 20 }, 'skill_stat_descriptions')
assert(text(masked) == '' and render({ ['base_actor_scale_+%'] = 20 }) ~= '',
  'a scope-local hidden descriptor must not leak the parent rendering')

local raw = { base_chaos_damage_to_deal_per_minute = 600 }
local original = text(data.describeStats(copyTable(raw), 'stat_descriptions'))
contains(render(raw), '10')
assert(raw.base_chaos_damage_to_deal_per_minute == 600, 'raw numeric value is not mutated')
assert(text(data.describeStats(copyTable(raw), 'stat_descriptions')) == original, 'global English interpreter untouched')
local minuteRange = { base_chaos_damage_to_deal_per_minute = { min = 100, max = 200 } }
local convertedRange = text(data.describeStats(copyTable(minuteRange), 'stat_descriptions'))
contains(render(minuteRange), assert(convertedRange:match('%([%d%.]+%-[%d%.]+%)')))

contains(render({ base_maximum_life = 25 }), '+25')
local negative = render({ base_maximum_life = -25 })
contains(negative, '-25'); assert(not negative:find('+-', 1, true))
local range = { base_maximum_life = { min = -35, max = -25 } }
local rangeEn = text(data.describeStats(copyTable(range), 'stat_descriptions'))
local rangeCn = render(range)
contains(rangeCn, assert(rangeEn:match('%-%(%d+%-%d+%)')))
assert(range.base_maximum_life.min == -35 and not range.base_maximum_life.fmt, 'range arguments stay immutable')

contains(assert(locale.item('+20 to maximum Life', '+30 to maximum Life')), '+30')
local negativeItem = assert(locale.item('-20 to maximum Life', '-30 to maximum Life'))
contains(negativeItem, '-30'); assert(not negativeItem:find('+-', 1, true))
local scaled, schema = locale.item('30% increased Ignite Magnitude', '45% increased Ignite Magnitude')
assert(scaled == '增加45%點燃幅度' and schema, 'use values formatted by PoB, never rescale Chinese text')
assert(locale.item('30% increased Ignite Magnitude', '45% reduced Ignite Magnitude') == nil, 'changed semantics must fall back')
local rawInfusion = '12% chance when collecting an Elemental Infusion to gain an\nadditional Elemental Infusion of the same type'
contains(assert(locale.item(rawInfusion, rawInfusion:gsub('12%%', '18%%'))), '18%機率')
assert(locale.item('Unknown modifier 12', 'Unknown modifier 18') == nil)

-- Verify stale packs cannot substitute a template on a different descriptor.
local f = assert(io.open(packPath, 'rb')); local pack = assert(json.decode(f:read('*a'))); f:close()
local targetIndex, targetDescriptor
for index, entry in pairs(pack.scopes['Data/StatDescriptions/stat_descriptions']) do
  if entry.stats[1] == key then targetIndex, targetDescriptor = index, copyTable(entry); break end
end
assert(targetDescriptor)
local smallPack = { version = 1, inputHash = 'fixture', formatterSource = pack.formatterSource,
  scopes = { ['Data/StatDescriptions/stat_descriptions'] = { [targetIndex] = targetDescriptor } }, terms = {} }
local temp = os.tmpname()
local ok, err = xpcall(function()
  targetDescriptor.branches['1'].original.text = 'A different source descriptor'
  local out = assert(io.open(temp, 'wb')); out:write(json.encode(smallPack)); out:close()
  local stale = create(temp)
  local lines, trace = stale.describe({ [key] = 12 }, 'stat_descriptions')
  contains(text(lines), '12% chance')
  assert(not trace[1].translated and stale.rejectedBindings > 0)
  smallPack.formatterSource = 'different formatter version'
  out = assert(io.open(temp, 'wb')); out:write(json.encode(smallPack)); out:close()
  assert(not create(temp).available, 'formatter revision mismatch disables the pack')
end, debug.traceback)
os.remove(temp)
assert(ok, err)
assert(json.encode(data.statLookups) == originalLookupTables, 'rendering must not mutate global lookup names')
print('ALL engine/test_localization.lua CHECKS PASSED')
