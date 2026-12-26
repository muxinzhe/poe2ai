-- High-speed headless PoB2 experimentation sandbox library for AI / scripts.
-- Usage via `./scripts/run_headless.sh <your-script.lua>`:
--   local lab = require("lab")
--   lab.loadBuild("<buildId>")
--   print(lab.json.encode(lab.stats()))

local origPrint = print
local origIoWrite = io.write

local function stderrLog(...)
	local n = select("#", ...)
	local parts = {}
	for i = 1, n do
		parts[i] = tostring(select(i, ...))
	end
	io.stderr:write(table.concat(parts, "\t") .. "\n")
	io.stderr:flush()
end

local function stderrConPrintf(fmt, ...)
	local ok, msg = pcall(string.format, tostring(fmt), ...)
	io.stderr:write((ok and msg or tostring(fmt)) .. "\n")
	io.stderr:flush()
end

-- Silence HeadlessWrapper startup noise to stderr so stdout stays clean for script output
print = stderrLog
ConPrintf = stderrConPrintf
io.write = function(...)
	return io.stderr:write(...)
end

local dkjson = require("dkjson")

if not _G.__POE2AI_HEADLESS_BOOTED then
	dofile("HeadlessWrapper.lua")
	_G.__POE2AI_HEADLESS_BOOTED = true
end

-- Restore clean stdout for caller scripts while keeping PoB's ConPrintf on stderr
print = origPrint
io.write = origIoWrite
ConPrintf = stderrConPrintf
if type(ConPrintTable) == "function" then
	ConPrintTable = function(tbl)
		stderrLog("[ConPrintTable]", tostring(tbl))
	end
end

local lab = {}
lab.json = dkjson
lab.repoRoot = os.getenv("POE2AI_ROOT") or "."

local function safeNum(v)
	if type(v) ~= "number" or v ~= v or v == math.huge or v == -math.huge then
		return 0
	end
	return v
end

local function stripColorCodes(s)
	if s == nil then
		return ""
	end
	local out = tostring(s)
	out = out:gsub("%^x" .. string.rep("%x", 6), "")
	out = out:gsub("%^[0-9]", "")
	out = out:gsub("^%s+", ""):gsub("%s+$", "")
	return out
end

local function resolvePath(p)
	if p:sub(1, 1) == "/" then
		return p
	end
	return lab.repoRoot .. "/" .. p
end

local function readFile(p)
	local full = resolvePath(p)
	local f, err = io.open(full, "rb")
	if not f then
		error("Failed to open file '" .. full .. "': " .. tostring(err))
	end
	local content = f:read("*a")
	f:close()
	return content
end

local function writeFile(p, content)
	local full = resolvePath(p)
	local f, err = io.open(full, "wb")
	if not f then
		error("Failed to write file '" .. full .. "': " .. tostring(err))
	end
	f:write(content)
	f:close()
	return full
end

function lab.build()
	return build
end

function lab.data()
	return data
end

function lab.recalc()
	if build then
		build.buildFlag = true
	end
	runCallback("OnFrame")
end

-- ============================================================================
-- Build Listing, Loading & Export
-- ============================================================================

function lab.listBuilds()
	local indexPath = resolvePath("data/builds.json")
	local f = io.open(indexPath, "rb")
	if not f then
		return {}
	end
	local raw = f:read("*a")
	f:close()
	local parsed = dkjson.decode(raw)
	return type(parsed) == "table" and parsed or {}
end

function lab.loadXml(xmlString, name)
	assert(type(xmlString) == "string" and xmlString ~= "", "xmlString must be a non-empty string")
	loadBuildFromXML(xmlString, name or "Lab Build")
	lab.recalc()
	return build
end

function lab.loadXmlFile(filePath, name)
	local xml = readFile(filePath)
	return lab.loadXml(xml, name or filePath)
end

