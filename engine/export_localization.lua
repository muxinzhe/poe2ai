-- Export descriptor schemas, not rendered character text. Run via run_headless.sh.
local json = require('dkjson')
local function read(path)
  local file = assert(io.open(path, 'rb'))
  local text = file:read('*a'); file:close(); return text
end
local manifest = assert(json.decode(read(assert(arg[1]))))
local array = { __jsontype = 'array' }
local out = { scopes = setmetatable({}, array), trees = setmetatable({}, array), terms = setmetatable({}, array) }
local seenTerms = {}
local function collectTerms(value)
  if type(value) == 'string' and not seenTerms[value] then
    seenTerms[value] = true; out.terms[#out.terms + 1] = value
  elseif type(value) == 'table' then
    for _, child in pairs(value) do collectTerms(child) end
  end
end
collectTerms(assert(loadfile('Data/StatLookups.lua'))())
out.itemSchemas = assert(loadfile('Data/ModScalability.lua'))()
for _, module in ipairs(manifest.scopes) do
  local scope = assert(loadfile(module .. '.lua'))()
  local descriptors = setmetatable({}, array)
  for index, descriptor in ipairs(scope) do
    if descriptor.stats and descriptor[1] then
      descriptors[#descriptors + 1] = { index = index, stats = descriptor.stats, branches = descriptor[1] }
    end
  end
  out.scopes[#out.scopes + 1] = { module = module, parent = scope.parent, descriptors = descriptors }
end
for _, entry in ipairs(manifest.trees) do
  local tree = assert(loadfile(entry.path))()
  local nodes = setmetatable({}, array)
  for id, node in pairs(tree.nodes or {}) do
    nodes[#nodes + 1] = { id = tonumber(id), name = node.name or '', stats = node.stats or {}, stringId = node.stringId }
  end
  out.trees[#out.trees + 1] = { version = entry.version, nodes = nodes }
end
local file = assert(io.open(assert(arg[2]), 'wb'))
file:write(assert(json.encode(out))); file:close()
