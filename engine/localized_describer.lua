-- Isolated presentation adapter. Reuses the upstream interpreter; never replaces
-- data.describeStats or any calculation tables in the main PoB environment.
local json = require('dkjson')
local function read(path)
  local f = io.open(path, 'rb'); if not f then return nil end
  local s = f:read('*a'); f:close(); return s
end
local function equal(a, b)
  if type(a) ~= type(b) then return false end
  if type(a) ~= 'table' then return a == b end
  local countA, countB = 0, 0
  for k, v in pairs(a) do
    countA = countA + 1
    local other = b[k]
    if other == nil and type(k) == 'number' then other = b[tostring(k)] end
    if other == nil and type(k) == 'string' and tonumber(k) then other = b[tonumber(k)] end
    if not equal(v, other) then return false end
  end
  for _ in pairs(b) do countB = countB + 1 end
  return countA == countB
end

return function(packPath)
  local api = { available = false, rejectedBindings = 0 }
  if not packPath or packPath == '-' then return api end
  local text = read(packPath)
  if not text then return api end
  local pack, _, err = json.decode(text)
  if err or type(pack) ~= 'table' or pack.version ~= 1 then return api end
  local formatterSource = read('Modules/StatDescriber.lua')
  if pack.formatterSource ~= formatterSource then return api end
  api.packId = pack.inputHash
  local terms = pack.terms or {}
  local trace
  local env = setmetatable({}, { __index = _G })
  local localData = setmetatable({}, { __index = data })
  localData.statLookups = copyTable(data.statLookups or {})
  local function translateTerms(value)
    for key, item in pairs(value) do
      if type(item) == 'string' then value[key] = terms[item] or item
      elseif type(item) == 'table' then translateTerms(item) end
    end
  end
  translateTerms(localData.statLookups)
  env.data = localData
  if ItemClasses then
    env.ItemClasses = copyTable(ItemClasses)
    for _, itemClass in pairs(env.ItemClasses) do
      if itemClass.Name then itemClass.Name = terms[itemClass.Name] or itemClass.Name end
    end
  end
  -- passive_hash lookup also stays inside a read-only presentation view.
  env.main = setmetatable({ tree = setmetatable({}, { __index = function(t, version)
    local original = main.tree[version]
    if not original then return nil end
    local view = setmetatable({ nodes = setmetatable({}, { __index = function(_, id)
      local node = original.nodes[id]
      if not node then return nil end
      return setmetatable({ dn = terms[node.dn] or node.dn }, { __index = node })
    end }) }, { __index = original })
    rawset(t, version, view); return view
  end }) }, { __index = main })

  env.LoadModule = function(module, ...)
    if not module:match('^Data/StatDescriptions/') then return LoadModule(module, ...) end
    local scope = assert(loadfile(module .. '.lua'))()
    local bindings = (pack.scopes or {})[module] or {}
    for index, descriptor in ipairs(scope) do
      if descriptor[1] then
        local binding = bindings[tostring(index)]
        local sameStats = binding and equal(descriptor.stats, binding.stats)
        for branchIndex, branch in ipairs(descriptor[1]) do
          local candidate = sameStats and binding.branches[tostring(branchIndex)]
          local translated = candidate and equal(branch, candidate.original)
          if candidate and not translated then api.rejectedBindings = api.rejectedBindings + 1 end
          local renderedTemplate = translated and candidate.text or branch.text
          local identity = { key = module .. ':' .. index .. ':' .. branchIndex,
            stats = descriptor.stats, translated = not not translated,
            origin = translated and candidate.origin or nil }
          -- Upstream accesses desc.text only after selecting the value/quality
          -- branch and applying special conversions. Record that actual branch.
          branch.text = nil
          setmetatable(branch, { __index = function(_, key)
            if key == 'text' then
              if trace then trace[#trace + 1] = identity end
              return renderedTemplate
            end
          end })
        end
      end
    end
    return scope
  end
  local chunk = assert(loadstring(formatterSource, '@Modules/StatDescriber.lua[zh-rTW]'))
  setfenv(chunk, env)
  local describe = chunk()
  api.available = true
  function api.describe(stats, scope, quality)
    trace = {}
    local ok, lines = pcall(describe, copyTable(stats), scope, quality)
    local selected = trace; trace = nil
    if not ok then return nil, tostring(lines) end
    return lines, selected
  end
  -- Item inputs generally lack original game stat IDs. Bind their unformatted
  -- source to PoB's real scalability schema, then reuse values formatted by
  -- itemLib. Never run itemLib's English-dependent scaling on Chinese text.
  local function normalize(s) return s:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", ""):lower() end
  local function shape(s)
    return normalize(s):gsub("[+-]?%([+-]?%d+%.?%d*%-[+-]?%d+%.?%d*%)", "#")
      :gsub("[+-]?%d+%.?%d*", "#"):gsub("%+#", "#")
  end
  local function numeric(s)
    return s:match("^[+-]?%d+%.?%d*$") or s:match("^[+-]?%([+-]?%d+%.?%d*%-[+-]?%d+%.?%d*%)$")
  end
  local function capture(parts, input)
    local text = normalize(input)
    if text:sub(1, #parts[1]) ~= parts[1] then return nil end
    local pos, values = #parts[1] + 1, {}
    for i = 2, #parts do
      local suffix = parts[i]
      local at = suffix == '' and (#text + 1) or text:find(suffix, pos, true)
      local value
      while at do
        value = text:sub(pos, at - 1)
        if numeric(value) then break end
        at = suffix == '' and nil or text:find(suffix, at + 1, true)
      end
      if not at or not numeric(value) then return nil end
      values[#values + 1] = value
      pos = at + #suffix
    end
    if pos ~= #text + 1 then return nil end
    return values
  end
  local itemIndex = {}
  if pack.itemFormatterSource == read('Modules/ItemTools.lua') then
    for _, entry in ipairs(pack.itemTemplates or {}) do
      if equal((data.modScalability or {})[entry.source], entry.rule) then
        local source = normalize(entry.source):gsub("%+#", "#")
        local parts, pos = {}, 1
        for at in source:gmatch('()#') do parts[#parts + 1] = source:sub(pos, at - 1); pos = at + 1 end
        parts[#parts + 1] = source:sub(pos)
        entry.parts = parts
        local _, count = source:gsub('%d+', '')
        entry.specificity = count
        local key = shape(source)
        itemIndex[key] = itemIndex[key] or {}
        table.insert(itemIndex[key], entry)
      end
    end
  end
  function api.item(raw, formatted)
    local best, result, source, ambiguous = -1, nil, nil, false
    for _, entry in ipairs(itemIndex[shape(raw)] or {}) do
      if entry.specificity >= best and capture(entry.parts, raw) then
        local values = capture(entry.parts, formatted)
        if values then
          local function value(index, sign)
            local v = values[tonumber(index) + 1]
            if not v then return nil end
            if sign == '+' and not v:match('^[+-]') then return '+' .. v end
            return v
          end
          local rendered = entry.text:gsub('{(%d):([+-]?)d}', value):gsub('{(%d)}', function(i) return value(i) end)
          if entry.specificity > best then result, source, ambiguous = rendered, entry.source, false
          elseif result ~= rendered then ambiguous = true end
          best = entry.specificity
        end
      end
    end
    if not ambiguous then return result, source end
  end
  function api.node(version, id, name, stats)
    local entry = ((pack.trees or {})[version] or {})[tostring(id)]
    if entry and entry.sourceName == name and equal(entry.sourceStats, stats) then return entry end
  end
  return api
end