function lab.loadBuild(idOrName)
	assert(type(idOrName) == "string" and idOrName ~= "", "build id or name is required")
	local builds = lab.listBuilds()
	local targetMeta = nil
	for _, b in ipairs(builds) do
		if b.id == idOrName then
			targetMeta = b
			break
		end
	end
	if not targetMeta then
		local q = idOrName:lower()
		for _, b in ipairs(builds) do
			if type(b.name) == "string" and b.name:lower() == q then
				targetMeta = b
				break
			end
		end
	end
	if not targetMeta then
		local q = idOrName:lower()
		for _, b in ipairs(builds) do
			if type(b.name) == "string" and b.name:lower():find(q, 1, true) then
				targetMeta = b
				break
			end
		end
	end
	local id = targetMeta and targetMeta.id or idOrName
	local name = targetMeta and targetMeta.name or id
	local xml = readFile("data/builds/" .. id .. ".xml")
	lab.loadXml(xml, name)
	return targetMeta or { id = id, name = name }
end

function lab.exportXml()
	assert(build, "No build loaded")
	local xml = build:SaveDB("lab.xml")
	if type(xml) ~= "string" then
		error("build:SaveDB failed to return XML string")
	end
	return xml
end

function lab.writeXmlFile(filePath)
	local xml = lab.exportXml()
	return writeFile(filePath, xml)
end

-- ============================================================================
-- Snapshots & Fast Rollback
-- ============================================================================

function lab.snapshotXml()
	return {
		xml = lab.exportXml(),
		name = build and build.buildName or "Lab Build",
	}
end

function lab.restoreXml(snap)
	assert(type(snap) == "table" and type(snap.xml) == "string", "Invalid XML snapshot")
	return lab.loadXml(snap.xml, snap.name)
end

function lab.snapshotPassives()
	local spec = assert(build and build.spec, "No passive spec loaded")
	local nodes = {}
	local modes = {}
	local attrs = {}
	local variants = {}
	for id, node in pairs(spec.allocNodes or {}) do
		local numId = tonumber(id)
		if numId and node then
			nodes[#nodes + 1] = numId
			modes[numId] = safeNum(node.allocMode)
		end
	end
	for id, val in pairs(spec.hashOverrides or {}) do
		variants[id] = val
	end
	-- Attribute travel nodes store chosen stat in spec.hashOverrides as well; also preserve attributeIndex
	return {
		nodes = nodes,
		modes = modes,
		variants = variants,
		allocMode = safeNum(spec.allocMode),
		attributeIndex = spec.attributeIndex,
	}
end

function lab.restorePassives(snap, skipRecalc)
	assert(type(snap) == "table" and type(snap.nodes) == "table", "Invalid passive snapshot")
	local spec = assert(build and build.spec, "No passive spec loaded")
	spec:ResetNodes()
	if spec.hashOverrides then
		for k in pairs(spec.hashOverrides) do
			spec.hashOverrides[k] = nil
		end
		for k, v in pairs(snap.variants or {}) do
			spec.hashOverrides[k] = v
		end
	end
	spec.allocMode = snap.allocMode or 0
	spec.attributeIndex = snap.attributeIndex
	for _, id in ipairs(snap.nodes) do
		local node = spec.nodes[id]
		if node then
			node.alloc = true
			node.allocMode = snap.modes[id] or 0
			spec.allocNodes[id] = node
		end
	end
	spec:BuildAllDependsAndPaths()
	build.buildFlag = true
	if not skipRecalc then
		lab.recalc()
	end
end

-- ============================================================================
-- Stats, Diagnostics & Diff
-- ============================================================================

function lab.calcs()
	assert(build and build.calcsTab, "No calcsTab available")
	return {
		env = build.calcsTab.mainEnv,
		output = build.calcsTab.mainOutput,
		player = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player or nil,
		enemy = build.calcsTab.mainEnv and build.calcsTab.mainEnv.enemy or nil,
	}
end

function lab.getAllocatedNodes()
	local ids = {}
	local modes = {}
	local spec = build and build.spec
	if spec and spec.allocNodes then
		for id, node in pairs(spec.allocNodes) do
			local numId = tonumber(id)
			if numId and node then
				ids[#ids + 1] = numId
				local m = safeNum(node.allocMode)
				if m == 1 or m == 2 then
					modes[numId] = m
				end
			end
		end
	end
	table.sort(ids)
	return ids, modes
end

function lab.stats()
	local out = (build and build.calcsTab and build.calcsTab.mainOutput) or {}
	local spec = build and build.spec
	local ids, modes = lab.getAllocatedNodes()
	local ws1, ws2 = 0, 0
	for _, m in pairs(modes) do
		if m == 1 then
			ws1 = ws1 + 1
		elseif m == 2 then
			ws2 = ws2 + 1
		end
	end
	local life = safeNum(out.Life)
	local mana = safeNum(out.Mana)
	local spirit = safeNum(out.Spirit)
	local combinedDPS = safeNum(out.CombinedDPS)
	local totalDPS = safeNum(out.TotalDPS)
	if combinedDPS == 0 and totalDPS > 0 then
		combinedDPS = totalDPS
	end
	return {
		level = math.max(1, safeNum(build and build.characterLevel)),
		className = stripColorCodes((spec and spec.curClassName) or ""),
		ascendClassName = stripColorCodes((spec and spec.curAscendClassName) or "None"),
		allocatedCount = #ids,
		weaponSet1Count = ws1,
		weaponSet2Count = ws2,

		combinedDPS = combinedDPS,
		totalDPS = totalDPS,
		fullDPS = safeNum(out.FullDPS),
		averageDamage = safeNum(out.AverageDamage),
		speed = safeNum(out.Speed),
		critChance = safeNum(out.CritChance),
		critMultiplier = safeNum(out.CritMultiplier) * 100,
		hitChance = safeNum(out.HitChance),
		manaCost = safeNum(out.ManaCost),

		life = life,
		lifeUnreserved = out.LifeUnreserved ~= nil and safeNum(out.LifeUnreserved) or life,
		energyShield = safeNum(out.EnergyShield),
		mana = mana,
		manaUnreserved = out.ManaUnreserved ~= nil and safeNum(out.ManaUnreserved) or mana,
		spirit = spirit,
		spiritUnreserved = out.SpiritUnreserved ~= nil and safeNum(out.SpiritUnreserved) or spirit,
		armour = safeNum(out.Armour),
		evasion = safeNum(out.Evasion),
		blockChance = safeNum(out.EffectiveBlockChance or out.BlockChance),
		totalEHP = safeNum(out.TotalEHP),

		physicalMaxHit = safeNum(out.PhysicalMaximumHitTaken),
		fireMaxHit = safeNum(out.FireMaximumHitTaken),
		coldMaxHit = safeNum(out.ColdMaximumHitTaken),
		lightningMaxHit = safeNum(out.LightningMaximumHitTaken),
		chaosMaxHit = safeNum(out.ChaosMaximumHitTaken),

		fireResist = safeNum(out.FireResist),
		coldResist = safeNum(out.ColdResist),
		lightningResist = safeNum(out.LightningResist),
		chaosResist = safeNum(out.ChaosResist),
		fireResistOverCap = safeNum(out.FireResistOverCap),
		coldResistOverCap = safeNum(out.ColdResistOverCap),
		lightningResistOverCap = safeNum(out.LightningResistOverCap),
		chaosResistOverCap = safeNum(out.ChaosResistOverCap),

		str = safeNum(out.Str),
		dex = safeNum(out.Dex),
		int = safeNum(out.Int),
		reqStr = safeNum(out.ReqStr),
		reqDex = safeNum(out.ReqDex),
		reqInt = safeNum(out.ReqInt),
	}
end

function lab.diffStats(before, after, threshold)
	threshold = threshold or 0.01
	local diff = {}
	for k, afterVal in pairs(after) do
		local beforeVal = before[k]
		if type(afterVal) == "number" and type(beforeVal) == "number" then
			local delta = afterVal - beforeVal
			if math.abs(delta) >= threshold then
				local pct = nil
				if math.abs(beforeVal) >= 0.001 then
					pct = (delta / math.abs(beforeVal)) * 100
				end
				diff[k] = {
					before = beforeVal,
					after = afterVal,
					delta = delta,
					pct = pct,
				}
			end
		end
	end
	return diff
end

-- ============================================================================
-- Character & Config Primitives
-- ============================================================================

function lab.setLevel(level)
	level = math.floor(tonumber(level) or 1)
	if level < 1 then level = 1 end
	if level > 100 then level = 100 end
	build.characterLevel = level
	build.characterLevelAutoMode = false
	if build.controls and build.controls.characterLevel then
		build.controls.characterLevel:SetText(tostring(level))
	end
	lab.recalc()
	return level
end

function lab.setAscendancy(nameOrId)
	local spec = assert(build and build.spec, "No passive spec loaded")
	local targetId = nil
	if type(nameOrId) == "number" then
		targetId = nameOrId
	elseif type(nameOrId) == "string" then
		local q = nameOrId:lower()
		for id, asc in pairs(spec.curClass and spec.curClass.classes or {}) do
			if (asc.name and asc.name:lower() == q) or (asc.id and asc.id:lower() == q) then
				targetId = id
				break
			end
		end
	end
	if targetId == nil then
		error("Unknown ascendancy for class " .. tostring(spec.curClassName) .. ": " .. tostring(nameOrId))
	end
	spec:SelectAscendClass(targetId)
	lab.recalc()
	return spec.curAscendClassName
end

function lab.getConfig()
	return (build and build.configTab and build.configTab.input) or {}
end

function lab.setConfig(key, value)
	assert(build and build.configTab, "No configTab available")
	build.configTab.input[key] = value
	build.configTab:BuildModList()
	lab.recalc()
end

-- ============================================================================
-- Passive Tree Primitives
-- ============================================================================

function lab.findNodes(query, opts)
	opts = opts or {}
	local spec = assert(build and build.spec, "No passive spec loaded")
	local q = query and tostring(query):lower() or ""
	local wantType = opts.type and tostring(opts.type):lower() or nil
	local wantAllocated = opts.allocated
	local limit = opts.limit or 50
	local results = {}

	for id, node in pairs(spec.nodes or {}) do
		local numId = tonumber(id)
		if numId and node and node.type ~= "OnlyImage" then
			local nodeType = tostring(node.type or "")
			local isAlloc = spec.allocNodes[numId] ~= nil
			local match = true
			if wantType and nodeType:lower() ~= wantType then
				match = false
			end
			if wantAllocated ~= nil and isAlloc ~= wantAllocated then
				match = false
			end
			if match and q ~= "" then
				local name = stripColorCodes(node.name or ""):lower()
				local found = name:find(q, 1, true) ~= nil
				if not found and type(node.sd) == "table" then
					for _, line in ipairs(node.sd) do
						if stripColorCodes(line):lower():find(q, 1, true) then
							found = true
							break
						end
					end
				end
				match = found
			end
			if match then
				local stats = {}
				for _, line in ipairs(node.sd or {}) do
					stats[#stats + 1] = stripColorCodes(line)
				end
				results[#results + 1] = {
					id = numId,
					name = stripColorCodes(node.name or ""),
					type = nodeType,
					stats = stats,
					allocated = isAlloc,
					allocMode = isAlloc and safeNum(node.allocMode) or 0,
					ascendancyName = node.ascendancyName,
					pathDist = node.pathDist,
				}
			end
		end
	end

	table.sort(results, function(a, b)
		local da = a.pathDist or 999999
		local db = b.pathDist or 999999
		if da ~= db then return da < db end
		return a.id < b.id
	end)

	if #results > limit then
		local sliced = {}
		for i = 1, limit do
			sliced[i] = results[i]
		end
		return sliced
	end
	return results
end

function lab.shortestPathTo(nodeId)
	local spec = assert(build and build.spec, "No passive spec loaded")
	local node = spec.nodes[tonumber(nodeId)]
	if not node then
		return nil, "Node not found: " .. tostring(nodeId)
	end
	if spec.allocNodes[node.id] then
		return { distance = 0, path = {} }
	end
	local eff = spec:GetEffectiveAllocationPath(node)
	if not eff then
		return nil, "No valid path to node " .. tostring(nodeId)
	end
	local pathIds = {}
	for _, n in ipairs(eff) do
		pathIds[#pathIds + 1] = n.id
	end
	return {
		distance = #pathIds,
		path = pathIds,
	}
end

function lab.allocateNode(nodeId, allocMode, attrIndex, skipRecalc)
	local spec = assert(build and build.spec, "No passive spec loaded")
	local node = spec.nodes[tonumber(nodeId)]
	if not node then
		return false, "Node not found: " .. tostring(nodeId)
	end
	local prevMode = spec.allocMode
	local prevAttr = spec.attributeIndex
	if allocMode ~= nil then
		spec.allocMode = tonumber(allocMode) or 0
	end
	if attrIndex ~= nil then
		spec.attributeIndex = tonumber(attrIndex)
	end
	if spec.allocNodes[node.id] then
		if allocMode ~= nil then
			local m = tonumber(allocMode) or 0
			local canUseWeaponSet = not (node.type == "ClassStart" or node.type == "AscendClassStart"
				or (node.ascendancyName and not node.isOnlyWeaponSet)
				or node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket)
			node.allocMode = canUseWeaponSet and m or 0
		end
	else
		spec:AllocNode(node)
	end
	spec.allocMode = prevMode
	spec.attributeIndex = prevAttr
	spec:BuildAllDependsAndPaths()
	if not skipRecalc then
		lab.recalc()
	end
	return spec.allocNodes[node.id] ~= nil
end

function lab.deallocateNode(nodeId, skipRecalc)
	local spec = assert(build and build.spec, "No passive spec loaded")
	local node = spec.nodes[tonumber(nodeId)]
	if not node or not spec.allocNodes[node.id] then
		return false
	end
	spec:DeallocNode(node)
	spec:BuildAllDependsAndPaths()
	if not skipRecalc then
		lab.recalc()
	end
	return spec.allocNodes[node.id] == nil
end

function lab.addPassives(nodeIds, allocMode, attrIndex)
	local spec = assert(build and build.spec, "No passive spec loaded")
	for _, id in ipairs(nodeIds or {}) do
		lab.allocateNode(id, allocMode, attrIndex, true)
	end
	spec:BuildAllDependsAndPaths()
	lab.recalc()
end

function lab.removePassives(nodeIds)
	local spec = assert(build and build.spec, "No passive spec loaded")
	for _, id in ipairs(nodeIds or {}) do
		local node = spec.nodes[tonumber(id)]
		if node and spec.allocNodes[node.id] then
			spec:DeallocNode(node)
		end
	end
	spec:BuildAllDependsAndPaths()
	lab.recalc()
end

function lab.setPassives(nodeIds, modes)
	local spec = assert(build and build.spec, "No passive spec loaded")
	modes = modes or {}
	spec:ResetNodes()
	for _, id in ipairs(nodeIds or {}) do
		local numId = tonumber(id)
		local node = numId and spec.nodes[numId]
		if node then
			node.alloc = true
			node.allocMode = tonumber(modes[numId] or modes[tostring(numId)]) or 0
			spec.allocNodes[numId] = node
		end
	end
	spec:BuildAllDependsAndPaths()
	lab.recalc()
end

-- ============================================================================
-- Skills & Gems Primitives
-- ============================================================================

local function resolveGemSpec(nameOrSkillId)
	local q = tostring(nameOrSkillId or ""):gsub("^%s+", ""):gsub("%s+$", "")
	local qLower = q:lower()
	-- Direct gemId or grantedEffectId match
	if data.gems[q] then
		local g = data.gems[q]
		return { gemId = g.id, skillId = g.grantedEffectId, nameSpec = g.nameSpec or g.name }
	end
	if data.skills[q] then
		local s = data.skills[q]
		return { gemId = data.gemForSkill and data.gemForSkill[s], skillId = s.id, nameSpec = s.name }
	end
	-- Exact case-insensitive match by name / nameSpec / grantedEffectId
	for _, g in pairs(data.gems or {}) do
		if (g.name and g.name:lower() == qLower)
			or (g.nameSpec and g.nameSpec:lower() == qLower)
			or (g.grantedEffectId and g.grantedEffectId:lower() == qLower) then
			return { gemId = g.id, skillId = g.grantedEffectId, nameSpec = g.nameSpec or g.name }
		end
	end
	for _, s in pairs(data.skills or {}) do
		if s.name and s.name:lower() == qLower then
			return { gemId = data.gemForSkill and data.gemForSkill[s], skillId = s.id, nameSpec = s.name }
		end
	end
	error("Unknown gem or skill: " .. tostring(nameOrSkillId))
end

local function makeGemInstance(spec, opts)
	opts = opts or {}
	local gem = {
		nameSpec = spec.nameSpec,
		gemId = spec.gemId,
		skillId = spec.skillId,
		level = tonumber(opts.level) or 20,
		quality = tonumber(opts.quality) or 0,
		enabled = opts.enabled == nil and true or (opts.enabled == true),
		enableGlobal1 = true,
		enableGlobal2 = false,
		count = tonumber(opts.count) or 1,
		statSet = { index = 1 },
		statSetCalcs = { index = 1 },
	}
	return gem
end

function lab.getSkillGroups()
	local groups = {}
	local list = build and build.skillsTab and build.skillsTab.socketGroupList or {}
	for gi, g in ipairs(list) do
		local gems = {}
		for ji, gem in ipairs(g.gemList or {}) do
			local ge = (gem.gemData and gem.gemData.grantedEffect) or gem.grantedEffect
			gems[#gems + 1] = {
				gemIndex = ji,
				name = stripColorCodes(gem.nameSpec or (ge and ge.name) or ""),
				skillId = gem.skillId or (ge and ge.id) or "",
				gemId = gem.gemId or "",
				level = safeNum(gem.level),
				quality = safeNum(gem.quality),
				enabled = gem.enabled ~= false,
				isSupport = (ge and ge.support == true) or false,
				fromItem = gem.fromItem == true,
			}
		end
		groups[#groups + 1] = {
			groupIndex = gi,
			label = stripColorCodes(g.displayLabel or g.label or ""),
			slot = g.slot,
			enabled = g.enabled ~= false,
			includeInFullDPS = g.includeInFullDPS == true,
			mainActiveSkill = safeNum(g.mainActiveSkill),
			gems = gems,
		}
	end
	return groups
end

function lab.setMainSkill(groupIndex, activeSkillIndex)
	local groups = build.skillsTab.socketGroupList
	assert(groups[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	build.mainSocketGroup = groupIndex
	if activeSkillIndex then
		groups[groupIndex].mainActiveSkill = activeSkillIndex
	end
	lab.recalc()
end

function lab.addGem(groupIndex, nameOrSkillId, opts)
	local group = assert(build.skillsTab.socketGroupList[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	local spec = resolveGemSpec(nameOrSkillId)
	local gem = makeGemInstance(spec, opts)
	group.gemList[#group.gemList + 1] = gem
	build.skillsTab:ProcessSocketGroup(group)
	lab.recalc()
	return #group.gemList
end

function lab.replaceGem(groupIndex, gemIndex, nameOrSkillId, opts)
	local group = assert(build.skillsTab.socketGroupList[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	local existing = assert(group.gemList[gemIndex], "Invalid gem index: " .. tostring(gemIndex))
	local spec = resolveGemSpec(nameOrSkillId)
	opts = opts or {}
	if opts.level == nil then opts.level = existing.level end
	if opts.quality == nil then opts.quality = existing.quality end
	if opts.enabled == nil then opts.enabled = existing.enabled end
	group.gemList[gemIndex] = makeGemInstance(spec, opts)
	build.skillsTab:ProcessSocketGroup(group)
	lab.recalc()
end

function lab.setGem(groupIndex, gemIndex, opts)
	local group = assert(build.skillsTab.socketGroupList[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	local gem = assert(group.gemList[gemIndex], "Invalid gem index: " .. tostring(gemIndex))
	opts = opts or {}
	if opts.level ~= nil then gem.level = tonumber(opts.level) end
	if opts.quality ~= nil then gem.quality = tonumber(opts.quality) end
	if opts.enabled ~= nil then gem.enabled = opts.enabled == true end
	if opts.count ~= nil then gem.count = tonumber(opts.count) end
	build.skillsTab:ProcessSocketGroup(group)
	lab.recalc()
end

function lab.removeGem(groupIndex, gemIndex)
	local group = assert(build.skillsTab.socketGroupList[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	assert(group.gemList[gemIndex], "Invalid gem index: " .. tostring(gemIndex))
	table.remove(group.gemList, gemIndex)
	build.skillsTab:ProcessSocketGroup(group)
	lab.recalc()
end

function lab.addSocketGroup(opts)
	opts = opts or {}
	local group = {
		label = opts.label or "",
		enabled = opts.enabled == nil and true or (opts.enabled == true),
		includeInFullDPS = opts.includeInFullDPS == true,
		slot = opts.slot,
		mainActiveSkill = 1,
		mainActiveSkillCalcs = 1,
		gemList = {},
	}
	for _, entry in ipairs(opts.gems or {}) do
		if type(entry) == "string" then
			group.gemList[#group.gemList + 1] = makeGemInstance(resolveGemSpec(entry))
		elseif type(entry) == "table" then
			group.gemList[#group.gemList + 1] = makeGemInstance(resolveGemSpec(entry.name or entry.skillId or entry[1]), entry)
		end
	end
	local list = build.skillsTab.socketGroupList
	list[#list + 1] = group
	build.skillsTab:ProcessSocketGroup(group)
	lab.recalc()
	return #list
end

function lab.removeSocketGroup(groupIndex)
	local list = build.skillsTab.socketGroupList
	assert(list[groupIndex], "Invalid socket group index: " .. tostring(groupIndex))
	table.remove(list, groupIndex)
	if build.mainSocketGroup > #list then
		build.mainSocketGroup = math.max(1, #list)
	end
	lab.recalc()
end

function lab.findGems(query, opts)
	opts = opts or {}
	local q = query and tostring(query):lower() or ""
	local limit = opts.limit or 50
	local results = {}
	for _, g in pairs(data.gems or {}) do
		local ge = g.grantedEffect
		local isSupport = (ge and ge.support == true) or false
		local ok = true
		if opts.supportOnly and not isSupport then ok = false end
		if opts.activeOnly and isSupport then ok = false end
		if ok and q ~= "" then
			local name = tostring(g.name or g.nameSpec or ""):lower()
			local gid = tostring(g.grantedEffectId or ""):lower()
			ok = name:find(q, 1, true) ~= nil or gid:find(q, 1, true) ~= nil
		end
		if ok then
			results[#results + 1] = {
				gemId = g.id,
				skillId = g.grantedEffectId,
				name = g.nameSpec or g.name,
				isSupport = isSupport,
				tagString = g.tagString or "",
			}
		end
	end
	table.sort(results, function(a, b) return tostring(a.name) < tostring(b.name) end)
	if #results > limit then
		local sliced = {}
		for i = 1, limit do sliced[i] = results[i] end
		return sliced
	end
	return results
end

-- ============================================================================
-- Equipment Primitives
-- ============================================================================

local function summarizeItem(item, slotName)
	local mods = {}
	for _, m in ipairs(item.implicitModLines or {}) do mods[#mods + 1] = "[implicit] " .. stripColorCodes(m.line or "") end
	for _, m in ipairs(item.explicitModLines or {}) do mods[#mods + 1] = stripColorCodes(m.line or "") end
	for _, m in ipairs(item.runeModLines or {}) do mods[#mods + 1] = "[rune] " .. stripColorCodes(m.line or "") end
	return {
		id = item.id,
		slot = slotName,
		name = stripColorCodes(item.title or item.name or ""),
		baseName = stripColorCodes(item.baseName or ""),
		type = stripColorCodes(item.type or ""),
		rarity = tostring(item.rarity or "UNKNOWN"),
		mods = mods,
	}
end

function lab.getEquipment()
	local itemsTab = assert(build and build.itemsTab, "No itemsTab available")
	local equipped = {}
	local equippedIds = {}
	for slotName, slot in pairs(itemsTab.slots or {}) do
		if slot and slot.selItemId and slot.selItemId > 0 then
			local item = itemsTab.items[slot.selItemId]
			if item then
				equipped[slotName] = summarizeItem(item, slotName)
				equippedIds[item.id] = true
			end
		end
	end
	local pool = {}
	for id, item in pairs(itemsTab.items or {}) do
		if item and not equippedIds[id] then
			pool[#pool + 1] = summarizeItem(item, nil)
		end
	end
	table.sort(pool, function(a, b) return a.id < b.id end)
	return { equipped = equipped, pool = pool }
end

function lab.importItem(rawText, opts)
	opts = opts or {}
	local itemsTab = assert(build and build.itemsTab, "No itemsTab available")
	itemsTab:CreateDisplayItemFromRaw(rawText)
	if not itemsTab.displayItem or not itemsTab.displayItem.base then
		error("Could not parse item text (missing recognized PoE2 base)")
	end
	local newItem = itemsTab.displayItem
	itemsTab:AddDisplayItem(true)
	local equippedSlot = nil
	if opts.equip then
		local targetSlot = opts.slotName or (newItem.GetPrimarySlot and newItem:GetPrimarySlot())
		if targetSlot and itemsTab.slots[targetSlot] then
			itemsTab.slots[targetSlot]:SetSelItemId(newItem.id)
			itemsTab:PopulateSlots()
			equippedSlot = targetSlot
		end
	end
	lab.recalc()
	return newItem.id, equippedSlot
end

function lab.equipItem(itemId, slotName)
	local itemsTab = assert(build and build.itemsTab, "No itemsTab available")
	local item = assert(itemsTab.items[itemId], "Item not found: " .. tostring(itemId))
	local targetSlot = slotName or (item.GetPrimarySlot and item:GetPrimarySlot())
	assert(targetSlot and itemsTab.slots[targetSlot], "Invalid target slot: " .. tostring(targetSlot))
	itemsTab.slots[targetSlot]:SetSelItemId(item.id)
	itemsTab:PopulateSlots()
	lab.recalc()
	return targetSlot
end

function lab.unequipSlot(slotName)
	local itemsTab = assert(build and build.itemsTab, "No itemsTab available")
	local slot = assert(itemsTab.slots[slotName], "Invalid slot: " .. tostring(slotName))
	slot:SetSelItemId(0)
	itemsTab:PopulateSlots()
	lab.recalc()
end

function lab.removeItem(itemId)
	local itemsTab = assert(build and build.itemsTab, "No itemsTab available")
	local item = itemsTab.items[itemId]
	if item then
		itemsTab:DeleteItem(item)
		lab.recalc()
	end
end

function lab.compareItem(rawTextOrId, slotName)
	local snap = lab.snapshotXml()
	local before = lab.stats()
	local itemId, targetSlot
	if type(rawTextOrId) == "string" then
		itemId, targetSlot = lab.importItem(rawTextOrId, { equip = true, slotName = slotName })
	else
		itemId = tonumber(rawTextOrId)
		targetSlot = lab.equipItem(itemId, slotName)
	end
	local after = lab.stats()
	lab.restoreXml(snap)
	return {
		itemId = itemId,
		targetSlot = targetSlot,
		before = before,
		after = after,
		diff = lab.diffStats(before, after),
	}
end

-- ============================================================================
-- Native PoB <Notes> Primitives
-- ============================================================================

function lab.getNotes()
	if build and build.notesTab and build.notesTab.controls and build.notesTab.controls.edit then
		return tostring(build.notesTab.controls.edit.buf or "")
	end
	return ""
end

function lab.setNotes(text)
	assert(build and build.notesTab and build.notesTab.controls and build.notesTab.controls.edit, "NotesTab not available")
	local val = tostring(text or "")
	build.notesTab.controls.edit:SetText(val)
	build.notesTab.lastContent = val
	build.notesTab.modFlag = true
	build.modFlag = true
	return val
end

function lab.summary()
	local equip = lab.getEquipment()
	local notables = lab.findNodes("", { allocated = true, type = "Notable", limit = 100 })
	local keystones = lab.findNodes("", { allocated = true, type = "Keystone", limit = 50 })
	local notableNames, keystoneNames = {}, {}
	for _, n in ipairs(notables) do notableNames[#notableNames + 1] = n.name .. " (" .. n.id .. ")" end
	for _, n in ipairs(keystones) do keystoneNames[#keystoneNames + 1] = n.name .. " (" .. n.id .. ")" end
	return {
		stats = lab.stats(),
		skillGroups = lab.getSkillGroups(),
		equipped = equip.equipped,
		poolCount = #equip.pool,
		keystones = keystoneNames,
		notables = notableNames,
		notes = lab.getNotes(),
	}
end

return lab
