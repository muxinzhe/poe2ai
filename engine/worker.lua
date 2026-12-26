-- Persistent headless JSON-RPC worker for PathOfBuilding-PoE2.
-- Protocol: strict NDJSON (one JSON object per line) over stdin/stdout.
-- All PoB/Lua diagnostics are redirected to stderr so stdout only carries protocol JSON.

local protoOut = io.stdout

local function writeStderr(msg)
	io.stderr:write(tostring(msg) .. "\n")
	io.stderr:flush()
end

local function redirectedPrint(...)
	local n = select("#", ...)
	local parts = {}
	for i = 1, n do
		parts[i] = tostring(select(i, ...))
	end
	writeStderr(table.concat(parts, "\t"))
end

local function redirectedConPrintf(fmt, ...)
	local ok, msg = pcall(string.format, tostring(fmt), ...)
	writeStderr(ok and msg or tostring(fmt))
end

-- Redirect stdout noise before loading HeadlessWrapper.lua
print = redirectedPrint
ConPrintf = redirectedConPrintf
io.write = function(...)
	return io.stderr:write(...)
end

local dkjson = require("dkjson")

dofile("HeadlessWrapper.lua")

-- Re-apply overrides in case Launch.lua / HeadlessWrapper.lua reassigned globals
print = redirectedPrint
ConPrintf = redirectedConPrintf
if type(ConPrintTable) == "function" then
	ConPrintTable = function(tbl, noRecurse)
		writeStderr("[ConPrintTable] " .. tostring(tbl))
	end
end

local BuildExportPoE2 = require("Modules.BuildExportPoE2")
local repoRoot = assert(arg[0]:match("^(.*)/engine/worker%.lua$"), "worker path must be absolute")
local createLocalizedDescriber = dofile(repoRoot .. "/engine/localized_describer.lua")
local locale = createLocalizedDescriber(arg[1] or (repoRoot .. "/data/localization/zh-rTW.json"))
if not locale.available then writeStderr("[localization] No compatible descriptor pack; using text fallback") end

-- JSON helpers
local ARRAY_META = { __jsontype = "array" }
local OBJECT_META = { __jsontype = "object" }

local function arr(t)
	return setmetatable(t or {}, ARRAY_META)
end

local function obj(t)
	return setmetatable(t or {}, OBJECT_META)
end

local function sendJSON(payload)
	local encoded, err = dkjson.encode(payload, { indent = false })
	if not encoded then
		local fallback = dkjson.encode({
			id = payload.id,
			ok = false,
			error = "JSON encode failed: " .. tostring(err),
		}, { indent = false })
		protoOut:write(fallback .. "\n")
	else
		protoOut:write(encoded .. "\n")
	end
	protoOut:flush()
end

local function safeNum(v)
	if type(v) ~= "number" then
		return 0
	end
	if v ~= v or v == math.huge or v == -math.huge then
		return 0
	end
	return v
end

local function stripColorCodes(s)
	if s == nil then
		return ""
	end
	local out = tostring(s)
	-- Consume exactly six hex digits: seven eats the next A-F/digit in the
	-- actual text, while five leaves a stray color digit in the stat line.
	out = out:gsub("%^x" .. string.rep("%x", 6), "")
	out = out:gsub("%^[0-9]", "")
	out = out:gsub("^%s+", ""):gsub("%s+$", "")
	return out
end

local function stripPoE2Markup(s)
	if s == nil then
		return ""
	end
	local out = tostring(s):gsub("\r\n", "\n"):gsub("\r", "\n")
	-- Repeatedly strip tags like <bold>{...}, <rgb(r,g,b)>{...}, <b>{...}
	for _ = 1, 8 do
		local nextOut = out:gsub("<[^<>{}]*>{([^{}]*)}", "%1")
		if nextOut == out then
			break
		end
		out = nextOut
	end
	out = out:gsub("<[^<>{}]*>{", ""):gsub("[{}]", "")
	return out
end

local function recalc()
	if build then
		build.buildFlag = true
	end
	runCallback("OnFrame")
end

local function exportXml()
	if not build then
		return ""
	end
	local xml = build:SaveDB("worker.xml")
	return type(xml) == "string" and xml or ""
end

local function getTreeVersion()
	if build and build.spec and build.spec.treeVersion then
		return tostring(build.spec.treeVersion)
	end
	if latestTreeVersion then
		return tostring(latestTreeVersion)
	end
	return ""
end

local function setCharacterLevel(level)
	local lvl = math.max(1, math.min(100, math.floor(tonumber(level) or 1)))
	build.characterLevel = lvl
	build.characterLevelAutoMode = false
	if build.controls and build.controls.characterLevel and build.controls.characterLevel.SetText then
		build.controls.characterLevel:SetText(tostring(lvl))
	end
	if build.configTab and build.configTab.UpdateLevel then
		build.configTab:UpdateLevel()
	end
	return lvl
end

local function extractStats()
	local o = (build and build.calcsTab and build.calcsTab.mainOutput) or {}
	return {
		-- Offence
		totalDPS = safeNum(o.TotalDPS),
		combinedDPS = safeNum(o.CombinedDPS),
		fullDPS = safeNum(o.FullDPS),
		averageDamage = safeNum(o.AverageDamage),
		speed = safeNum(o.Speed),
		critChance = safeNum(o.CritChance),
		critMultiplier = safeNum(o.CritMultiplier),
		hitChance = safeNum(o.HitChance),
		bleedDPS = safeNum(o.BleedDPS),
		igniteDPS = safeNum(o.IgniteDPS),
		poisonDPS = safeNum(o.PoisonDPS),
		-- Pools
		life = safeNum(o.Life),
		lifeUnreserved = safeNum(o.LifeUnreserved),
		mana = safeNum(o.Mana),
		manaUnreserved = safeNum(o.ManaUnreserved),
		spirit = safeNum(o.Spirit),
		spiritUnreserved = safeNum(o.SpiritUnreserved),
		energyShield = safeNum(o.EnergyShield),
		-- Attributes
		str = safeNum(o.Str),
		dex = safeNum(o.Dex),
		int = safeNum(o.Int),
		-- Defences
		armour = safeNum(o.Armour),
		evasion = safeNum(o.Evasion),
		blockChance = safeNum(o.BlockChance),
		physicalDamageReduction = safeNum(o.PhysicalDamageReduction),
		fireResist = safeNum(o.FireResist),
		coldResist = safeNum(o.ColdResist),
		lightningResist = safeNum(o.LightningResist),
		chaosResist = safeNum(o.ChaosResist),
		totalEHP = safeNum(o.TotalEHP),
		physicalMaxHit = safeNum(o.PhysicalMaximumHitTaken),
		fireMaxHit = safeNum(o.FireMaximumHitTaken),
		coldMaxHit = safeNum(o.ColdMaximumHitTaken),
		lightningMaxHit = safeNum(o.LightningMaximumHitTaken),
		chaosMaxHit = safeNum(o.ChaosMaximumHitTaken),
	}
end

local function computeDelta(before, after)
	return {
		combinedDPS = safeNum(after.combinedDPS - before.combinedDPS),
		totalDPS = safeNum(after.totalDPS - before.totalDPS),
		life = safeNum(after.life - before.life),
		energyShield = safeNum(after.energyShield - before.energyShield),
		mana = safeNum(after.mana - before.mana),
		spirit = safeNum(after.spirit - before.spirit),
		armour = safeNum(after.armour - before.armour),
		evasion = safeNum(after.evasion - before.evasion),
		fireResist = safeNum(after.fireResist - before.fireResist),
		coldResist = safeNum(after.coldResist - before.coldResist),
		lightningResist = safeNum(after.lightningResist - before.lightningResist),
		chaosResist = safeNum(after.chaosResist - before.chaosResist),
		totalEHP = safeNum(after.totalEHP - before.totalEHP),
	}
end

local VALID_RARITIES = {
	NORMAL = "NORMAL",
	MAGIC = "MAGIC",
	RARE = "RARE",
	UNIQUE = "UNIQUE",
	RELIC = "RELIC",
}

local function extractModLines(modLines, item, slotName)
	local out, details = {}, {}
	local previous
	if type(modLines) ~= "table" then
		return arr(out), arr(details)
	end
	for _, modLine in ipairs(modLines) do
		local line
		if type(modLine) == "table" then
			if itemLib and type(itemLib.formatModLine) == "function" and modLine.line then
				local ok, formatted = pcall(itemLib.formatModLine, modLine, nil, true)
				if ok and type(formatted) == "string" and formatted ~= "" then
					line = formatted
				end
			end
			if not line or line == "" then
				line = modLine.line
			end
		elseif type(modLine) == "string" then
			line = modLine
		end
		if line then
			local cleaned = stripColorCodes(line)
			if cleaned ~= "" then
				-- PoB's fractional statOrder identifies continuation lines of one
				-- logical modifier. Preserve that boundary instead of exporting
				-- two unrelated stats (each with a duplicate display prefix).
				local continuation = type(modLine) == "table" and previous
					and type(modLine.order) == "number" and type(previous.order) == "number"
					and modLine.order > previous.order
					and math.floor(modLine.order) == math.floor(previous.order)
					and modLine.bonded == previous.bonded
					and modLine.augmentType == previous.augmentType
					and modLine.disabled == previous.disabled
					and modLine.fromIdolUnlockSource == previous.fromIdolUnlockSource
				local raw = stripColorCodes(type(modLine) == "table" and modLine.line or modLine)
				if continuation then
					if modLine.bonded then
						cleaned = cleaned:gsub("^Bonded:%s*", "")
						raw = raw:gsub("^Bonded:%s*", "")
					end
					out[#out] = out[#out] .. "\n" .. cleaned
					details[#details].rawText = details[#details].rawText .. "\n" .. raw
				else
					out[#out + 1] = cleaned
					local detail = { rawText = raw, bonded = type(modLine) == "table" and modLine.bonded == true or false }
					if type(modLine) == "table" then
						detail.sourceType = modLine.augmentType
						detail.disabled = modLine.disabled == true
						if detail.bonded and slotName and not slotName:find("Swap", 1, true) then
							detail.conditionMet = item.activeBondedState == "all" or
								(item.activeBondedState == "idol" and modLine.augmentType == "Idol" and not modLine.fromIdolUnlockSource) or false
						end
					end
					details[#details + 1] = detail
				end
				previous = type(modLine) == "table" and modLine or nil
			end
		end
	end
	for index, detail in ipairs(details) do
		detail.text = out[index]
		if locale.available then
			local raw, formatted = detail.rawText, detail.text
			if detail.bonded then
				raw = raw:gsub("^Bonded:%s*", "")
				formatted = formatted:gsub("^Bonded:%s*", "")
			end
			local body, schema = locale.item(raw, formatted)
			if body then
				detail.translatedBody = body
				detail.schema = schema
				detail.translationSource = "schema"
				detail.packId = locale.packId
			end
		end
	end
	return arr(out), arr(details)
end

local function extractItem(item, slotName)
	local rarityRaw = tostring(item.rarity or ""):upper()
	local implicit, implicitDetails = extractModLines(item.implicitModLines, item, slotName)
	local explicit, explicitDetails = extractModLines(item.explicitModLines, item, slotName)
	local enchant, enchantDetails = extractModLines(item.enchantModLines, item, slotName)
	local rune, runeDetails = extractModLines(item.runeModLines, item, slotName)
	local info = {
		id = safeNum(item.id),
		name = stripColorCodes(item.name or item.baseName or "Unknown Item"),
		baseName = stripColorCodes(item.baseName or ""),
		type = stripColorCodes(item.type or (item.base and item.base.type) or ""),
		rarity = VALID_RARITIES[rarityRaw] or "UNKNOWN",
		raw = tostring(item.raw or ""),
		implicitMods = implicit,
		explicitMods = explicit,
		enchantMods = enchant,
		runeMods = rune,
		modifierDetails = { implicit = implicitDetails, explicit = explicitDetails, enchant = enchantDetails, rune = runeDetails },
		corrupted = item.corrupted == true,
	}
	if slotName and slotName ~= "" then
		info.slot = tostring(slotName)
	end
	if type(item.itemLevel) == "number" then
		info.itemLevel = safeNum(item.itemLevel)
	end
	if type(item.quality) == "number" then
		info.quality = safeNum(item.quality)
	end
	return info
end

local function resolveGemColor(gemData, grantedEffect)
	if grantedEffect then
		if grantedEffect.color == 1 then
			return "red"
		elseif grantedEffect.color == 2 then
			return "green"
		elseif grantedEffect.color == 3 then
			return "blue"
		end
	end
	if gemData then
		local r = tonumber(gemData.reqStr) or 0
		local g = tonumber(gemData.reqDex) or 0
		local b = tonumber(gemData.reqInt) or 0
		if r > g and r > b and r > 0 then
			return "red"
		elseif g > r and g > b and g > 0 then
			return "green"
		elseif b > r and b > g and b > 0 then
			return "blue"
		end
	end
	return "white"
end

local function extractGemTags(gemData, grantedEffect)
	local tags = {}
	local seen = {}
	local source = (gemData and gemData.tags) or (grantedEffect and grantedEffect.skillTypes)
	if type(gemData) == "table" and type(gemData.tags) == "table" then
		for k, v in pairs(gemData.tags) do
			if v == true and type(k) == "string" and k ~= "grants_active_skill" and not seen[k] then
				seen[k] = true
				tags[#tags + 1] = k
			end
		end
	end
	if #tags == 0 and type(gemData) == "table" and type(gemData.tagString) == "string" and gemData.tagString ~= "" then
		for part in gemData.tagString:gmatch("[^,]+") do
			local trimmed = part:gsub("^%s+", ""):gsub("%s+$", "")
			if trimmed ~= "" and not seen[trimmed] then
				seen[trimmed] = true
				tags[#tags + 1] = trimmed
			end
		end
	end
	if #tags == 0 and type(gemData) == "table" and type(gemData.gemType) == "string" and gemData.gemType ~= "" then
		tags[#tags + 1] = gemData.gemType
	end
	table.sort(tags)
	return arr(tags)
end

local function extractSkillGroups()
	local groups = {}
	local socketGroupList = (build and build.skillsTab and build.skillsTab.socketGroupList) or {}
	for gi, group in ipairs(socketGroupList) do
		local gems = {}
		for gemIdx, gem in ipairs(group.gemList or {}) do
			local gemData = gem.gemData
			local grantedEffect = gem.grantedEffect or (gemData and gemData.grantedEffect)
			local isSupport = false
			if grantedEffect and grantedEffect.support then
				isSupport = true
			end
			local name = ""
			for _, candidate in ipairs({ gem.nameSpec or "", (gemData and gemData.name) or "", (grantedEffect and grantedEffect.name) or "", "Unknown Gem" }) do
				name = stripColorCodes(candidate)
				if name ~= "" then break end
			end
			local gemInfo = {
				index = gemIdx,
				name = name,
				level = safeNum(gem.level),
				quality = safeNum(gem.quality),
				enabled = gem.enabled ~= false,
				isSupport = isSupport,
				removable = not (gemIdx == 1 and (group.source or group.sourceItem or group.sourceNode)),
				color = resolveGemColor(gemData, grantedEffect),
				tags = extractGemTags(gemData, grantedEffect),
			}
			if gem.gemId and gem.gemId ~= "" then
				gemInfo.gemId = tostring(gem.gemId)
			elseif gemData and gemData.id then
				gemInfo.gemId = tostring(gemData.id)
			end
			if gem.skillId and gem.skillId ~= "" then
				gemInfo.skillId = tostring(gem.skillId)
			elseif gemData and gemData.grantedEffectId then
				gemInfo.skillId = tostring(gemData.grantedEffectId)
			end
			if grantedEffect and type(grantedEffect.description) == "string" and grantedEffect.description ~= "" then
				gemInfo.description = stripColorCodes(grantedEffect.description)
			end
			local statText, statSections = {}, {}
			if grantedEffect and build and build.data and build.data.describeStats and calcLib and calcLib.buildSkillInstanceStats then
				for _, statSet in ipairs(grantedEffect.statSets or {}) do
					local sectionLines = {}
					local displayLines, descriptorTrace
					local okStats, stats = pcall(calcLib.buildSkillInstanceStats, gem, grantedEffect, statSet)
					if okStats and type(stats) == "table" and locale.available then
						displayLines, descriptorTrace = locale.describe(stats, statSet.statDescriptionScope)
					end
					if okStats and type(stats) == "table" then
						local okDesc, descriptions = pcall(build.data.describeStats, copyTable(stats), statSet.statDescriptionScope)
						if okDesc and type(descriptions) == "table" then
							for _, line in ipairs(descriptions) do
								if type(line) == "string" then
									local cleaned = stripColorCodes(line)
									if cleaned ~= "" then
										statText[#statText + 1] = cleaned
										sectionLines[#sectionLines + 1] = cleaned
									end
								end
							end
						end
					end
					if #sectionLines > 0 then
						local section = { label = stripColorCodes(statSet.label or ""), lines = arr(sectionLines),
							scope = statSet.statDescriptionScope, stats = obj(stats) }
						if displayLines then
							for index, line in ipairs(displayLines) do displayLines[index] = stripColorCodes(line) end
							section.displayLines = arr(displayLines)
							section.descriptors = arr(descriptorTrace)
							section.packId = locale.packId
						end
						statSections[#statSections + 1] = section
					end
				end
			end
			if #statText > 0 then
				gemInfo.statText = arr(statText)
				gemInfo.statSections = arr(statSections)
			end
			gems[#gems + 1] = gemInfo
		end

		local label = stripColorCodes(group.displayLabel or group.label or "")
		if label == "" and gems[1] then
			label = gems[1].name
		end
		local gInfo = {
			index = gi,
			label = label,
			enabled = group.enabled ~= false,
			includeInFullDPS = group.includeInFullDPS == true,
			mainActiveSkill = safeNum(group.mainActiveSkill) > 0 and safeNum(group.mainActiveSkill) or 1,
			gems = arr(gems),
		}
		if group.slot and group.slot ~= "" then
			gInfo.slot = tostring(group.slot)
		end
		groups[#groups + 1] = gInfo
	end
	return arr(groups)
end

local function extractAllocatedNodes()
	local ids = {}
	local modes = {}
	if build and build.spec and type(build.spec.allocNodes) == "table" then
		for nodeId, node in pairs(build.spec.allocNodes) do
			if type(nodeId) == "number" then
				ids[#ids + 1] = nodeId
				local specNode = (build.spec.nodes and build.spec.nodes[nodeId]) or node
				local mode = type(specNode) == "table" and tonumber(specNode.allocMode) or 0
				if mode and mode > 0 then
					modes[tostring(nodeId)] = mode
				end
			end
		end
	end
	table.sort(ids)
	return arr(ids), obj(modes)
end

local function extractEquipment()
	local equippedItems = {}
	local slotByItemId = {}
	local itemsTab = build and build.itemsTab
	if itemsTab and type(itemsTab.slots) == "table" and type(itemsTab.items) == "table" then
		local slotNames = {}
		for slotName, _ in pairs(itemsTab.slots) do
			slotNames[#slotNames + 1] = slotName
		end
		table.sort(slotNames)
		for _, slotName in ipairs(slotNames) do
			local slot = itemsTab.slots[slotName]
			if slot and slot.selItemId and slot.selItemId ~= 0 then
				local item = itemsTab.items[slot.selItemId]
				if item then
					equippedItems[slotName] = extractItem(item, slotName)
					if not slotByItemId[item.id] then
						slotByItemId[item.id] = slotName
					end
				end
			end
		end
	end

	local itemPool = {}
	if itemsTab and type(itemsTab.items) == "table" then
		local seen = {}
		for _, itemId in ipairs(itemsTab.itemOrderList or {}) do
			local item = itemsTab.items[itemId]
			if item and not seen[itemId] then
				seen[itemId] = true
				itemPool[#itemPool + 1] = extractItem(item, slotByItemId[itemId])
			end
		end
		local extraIds = {}
		for itemId, item in pairs(itemsTab.items) do
			if type(itemId) == "number" and item and not seen[itemId] then
				extraIds[#extraIds + 1] = itemId
			end
		end
		table.sort(extraIds)
		for _, itemId in ipairs(extraIds) do
			itemPool[#itemPool + 1] = extractItem(itemsTab.items[itemId], slotByItemId[itemId])
		end
	end

	return obj(equippedItems), arr(itemPool)
end

local function calculationOutput()
	local env = build.calcsTab and build.calcsTab.mainEnv
	local main = env and env.player and env.player.mainSkill
	local instance = main and main.activeEffect and main.activeEffect.srcInstance
	for gi, group in ipairs(build.skillsTab.socketGroupList) do
		for index, gem in ipairs(group.gemList or {}) do
			if gem == instance then return { groupIndex = gi, gemIndex = index }, gem, main.activeEffect.grantedEffect.id end
		end
	end
end

local function extractState(includeXml)
	local equippedItems, itemPool = extractEquipment()
	local allocatedNodeIds, allocatedNodeModes = extractAllocatedNodes()
	local spec = build and build.spec
	local notes = ""
	if build and build.notesTab and build.notesTab.controls and build.notesTab.controls.edit then
		notes = tostring(build.notesTab.controls.edit.buf or "")
	end
	local state = {
		buildName = stripColorCodes((build and build.buildName) or ""),
		className = stripColorCodes((spec and spec.curClassName) or ""),
		ascendClassName = stripColorCodes((spec and spec.curAscendClassName) or "None"),
		classId = safeNum(spec and spec.curClassId),
		ascendClassId = safeNum(spec and spec.curAscendClassId),
		level = math.max(1, safeNum(build and build.characterLevel)),
		treeVersion = getTreeVersion(),
		mainSocketGroup = math.max(1, safeNum(build and build.mainSocketGroup)),
		calculationOutput = calculationOutput(),
		allocatedNodeIds = allocatedNodeIds,
		allocatedNodeModes = allocatedNodeModes,
		stats = extractStats(),
		skillGroups = extractSkillGroups(),
		equippedItems = equippedItems,
		itemPool = itemPool,
		notes = notes,
	}
	if includeXml then
		state.xml = exportXml()
	end
	return state
end

local function findEquippedSlotForItemId(itemId)
	local itemsTab = build and build.itemsTab
	if not itemsTab or not itemsTab.slots then
		return ""
	end
	-- Prefer primary non-swap slots deterministically
	local slotNames = {}
	for slotName, slot in pairs(itemsTab.slots) do
		if slot and slot.selItemId == itemId then
			slotNames[#slotNames + 1] = slotName
		end
	end
	table.sort(slotNames)
	return slotNames[1] or ""
end

local function normalizePasteTextForPoB(pasteText)
	local lines = {}
	for line in tostring(pasteText or ""):gmatch("([^\r\n]+)") do
		local trimmed = line:gsub("^%s+", ""):gsub("%s+$", "")
		if trimmed ~= "" then
			if trimmed:match("^Label:%s*") or trimmed:match("^Slot:%s*") or trimmed:match("^Weapon Set:%s*") then
				lines[#lines + 1] = trimmed
			elseif trimmed:match("^skillId:%w+%s+.+%s+%d+/%d+%s+%u*%s*[%d%.]+") then
				lines[#lines + 1] = trimmed
			elseif trimmed:match("^.+%s+%d+/%d+%s+%u*%s*[%d%.]+") then
				lines[#lines + 1] = trimmed
			elseif trimmed:match("^.+%s+%d+/%d+$") then
				lines[#lines + 1] = trimmed .. " 1"
			elseif trimmed:match("^.+%s+%d+/%d+%s+%u+$") then
				lines[#lines + 1] = trimmed .. " 1"
			else
				lines[#lines + 1] = trimmed .. " 20/0 1"
			end
		end
	end
	return table.concat(lines, "\n")
end

-- Build reverse map from PoE2 .build inventory_id:slot_x -> PoB slotName
local function buildReverseSlotMap()
	local map = {}
	if data and type(data.buildFileInventorySlotMap) == "table" then
		for pobSlotName, mapping in pairs(data.buildFileInventorySlotMap) do
			if type(mapping) == "table" and mapping.id then
				local key = tostring(mapping.id) .. ":" .. tostring(mapping.slot_x or 0)
				map[key] = pobSlotName
			end
		end
	end
	return map
end

local function tryImportBuildFileItem(slotName, additionalText)
	if type(additionalText) ~= "string" or additionalText == "" then
		return false, "empty additional_text"
	end
	local plain = stripPoE2Markup(additionalText)
	local lines = {}
	for line in plain:gmatch("([^\n]+)") do
		local trimmed = line:gsub("^%s+", ""):gsub("%s+$", "")
		if trimmed ~= "" then
			lines[#lines + 1] = trimmed
		end
	end
	if #lines == 0 then
		return false, "no text lines after stripping markup"
	end

	local candidate
	if lines[1]:match("^Rarity:") or lines[1]:match("^Item Class:") then
		candidate = table.concat(lines, "\n")
	else
		candidate = "Rarity: RARE\n" .. table.concat(lines, "\n")
	end

	local ok = pcall(function()
		build.itemsTab:CreateDisplayItemFromRaw(candidate)
	end)
	if not ok or not build.itemsTab.displayItem or not build.itemsTab.displayItem.base then
		if build.itemsTab.SetDisplayItem then
			pcall(function() build.itemsTab:SetDisplayItem() end)
		end
		return false, "could not parse item base"
	end

	local newItem = build.itemsTab.displayItem
	build.itemsTab:AddDisplayItem(true)
	local slot = build.itemsTab.slots[slotName]
	if slot then
		slot:SetSelItemId(newItem.id)
		build.itemsTab:PopulateSlots()
		build.itemsTab:AddUndoState()
		build.buildFlag = true
	end
	return true
end

-- Command cache for tree data keyed by treeVersion
local treeDataCache = {}

local function mapTreeNodeType(node)
	if node.type == "OnlyImage" then
		return nil
	elseif node.type == "ClassStart" then
		return "classStart", false
	elseif node.type == "AscendClassStart" then
		return "classStart", true
	elseif node.type == "Keystone" then
		return "keystone", false
	elseif node.type == "Notable" then
		return "notable", false
	elseif node.type == "Socket" then
		return "jewel", false
	elseif node.type == "Mastery" then
		return "mastery", false
	elseif node.ascendancyName and node.ascendancyName ~= "" then
		return "ascendancy", false
	else
		return "normal", false
	end
end

local function buildTreeData()
	local spec = build and build.spec
	local tree = spec and spec.tree
	if not tree or not tree.nodes then
		error("Passive tree is not loaded")
	end
	local version = getTreeVersion()
	if treeDataCache[version] then
		return treeDataCache[version]
	end

	local included = {}
	for id, node in pairs(tree.nodes) do
		if type(id) == "number" and type(node) == "table" and node.x and node.y then
			local nodeType = mapTreeNodeType(node)
			if nodeType then
				included[id] = true
			end
		end
	end

	local minX, maxX = math.huge, -math.huge
	local minY, maxY = math.huge, -math.huge
	local nodeList = {}
	for id, _ in pairs(included) do
		local node = tree.nodes[id]
		local nodeType, isAscStart = mapTreeNodeType(node)
		local x = safeNum(node.x)
		local y = safeNum(node.y)
		if x < minX then minX = x end
		if x > maxX then maxX = x end
		if y < minY then minY = y end
		if y > maxY then maxY = y end

		local stats = {}
		local srcStats = node.sd or node.stats
		if type(srcStats) == "table" then
			for _, line in ipairs(srcStats) do
				if type(line) == "string" then
					local cleaned = stripColorCodes(line)
					if cleaned ~= "" then
						stats[#stats + 1] = cleaned
					end
				end
			end
		end

		local connections = {}
		local seenConn = {}
		local rawConns = node.linkedId
		if type(rawConns) == "table" then
			for _, cid in ipairs(rawConns) do
				local numId = tonumber(cid)
				if numId and included[numId] and numId ~= id and not seenConn[numId] then
					seenConn[numId] = true
					connections[#connections + 1] = numId
				end
			end
		elseif type(node.linked) == "table" then
			for _, other in ipairs(node.linked) do
				local numId = type(other) == "table" and tonumber(other.id) or nil
				if numId and included[numId] and numId ~= id and not seenConn[numId] then
					seenConn[numId] = true
					connections[#connections + 1] = numId
				end
			end
		end
		table.sort(connections)

		local entry = {
			id = id,
			name = stripColorCodes(node.name or ""),
			x = x,
			y = y,
			type = nodeType,
			stats = arr(stats),
			connections = arr(connections),
		}
		if locale.available then
			local localized = locale.node(version, id, entry.name, stats)
			if localized then
				entry.nameCn = localized.nameCn
				entry.statsCn = localized.statsCn and arr(localized.statsCn) or nil
				entry.translationSource = "catalogue"
			end
		end
		if node.stringId and node.stringId ~= "" then
			entry.stringId = tostring(node.stringId)
		end
		if node.ascendancyName and node.ascendancyName ~= "" then
			entry.ascendancyName = tostring(node.ascendancyName)
		end
		if isAscStart then
			entry.isAscendancyStart = true
		end
		if node.icon and node.icon ~= "" then
			entry.icon = tostring(node.icon)
		end
		nodeList[#nodeList + 1] = entry
	end
	table.sort(nodeList, function(a, b) return a.id < b.id end)

	local classes = {}
	if type(tree.classes) == "table" then
		local classIds = {}
		for cid, c in pairs(tree.classes) do
			if type(cid) == "number" and type(c) == "table" then
				classIds[#classIds + 1] = cid
			end
		end
		table.sort(classIds)
		for _, cid in ipairs(classIds) do
			local c = tree.classes[cid]
			local ascendancies = {}
			if type(c.classes) == "table" then
				local ascIds = {}
				for aid, a in pairs(c.classes) do
					if type(aid) == "number" and aid > 0 and type(a) == "table" then
						ascIds[#ascIds + 1] = aid
					end
				end
				table.sort(ascIds)
				for _, aid in ipairs(ascIds) do
					local a = c.classes[aid]
					local ascEntry = {
						id = aid,
						name = tostring(a.name or a.id or ""),
					}
					if a.internalId and a.internalId ~= "" then
						ascEntry.internalId = tostring(a.internalId)
					end
					ascendancies[#ascendancies + 1] = ascEntry
				end
			end
			local cEntry = {
				id = cid,
				name = tostring(c.name or ""),
				ascendancies = arr(ascendancies),
			}
			if type(c.startNodeId) == "number" then
				cEntry.startNodeId = c.startNodeId
			end
			classes[#classes + 1] = cEntry
		end
	end

	local result = {
		version = version,
		minX = safeNum(tree.min_x ~= nil and tree.min_x or minX),
		maxX = safeNum(tree.max_x ~= nil and tree.max_x or maxX),
		minY = safeNum(tree.min_y ~= nil and tree.min_y or minY),
		maxY = safeNum(tree.max_y ~= nil and tree.max_y or maxY),
		classes = arr(classes),
		nodes = arr(nodeList),
	}
	treeDataCache[version] = result
	return result
end

-- Command handlers
local handlers = {}

handlers.ping = function()
	return {
		pong = true,
		treeVersion = getTreeVersion(),
	}
end

handlers.new_build = function(params)
	params = params or {}
	newBuild()
	if params.name and params.name ~= "" then
		build.buildName = tostring(params.name)
	end
	if params.classId ~= nil then
		local cid = tonumber(params.classId)
		if cid and build.spec and build.spec.tree and build.spec.tree.classes and build.spec.tree.classes[cid] then
			build.spec:SelectClass(cid)
		end
	end
	if params.ascendClassId ~= nil then
		local aid = tonumber(params.ascendClassId)
		if aid and build.spec and build.spec.curClass and build.spec.curClass.classes and build.spec.curClass.classes[aid] then
			build.spec:SelectAscendClass(aid)
		end
	end
	if params.level ~= nil then
		setCharacterLevel(params.level)
	end
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.load_xml = function(params)
	if not params or type(params.xml) ~= "string" or params.xml == "" then
		error("xml is required")
	end
	loadBuildFromXML(params.xml, params.name)
	if params.name and params.name ~= "" then
		build.buildName = tostring(params.name)
	end
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.import_character_json = function(params)
	if not params or type(params.json) ~= "string" or params.json == "" then
		error("json is required")
	end
	local decoded, _, err = dkjson.decode(params.json)
	if type(decoded) ~= "table" then
		error("Invalid character JSON: " .. tostring(err or "not a JSON object"))
	end
	local charData = (type(decoded.character) == "table") and decoded.character or decoded

	-- Default missing sub-tables so PoB ImportTab doesn't error on partial API payloads
	charData.equipment = type(charData.equipment) == "table" and charData.equipment or {}
	charData.skills = type(charData.skills) == "table" and charData.skills or {}
	charData.jewels = type(charData.jewels) == "table" and charData.jewels or {}
	charData.passives = type(charData.passives) == "table" and charData.passives or {}
	charData.passives.hashes = type(charData.passives.hashes) == "table" and charData.passives.hashes or {}
	charData.passives.specialisations = type(charData.passives.specialisations) == "table" and charData.passives.specialisations or {}
	charData.passives.skill_overrides = type(charData.passives.skill_overrides) == "table" and charData.passives.skill_overrides or {}
	charData.passives.jewel_data = type(charData.passives.jewel_data) == "table" and charData.passives.jewel_data or {}
	charData.passives.quest_stats = type(charData.passives.quest_stats) == "table" and charData.passives.quest_stats or {}
	charData.level = tonumber(charData.level) or 1
	charData.name = charData.name or params.name or "Imported Character"
	charData.league = charData.league or ""

	newBuild()
	if build.importTab and build.importTab.controls then
		if build.importTab.controls.charImportItemsClearItems then
			build.importTab.controls.charImportItemsClearItems.state = true
		end
		if build.importTab.controls.charImportItemsClearSkills then
			build.importTab.controls.charImportItemsClearSkills.state = true
		end
		if build.importTab.controls.charImportTreeClearJewels then
			build.importTab.controls.charImportTreeClearJewels.state = true
		end
	end

	build.importTab:ImportItemsAndSkills(charData)
	build.importTab:ImportPassiveTreeAndJewels(charData)

	build.buildName = (params.name and params.name ~= "") and tostring(params.name) or tostring(charData.name)
	setCharacterLevel(charData.level)
	if #build.skillsTab.socketGroupList > 0 and (not build.mainSocketGroup or build.mainSocketGroup < 1 or build.mainSocketGroup > #build.skillsTab.socketGroupList) then
		build.mainSocketGroup = 1
	end
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.import_build_file = function(params)
	if not params or type(params.json) ~= "string" or params.json == "" then
		error("json is required")
	end
	local tbl, _, err = dkjson.decode(params.json)
	if type(tbl) ~= "table" then
		error("Invalid .build JSON: " .. tostring(err or "not a JSON object"))
	end

	newBuild()
	build.buildName = (params.name and params.name ~= "") and tostring(params.name)
		or (type(tbl.name) == "string" and tbl.name ~= "" and tbl.name)
		or "Imported Build"

	local warnings = {}

	local okTree, unknownPassives, disconnected = pcall(BuildExportPoE2.ImportTree, build.spec, tbl)
	if not okTree then
		warnings[#warnings + 1] = "Passive tree import error: " .. tostring(unknownPassives)
	else
		if type(unknownPassives) == "table" and #unknownPassives > 0 then
			warnings[#warnings + 1] = "Unknown passive IDs: " .. tostring(#unknownPassives)
		end
		if type(disconnected) == "number" and disconnected > 0 then
			warnings[#warnings + 1] = "Disconnected passive nodes: " .. tostring(disconnected)
		end
	end

	local skillSet = build.skillsTab.skillSets[build.skillsTab.activeSkillSetId]
	local okSkills, unknownGems = pcall(BuildExportPoE2.ImportSkills, build.skillsTab, skillSet, tbl)
	if not okSkills then
		warnings[#warnings + 1] = "Skills import error: " .. tostring(unknownGems)
	elseif type(unknownGems) == "table" and #unknownGems > 0 then
		warnings[#warnings + 1] = "Unknown gem IDs: " .. tostring(#unknownGems)
	end

	if #build.skillsTab.socketGroupList > 0 then
		build.mainSocketGroup = 1
	end

	if type(tbl.inventory_slots) == "table" then
		local reverseSlotMap = buildReverseSlotMap()
		for _, slotEntry in ipairs(tbl.inventory_slots) do
			if type(slotEntry) == "table" and type(slotEntry.additional_text) == "string" and slotEntry.additional_text ~= "" then
				local key = tostring(slotEntry.inventory_id or "") .. ":" .. tostring(slotEntry.slot_x or 0)
				local pobSlotName = reverseSlotMap[key]
				if pobSlotName then
					local imported, reason = tryImportBuildFileItem(pobSlotName, slotEntry.additional_text)
					if not imported then
						warnings[#warnings + 1] = "Skipped item in " .. pobSlotName .. ": " .. tostring(reason)
					end
				end
			end
		end
	end

	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
		warnings = arr(warnings),
	}
end

handlers.export_xml = function()
	return {
		xml = exportXml(),
	}
end

handlers.export_build_file = function(params)
	params = params or {}
	local metadata = {
		name = params.name,
		author = params.author,
		description = params.description,
	}
	local selection = {
		specIndex = (build.treeTab and build.treeTab.activeSpec) or 1,
		skillSetId = (build.skillsTab and build.skillsTab.activeSkillSetId) or 1,
		itemSetId = (build.itemsTab and build.itemsTab.activeItemSetId) or 1,
	}
	-- Guard against upstream BuildExportPoE2.lua nil-index when a gem lacks gemData/grantedEffect
	local skillSet = build.skillsTab and build.skillsTab.skillSets and build.skillsTab.skillSets[selection.skillSetId]
	local savedGemLists = {}
	if skillSet and type(skillSet.socketGroupList) == "table" then
		for gi, group in ipairs(skillSet.socketGroupList) do
			if type(group.gemList) == "table" then
				local hasBad = false
				for _, gem in ipairs(group.gemList) do
					if not (gem.gemData and gem.gemData.grantedEffect) then
						hasBad = true
						break
					end
				end
				if hasBad then
					savedGemLists[gi] = group.gemList
					local filtered = {}
					for _, gem in ipairs(group.gemList) do
						if gem.gemData and gem.gemData.grantedEffect then
							filtered[#filtered + 1] = gem
						end
					end
					group.gemList = filtered
				end
			end
		end
	end
	local okExport, json, err = pcall(BuildExportPoE2.Export, build, metadata, selection)
	if skillSet and type(skillSet.socketGroupList) == "table" then
		for gi, origList in pairs(savedGemLists) do
			skillSet.socketGroupList[gi].gemList = origList
		end
	end
	if not okExport then
		error(tostring(json))
	end
	if not json then
		error(tostring(err or "Failed to export .build file"))
	end
	-- Guarantee top-level list fields serialize as JSON arrays `[]` even when empty
	local decoded = dkjson.decode(json)
	if type(decoded) == "table" then
		local modified = false
		for _, key in ipairs({ "passives", "skills", "inventory_slots" }) do
			if type(decoded[key]) == "table" then
				if next(decoded[key]) == nil then
					modified = true
				end
				setmetatable(decoded[key], ARRAY_META)
			end
		end
		if type(decoded.skills) == "table" then
			for _, sk in ipairs(decoded.skills) do
				if type(sk) == "table" and type(sk.support_skills) == "table" then
					setmetatable(sk.support_skills, ARRAY_META)
				end
			end
		end
		if modified then
			json = dkjson.encode(decoded, { indent = true, level = 0 }) or json
		end
	end

	local defaultDir = BuildExportPoE2.DefaultDir()
	local fullPath = BuildExportPoE2.BuildPath(metadata.name or build.buildName, getTreeVersion())
	local filename = fullPath:match("([^/\\]+)$") or "build.build"
	return {
		json = json,
		filename = filename,
		defaultDir = defaultDir,
	}
end

handlers.get_state = function(params)
	params = params or {}
	return extractState(params.includeXml == true)
end

handlers.set_level = function(params)
	if not params or params.level == nil then
		error("level is required")
	end
	setCharacterLevel(params.level)
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.set_notes = function(params)
	params = params or {}
	local text = tostring(params.notes or "")
	assert(build and build.notesTab and build.notesTab.controls and build.notesTab.controls.edit, "NotesTab is not available")
	build.notesTab.controls.edit:SetText(text)
	build.notesTab.lastContent = text
	build.notesTab.modFlag = true
	build.modFlag = true
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.set_main_skill = function(params)
	local idx = params and tonumber(params.index)
	local count = (build.skillsTab and build.skillsTab.socketGroupList and #build.skillsTab.socketGroupList) or 0
	if not idx or idx < 1 or idx > count then
		error("Invalid main skill group index: " .. tostring(params and params.index))
	end
	build.mainSocketGroup = math.floor(idx)
	if build.controls and build.controls.mainSocketGroup then
		build.controls.mainSocketGroup.selIndex = build.mainSocketGroup
	end
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.toggle_passive = function(params)
	local nodeId = params and tonumber(params.nodeId)
	if not nodeId then
		error("nodeId is required")
	end
	local node = build.spec and build.spec.nodes and build.spec.nodes[nodeId]
	if not node then
		error("Unknown passive node ID: " .. tostring(nodeId))
	end
	local requestedMode = params and tonumber(params.allocMode) or 0
	if requestedMode ~= 1 and requestedMode ~= 2 then
		requestedMode = 0
	end

	local prevMode = build.spec.allocMode or 0
	build.spec.allocMode = requestedMode

	local okToggle, toggleErr = pcall(function()
		if build.spec.allocNodes[nodeId] then
			if not node.depends then
				build.spec:BuildAllDependsAndPaths()
			end
			build.spec:DeallocNode(node)
		else
			if prevMode ~= requestedMode or not node.path then
				build.spec:BuildAllDependsAndPaths()
			end
			local ok = pcall(function()
				build.spec:AllocNode(node)
			end)
			if not ok or not build.spec.allocNodes[nodeId] then
				-- Fallback direct allocation when disconnected or missing parent assertions
				node.alloc = true
				local globalOnly = node.ascendancyName or node.type == "Keystone" or node.type == "Socket" or node.containJewelSocket
				node.allocMode = globalOnly and 0 or requestedMode
				if node.isAttribute then
					build.spec:SwitchAttributeNode(node.id, build.spec.attributeIndex or 1)
				elseif node.isMultipleChoiceVariant and not build.spec.hashOverrides[node.id] and node.options and node.options[1] then
					build.spec:SwitchVariantNode(node.id, node.options[1].effectId)
				end
				build.spec.allocNodes[node.id] = node
				build.spec:BuildAllDependsAndPaths()
			end
		end
	end)
	build.spec.allocMode = prevMode
	if not okToggle then
		error(toggleErr)
	end

	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

local function listValidSlotsForItem(item)
	local nonSwap, swapSlots = {}, {}
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		if not slot.nodeId and slot:IsShown() and build.itemsTab:IsItemValidForSlot(item, slot.slotName) then
			if slot.slotName:find("Swap", 1, true) ~= nil then
				swapSlots[#swapSlots + 1] = slot.slotName
			else
				nonSwap[#nonSwap + 1] = slot.slotName
			end
		end
	end
	if #nonSwap > 0 then
		return arr(nonSwap)
	end
	return arr(swapSlots)
end

local function resolveTargetSlotForItem(item, explicitSlot, preferEmpty)
	if type(explicitSlot) == "string" and explicitSlot ~= "" then
		local slot = build.itemsTab.slots[explicitSlot]
		if not slot then
			error("Unknown slot: " .. explicitSlot)
		end
		return slot
	end

	local primarySlotName = item.GetPrimarySlot and item:GetPrimarySlot() or nil
	local emptyPrimary, emptyOther, fallbackNonSwap, fallbackAny
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		if not slot.nodeId and slot:IsShown() and build.itemsTab:IsItemValidForSlot(item, slot.slotName) then
			local isSwap = slot.slotName:find("Swap", 1, true) ~= nil
			if preferEmpty and slot.selItemId == 0 and not isSwap then
				if primarySlotName and slot.slotName == primarySlotName then
					emptyPrimary = slot
					break
				elseif not emptyOther then
					emptyOther = slot
				end
			end
			if not isSwap and not fallbackNonSwap then
				fallbackNonSwap = slot
			end
			if not fallbackAny then
				fallbackAny = slot
			end
		end
	end

	local primarySlot = primarySlotName and build.itemsTab.slots[primarySlotName] or nil
	if primarySlot and not primarySlot.nodeId and primarySlot:IsShown() and build.itemsTab:IsItemValidForSlot(item, primarySlot.slotName) then
		return emptyPrimary or emptyOther or primarySlot
	end
	return emptyPrimary or emptyOther or fallbackNonSwap or fallbackAny
end

handlers.import_item = function(params)
	if not params or type(params.rawText) ~= "string" or params.rawText == "" then
		error("rawText is required")
	end
	local rawText = params.rawText:gsub("\r\n", "\n"):gsub("\r", "\n")
	rawText = rawText:gsub("^%s+", ""):gsub("%s+$", "")

	local before = extractStats()
	build.itemsTab:CreateDisplayItemFromRaw(rawText)
	local newItem = build.itemsTab.displayItem
	if not newItem or not newItem.base then
		if build.itemsTab.SetDisplayItem then
			pcall(function() build.itemsTab:SetDisplayItem() end)
		end
		error("Failed to parse item raw text")
	end

	local equip = params.equip ~= false
	local explicitSlot = (type(params.slotName) == "string" and params.slotName ~= "") and params.slotName or nil

	-- Always add without PoB's empty-slot-only auto-equip so we handle slot selection consistently
	build.itemsTab:AddDisplayItem(true)

	local equippedSlot = ""
	if equip then
		local targetSlot = resolveTargetSlotForItem(newItem, explicitSlot, true)
		if targetSlot then
			targetSlot:SetSelItemId(newItem.id)
			build.itemsTab:PopulateSlots()
			build.itemsTab:AddUndoState()
			build.buildFlag = true
			equippedSlot = targetSlot.slotName
		end
	end

	recalc()
	if equip and equippedSlot == "" then
		equippedSlot = findEquippedSlotForItemId(newItem.id)
	end
	local after = extractStats()
	local delta = computeDelta(before, after)

	return {
		item = extractItem(newItem, equippedSlot ~= "" and equippedSlot or nil),
		equippedSlot = equippedSlot,
		state = extractState(false),
		before = before,
		after = after,
		delta = delta,
		xml = exportXml(),
	}
end

handlers.compare_item = function(params)
	local itemId = params and tonumber(params.itemId)
	if not itemId then
		error("itemId is required")
	end
	local item = build.itemsTab and build.itemsTab.items and build.itemsTab.items[itemId]
	if not item then
		error("Item not found: " .. tostring(itemId))
	end

	local explicitSlot = (type(params.slotName) == "string" and params.slotName ~= "") and params.slotName or nil
	local candidateSlots = listValidSlotsForItem(item)
	local targetSlot = resolveTargetSlotForItem(item, explicitSlot, false)
	if not targetSlot then
		error("No valid equipment slot found for item: " .. tostring(itemId))
	end

	local before = extractStats()
	local prevTargetItemId = targetSlot.selItemId or 0
	local currentItemObj = prevTargetItemId > 0 and build.itemsTab.items[prevTargetItemId] or nil
	local currentItem = currentItemObj and extractItem(currentItemObj, targetSlot.slotName) or json.null

	-- Snapshot any other slots that currently hold itemId so rollback is exact
	local displacedSlots = {}
	for _, slot in pairs(build.itemsTab.slots) do
		if slot ~= targetSlot and slot.selItemId == itemId then
			displacedSlots[#displacedSlots + 1] = slot
		end
	end

	local after, candidateExtracted
	local okCompare, compareErr = pcall(function()
		for _, slot in ipairs(displacedSlots) do
			slot:SetSelItemId(0)
		end
		targetSlot:SetSelItemId(itemId)
		build.itemsTab:PopulateSlots()
		recalc()
		after = extractStats()
		candidateExtracted = extractItem(item, targetSlot.slotName)
	end)

	-- Always roll back so compare never mutates the active build
	targetSlot:SetSelItemId(prevTargetItemId)
	for _, slot in ipairs(displacedSlots) do
		slot:SetSelItemId(itemId)
	end
	build.itemsTab:PopulateSlots()
	recalc()

	if not okCompare then
		error(compareErr)
	end

	return {
		item = candidateExtracted or extractItem(item, targetSlot.slotName),
		currentItem = currentItem,
		targetSlot = targetSlot.slotName,
		candidateSlots = candidateSlots,
		before = before,
		after = after,
		delta = computeDelta(before, after),
	}
end

handlers.equip_item = function(params)
	local itemId = params and tonumber(params.itemId)
	if not itemId then
		error("itemId is required")
	end
	local item = build.itemsTab and build.itemsTab.items and build.itemsTab.items[itemId]
	if not item then
		error("Item not found: " .. tostring(itemId))
	end

	local targetSlot
	if type(params.slotName) == "string" and params.slotName ~= "" then
		targetSlot = build.itemsTab.slots[params.slotName]
		if not targetSlot then
			error("Unknown slot: " .. params.slotName)
		end
	else
		local fallbackSlot
		for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
			if not slot.nodeId and slot:IsShown() and build.itemsTab:IsItemValidForSlot(item, slot.slotName) then
				if slot.selItemId == 0 then
					targetSlot = slot
					break
				elseif not fallbackSlot then
					fallbackSlot = slot
				end
			end
		end
		targetSlot = targetSlot or fallbackSlot
		if not targetSlot then
			error("No valid equipment slot found for item: " .. tostring(itemId))
		end
	end

	-- Remove from any other non-jewel slot currently holding this item
	for _, slot in pairs(build.itemsTab.slots) do
		if slot ~= targetSlot and slot.selItemId == itemId then
			slot:SetSelItemId(0)
		end
	end
	targetSlot:SetSelItemId(itemId)
	build.itemsTab:PopulateSlots()
	build.itemsTab:AddUndoState()
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.remove_item = function(params)
	local itemId = params and tonumber(params.itemId)
	if not itemId then
		error("itemId is required")
	end
	local item = build.itemsTab and build.itemsTab.items and build.itemsTab.items[itemId]
	if not item then
		error("Item not found: " .. tostring(itemId))
	end
	build.itemsTab:DeleteItem(item)
	build.itemsTab:PopulateSlots()
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.toggle_skill_group = function(params)
	local idx = params and tonumber(params.index)
	local group = idx and build.skillsTab and build.skillsTab.socketGroupList and build.skillsTab.socketGroupList[idx]
	if not group then
		error("Skill group not found: " .. tostring(params and params.index))
	end
	group.enabled = params.enabled == true
	build.skillsTab:ProcessSocketGroup(group)
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.toggle_gem = function(params)
	local groupIdx = params and tonumber(params.groupIndex)
	local gemIdx = params and tonumber(params.gemIndex)
	local group = groupIdx and build.skillsTab and build.skillsTab.socketGroupList and build.skillsTab.socketGroupList[groupIdx]
	if not group then
		error("Skill group not found: " .. tostring(params and params.groupIndex))
	end
	local gem = gemIdx and group.gemList and group.gemList[gemIdx]
	if not gem then
		error("Gem not found: " .. tostring(params and params.gemIndex))
	end
	gem.enabled = params.enabled == true
	build.skillsTab:ProcessSocketGroup(group)
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

local function isSupportGem(gem)
	local effect = gem.grantedEffect or (gem.gemData and gem.gemData.grantedEffect)
	return effect and effect.support == true
end

local function requireGem(reference)
	if type(reference) ~= "table" then error("Gem reference is required") end
	local gi, index = reference.groupIndex, reference.gemIndex
	if type(gi) ~= "number" or gi < 1 or gi % 1 ~= 0 or type(index) ~= "number" or index < 1 or index % 1 ~= 0 then
		error("Gem indices must be positive integers")
	end
	local group = build.skillsTab.socketGroupList[gi]
	local gem = group and group.gemList[index]
	if not gem then error("Gem not found") end
	return group, gem
end

local function selectOutputGem(group, gem, preferredEffect)
	for index, entry in ipairs(build.skillsTab.socketGroupList) do
		if entry == group then build.mainSocketGroup = index; break end
	end
	group.mainActiveSkill = 1
	if build.controls.mainSocketGroup then build.controls.mainSocketGroup.selIndex = build.mainSocketGroup end
	recalc()
	local selectedIndex
	for index, skill in ipairs(group.displaySkillList or {}) do
		if skill.activeEffect and skill.activeEffect.srcInstance == gem then
			selectedIndex = selectedIndex or index
			if skill.activeEffect.grantedEffect.id == preferredEffect then selectedIndex = index; break end
		end
	end
	if not selectedIndex then error("This gem has no calculable active skill in the current setup") end
	group.mainActiveSkill, group.mainActiveSkillCalcs = selectedIndex, selectedIndex
	recalc()
end

handlers.configure_calculation = function(params)
	local outputGroup, outputGem = requireGem(params and params.output)
	if isSupportGem(outputGem) then error("Output must be an active skill, not a support") end
	if type(params.enabledSkills) ~= "table" then error("enabledSkills must be an array") end
	local selected = {}
	for _, reference in ipairs(params.enabledSkills) do
		local _, gem = requireGem(reference)
		if isSupportGem(gem) then error("Select active skills; linked supports are applied automatically") end
		selected[gem] = true
	end
	if not selected[outputGem] then error("Output skill must be included in enabledSkills") end
	local _, previousGem, previousEffect = calculationOutput()
	local snapshot, name = exportXml(), build.buildName
	local ok, err = pcall(function()
		for _, group in ipairs(build.skillsTab.socketGroupList) do
			local enabled = false
			for _, gem in ipairs(group.gemList) do
				gem.enabled = isSupportGem(gem) or selected[gem] == true
				if selected[gem] then enabled = true end
			end
			group.enabled = enabled
			group.includeInFullDPS = enabled
			build.skillsTab:ProcessSocketGroup(group)
		end
		selectOutputGem(outputGroup, outputGem, previousGem == outputGem and previousEffect or nil)
	end)
	if not ok then loadBuildFromXML(snapshot, name); recalc(); error(err) end
	return { state = extractState(false), xml = exportXml() }
end

handlers.remove_gem = function(params)
	local group, gem = requireGem(params)
	if params.gemIndex == 1 and (group.source or group.sourceItem or group.sourceNode) then
		error("This skill is granted by equipment or a passive; remove its source instead")
	end
	local _, preferred, preferredEffect = calculationOutput()
	local snapshot, name = exportXml(), build.buildName
	local ok, err = pcall(function()
		table.remove(group.gemList, params.gemIndex)
		if #group.gemList == 0 then
			table.remove(build.skillsTab.socketGroupList, params.groupIndex)
			if build.skillsTab.displayGroup == group then build.skillsTab.displayGroup = nil end
		else
			build.skillsTab:ProcessSocketGroup(group)
		end
		local fallbackGroup, fallbackGem
		for _, entry in ipairs(build.skillsTab.socketGroupList) do
			for _, candidate in ipairs(entry.gemList) do
				local effect = candidate.grantedEffect or (candidate.gemData and candidate.gemData.grantedEffect)
				if effect and not effect.support and (not fallbackGem or candidate == preferred) then
					fallbackGroup, fallbackGem = entry, candidate
				end
			end
		end
		if fallbackGem then
			fallbackGroup.enabled, fallbackGem.enabled = true, true
			if fallbackGem ~= preferred then fallbackGroup.includeInFullDPS = true end
			selectOutputGem(fallbackGroup, fallbackGem, fallbackGem == preferred and preferredEffect or nil)
		else
			build.mainSocketGroup = 1
			recalc()
		end
	end)
	if not ok then loadBuildFromXML(snapshot, name); recalc(); error(err) end
	return { state = extractState(false), xml = exportXml() }
end

local function resolveGemData(nameOrId)
	local q = tostring(nameOrId or ""):gsub("^%s+", ""):gsub("%s+$", "")
	if q == "" then
		error("gemName is required")
	end
	local qLower = q:lower()
	if data.gems and data.gems[q] then
		local g = data.gems[q]
		return { gemId = g.id, skillId = g.grantedEffectId, nameSpec = g.nameSpec or g.name, maxLevel = safeNum(g.naturalMaxLevel or 20) }
	end
	if data.skills and data.skills[q] then
		local s = data.skills[q]
		return { gemId = data.gemForSkill and data.gemForSkill[s], skillId = s.id, nameSpec = s.name, maxLevel = 20 }
	end
	for _, g in pairs((data and data.gems) or {}) do
		if (g.name and g.name:lower() == qLower)
			or (g.nameSpec and g.nameSpec:lower() == qLower)
			or (g.grantedEffectId and g.grantedEffectId:lower() == qLower)
			or (g.id and g.id:lower() == qLower) then
			return { gemId = g.id, skillId = g.grantedEffectId, nameSpec = g.nameSpec or g.name, maxLevel = safeNum(g.naturalMaxLevel or 20) }
		end
	end
	for _, s in pairs((data and data.skills) or {}) do
		if s.name and s.name:lower() == qLower then
			return { gemId = data.gemForSkill and data.gemForSkill[s], skillId = s.id, nameSpec = s.name, maxLevel = 20 }
		end
	end
	error("Unknown gem: " .. tostring(nameOrId))
end

handlers.upsert_gem = function(params)
	params = params or {}
	local groupIndex = tonumber(params.groupIndex)
	local list = build and build.skillsTab and build.skillsTab.socketGroupList or {}
	local group = groupIndex and list[math.floor(groupIndex)]
	if not group then
		error("Invalid socket group index: " .. tostring(params.groupIndex))
	end
	local gemIndex = params.gemIndex ~= nil and math.floor(tonumber(params.gemIndex) or 0) or nil
	if gemIndex ~= nil then
		if gemIndex < 1 or gemIndex > #group.gemList then
			error("Invalid gem index: " .. tostring(params.gemIndex))
		end
		if gemIndex == 1 and (group.source or group.sourceItem or group.sourceNode) then
			error("This skill is granted by equipment or a passive and cannot be replaced")
		end
	end

	local resolved = resolveGemData(params.gemName)
	local existing = gemIndex and group.gemList[gemIndex] or nil
	local defaultLevel = (existing and safeNum(existing.level) > 0) and safeNum(existing.level) or (resolved.maxLevel > 0 and resolved.maxLevel or 20)
	local level = params.level ~= nil and math.max(1, math.floor(tonumber(params.level) or defaultLevel)) or defaultLevel
	local quality = params.quality ~= nil and math.max(0, math.floor(tonumber(params.quality) or 0)) or (existing and safeNum(existing.quality) or 0)

	local _, preferred, preferredEffect = calculationOutput()
	local snapshot, name = exportXml(), build.buildName
	local ok, err = pcall(function()
		local newGem = {
			nameSpec = resolved.nameSpec,
			gemId = resolved.gemId,
			skillId = resolved.skillId,
			level = level,
			quality = quality,
			enabled = existing and (existing.enabled ~= false) or true,
			enableGlobal1 = true,
			enableGlobal2 = false,
			count = existing and safeNum(existing.count) > 0 and safeNum(existing.count) or 1,
			statSet = { index = 1 },
			statSetCalcs = { index = 1 },
		}
		if gemIndex then
			group.gemList[gemIndex] = newGem
		else
			group.gemList[#group.gemList + 1] = newGem
		end
		build.skillsTab:ProcessSocketGroup(group)
		recalc()
		if preferred and (not existing or preferred ~= existing) then
			-- Keep existing calculation output gem intact if it wasn't replaced
			for _, entry in ipairs(build.skillsTab.socketGroupList) do
				for _, candidate in ipairs(entry.gemList) do
					if candidate == preferred then
						pcall(selectOutputGem, entry, candidate, preferredEffect)
						return
					end
				end
			end
		end
	end)
	if not ok then loadBuildFromXML(snapshot, name); recalc(); error(err) end
	return { state = extractState(false), xml = exportXml() }
end

local supportStatCache = {}

local function getSupportStatLines(gemId, gemData, grantedEffect)
	local cached = supportStatCache[gemId]
	if cached then
		return cached.statText, cached.statTextCn
	end
	local statText = {}
	local statTextCn = {}
	local hasCn = false
	if grantedEffect and build and build.data and build.data.describeStats and calcLib and calcLib.buildSkillInstanceStats then
		local fakeInst = {
			level = math.max(1, safeNum(gemData.naturalMaxLevel or 1)),
			quality = 0,
			gemData = gemData,
			grantedEffect = grantedEffect,
		}
		for _, statSet in ipairs(grantedEffect.statSets or {}) do
			local okStats, stats = pcall(calcLib.buildSkillInstanceStats, fakeInst, grantedEffect, statSet)
			if okStats and type(stats) == "table" then
				local displayLines
				if locale.available then
					displayLines = locale.describe(stats, statSet.statDescriptionScope)
				end
				local okDesc, descriptions = pcall(build.data.describeStats, copyTable(stats), statSet.statDescriptionScope)
				if okDesc and type(descriptions) == "table" then
					for _, line in ipairs(descriptions) do
						if type(line) == "string" then
							local cleaned = stripColorCodes(line)
							if cleaned ~= "" then
								statText[#statText + 1] = cleaned
							end
						end
					end
				end
				if type(displayLines) == "table" and #displayLines > 0 then
					for _, line in ipairs(displayLines) do
						if type(line) == "string" then
							local cleaned = stripColorCodes(line)
							if cleaned ~= "" then
								statTextCn[#statTextCn + 1] = cleaned
								hasCn = true
							end
						end
					end
				end
			end
		end
	end
	local result = {
		statText = statText,
		statTextCn = hasCn and statTextCn or nil,
	}
	supportStatCache[gemId] = result
	return result.statText, result.statTextCn
end

local function extractOutputDPS(out)
	if type(out) ~= "table" then return 0 end
	local combined = safeNum(out.CombinedDPS)
	if combined > 0 then return combined end
	local total = safeNum(out.TotalDPS)
	if total > 0 then return total end
	if type(out.Minion) == "table" then
		local minionCombined = safeNum(out.Minion.CombinedDPS)
		if minionCombined > 0 then return minionCombined end
		local minionTotal = safeNum(out.Minion.TotalDPS)
		if minionTotal > 0 then return minionTotal end
	end
	return 0
end

handlers.get_support_options = function(params)
	params = params or {}
	local groupIndex = tonumber(params.groupIndex)
	local list = build and build.skillsTab and build.skillsTab.socketGroupList or {}
	local group = groupIndex and list[math.floor(groupIndex)]
	if not group then
		error("Invalid socket group index: " .. tostring(params.groupIndex))
	end
	groupIndex = math.floor(groupIndex)

	local gemIndex = params.gemIndex ~= nil and math.floor(tonumber(params.gemIndex) or 0) or nil
	if gemIndex ~= nil and (gemIndex < 1 or gemIndex > #group.gemList) then
		error("Invalid gem index: " .. tostring(params.gemIndex))
	end

	-- Track current gem, other supports in this group, and supports used in other groups
	local currentGem = gemIndex and group.gemList[gemIndex] or nil
	local currentGemId = currentGem and currentGem.gemId or nil
	local currentSkillId = currentGem and currentGem.skillId or nil
	local currentNameLower = currentGem and tostring(currentGem.nameSpec or ""):lower() or nil

	local inGroupById, inGroupByName = {}, {}
	local usedElsewhereById, usedElsewhereByName = {}, {}
	for gi, g in ipairs(list) do
		for ji, inst in ipairs(g.gemList or {}) do
			if isSupportGem(inst) then
				local gid = inst.gemId
				local gname = tostring(inst.nameSpec or (inst.gemData and inst.gemData.name) or ""):lower()
				if gi == groupIndex then
					if ji ~= gemIndex then
						if gid then inGroupById[gid] = true end
						if gname ~= "" then inGroupByName[gname] = true end
					end
				else
					if gid then usedElsewhereById[gid] = true end
					if gname ~= "" then usedElsewhereByName[gname] = true end
				end
			end
		end
	end

	-- Temporarily point mainSocketGroup to this group if needed so GetMiscCalculator measures THIS skill group
	local origMainGroup = build.mainSocketGroup
	local origEnabled = group.enabled
	local switchedGroup = (origMainGroup ~= groupIndex) or (origEnabled == false)
	if switchedGroup then
		build.mainSocketGroup = groupIndex
		group.enabled = true
		if build.controls and build.controls.mainSocketGroup then
			build.controls.mainSocketGroup.selIndex = groupIndex
		end
		build.skillsTab:ProcessSocketGroup(group)
		recalc()
	end

	local options = {}
	local okRun, runErr = pcall(function()
		local activeSkills = group.displaySkillList or {}
		local canSupportMap = {}
		if #activeSkills > 0 then
			for gemId, gemData in pairs((data and data.gems) or {}) do
				local ge = gemData and gemData.grantedEffect
				if ge and ge.support and not ge.hidden then
					for _, activeSkill in ipairs(activeSkills) do
						local okCan, canSup = pcall(calcLib.canGrantedEffectSupportActiveSkill, ge, activeSkill)
						if okCan and canSup then
							canSupportMap[gemId] = true
							break
						end
					end
				end
			end
		end

		local calcFunc, calcBase = build.calcsTab:GetMiscCalculator(build)
		local baseDPS = extractOutputDPS(calcBase)
		local fastCalcOptions = {
			nodeAlloc = true,
			requirementsItems = true,
			requirementsGems = true,
			skipEHP = true,
		}

		local slotIdx = gemIndex or (#group.gemList + 1)
		local savedSlotGem = group.gemList[slotIdx]
		local savedSlotCopy = savedSlotGem and copyTable(savedSlotGem, true) or nil

		for gemId, gemData in pairs((data and data.gems) or {}) do
			local ge = gemData and gemData.grantedEffect
			if ge and ge.support and not ge.hidden and type(gemData.name) == "string" and gemData.name ~= "" then
				local canSupport = canSupportMap[gemId] == true
				local name = gemData.name
				local nameLower = name:lower()
				local isCurrent = (currentGemId ~= nil and gemData.id == currentGemId)
					or (currentSkillId ~= nil and gemData.grantedEffectId == currentSkillId)
					or (currentNameLower ~= nil and nameLower == currentNameLower)

				local dpsDelta = 0
				local dpsDeltaPct = 0

				if canSupport and not isCurrent and calcFunc then
					local okCalc, out = pcall(function()
						if savedSlotGem then
							savedSlotGem.gemData = gemData
							savedSlotGem.gemId = gemData.id
							savedSlotGem.skillId = gemData.grantedEffectId
							savedSlotGem.nameSpec = gemData.nameSpec or gemData.name
							savedSlotGem.level = build.skillsTab:ProcessGemLevel(gemData)
							savedSlotGem.displayEffect = nil
						else
							group.gemList[slotIdx] = {
								level = build.skillsTab:ProcessGemLevel(gemData),
								quality = 0,
								count = 1,
								enabled = true,
								enableGlobal1 = true,
								enableGlobal2 = false,
								gemId = gemData.id,
								gemData = gemData,
								nameSpec = gemData.nameSpec or gemData.name,
								skillId = gemData.grantedEffectId,
								statSet = { index = 1 },
								statSetCalcs = { index = 1 },
							}
						end
						return calcFunc(nil, false, fastCalcOptions)
					end)
					if savedSlotCopy and savedSlotGem then
						savedSlotGem.gemData = savedSlotCopy.gemData
						savedSlotGem.gemId = savedSlotCopy.gemId
						savedSlotGem.skillId = savedSlotCopy.skillId
						savedSlotGem.nameSpec = savedSlotCopy.nameSpec
						savedSlotGem.level = savedSlotCopy.level
						savedSlotGem.displayEffect = savedSlotCopy.displayEffect
					else
						group.gemList[slotIdx] = nil
					end
					if okCalc and type(out) == "table" then
						local newDPS = extractOutputDPS(out)
						dpsDelta = newDPS - baseDPS
						if baseDPS > 0.01 then
							dpsDeltaPct = (dpsDelta / baseDPS) * 100
						end
					end
				end

				local reqLevel = 1
				if type(ge.levels) == "table" and type(ge.levels[1]) == "table" and ge.levels[1].levelRequirement then
					reqLevel = math.max(1, math.floor(safeNum(ge.levels[1].levelRequirement)))
				elseif gemData.reqLevel then
					reqLevel = math.max(1, math.floor(safeNum(gemData.reqLevel)))
				end

				local statText, statTextCn = getSupportStatLines(gemId, gemData, ge)
				local opt = {
					id = tostring(gemData.id or gemId),
					name = name,
					gemFamily = type(gemData.gemFamily) == "string" and gemData.gemFamily or nil,
					tier = gemData.Tier ~= nil and math.floor(safeNum(gemData.Tier)) or nil,
					isLineage = ge.isLineage == true,
					requiredLevel = reqLevel,
					color = resolveGemColor(gemData, ge),
					canSupport = canSupport,
					dpsDelta = dpsDelta,
					dpsDeltaPct = dpsDeltaPct,
					baseDPS = baseDPS,
					isCurrent = isCurrent,
					alreadyInGroup = (inGroupById[gemData.id] == true) or (inGroupByName[nameLower] == true),
					usedElsewhere = (usedElsewhereById[gemData.id] == true) or (usedElsewhereByName[nameLower] == true),
					statText = arr(statText),
				}
				if statTextCn then
					opt.statTextCn = arr(statTextCn)
				end
				options[#options + 1] = opt
			end
		end
	end)

	if switchedGroup then
		build.mainSocketGroup = origMainGroup
		group.enabled = origEnabled
		if build.controls and build.controls.mainSocketGroup then
			build.controls.mainSocketGroup.selIndex = origMainGroup
		end
		build.skillsTab:ProcessSocketGroup(group)
		recalc()
	end

	if not okRun then
		error(runErr)
	end

	table.sort(options, function(a, b)
		if a.canSupport ~= b.canSupport then
			return a.canSupport
		end
		local aBucket = a.dpsDeltaPct >= 0.05 and 1 or (a.dpsDeltaPct <= -0.05 and 3 or 2)
		local bBucket = b.dpsDeltaPct >= 0.05 and 1 or (b.dpsDeltaPct <= -0.05 and 3 or 2)
		if aBucket ~= bBucket then
			return aBucket < bBucket
		end
		if math.abs(a.dpsDeltaPct - b.dpsDeltaPct) >= 0.05 then
			return a.dpsDeltaPct > b.dpsDeltaPct
		end
		return a.name < b.name
	end)

	return arr(options)
end

handlers.add_socket_group = function(params)
	if not params or type(params.pasteText) ~= "string" or params.pasteText == "" then
		error("pasteText is required")
	end
	local list = build.skillsTab.socketGroupList
	local beforeCount = #list

	build.skillsTab:PasteSocketGroup(params.pasteText)
	if #list == beforeCount then
		local normalized = normalizePasteTextForPoB(params.pasteText)
		if normalized ~= "" then
			build.skillsTab:PasteSocketGroup(normalized)
		end
	end
	if #list == beforeCount then
		error("Could not parse any gems from pasteText")
	end

	local newGroup = list[#list]
	newGroup.includeInFullDPS = true
	build.skillsTab:ProcessSocketGroup(newGroup)
	if beforeCount == 0 then
		build.mainSocketGroup = #list
	end
	recalc()
	return {
		state = extractState(false),
		xml = exportXml(),
	}
end

handlers.get_tree_data = function()
	return buildTreeData()
end

handlers.get_gem_catalog = function(params)
	params = params or {}
	local query = type(params.query) == "string" and params.query:lower():gsub("^%s+", ""):gsub("%s+$", "") or ""
	local supportOnly = params.supportOnly == true
	local limit = math.max(1, math.min(2000, math.floor(tonumber(params.limit) or 100)))

	local entries = {}
	for gemId, gemData in pairs((data and data.gems) or {}) do
		if type(gemData) == "table" and gemData.name then
			local grantedEffect = gemData.grantedEffect
			local isSupport = (grantedEffect and grantedEffect.support == true) or false
			if not supportOnly or isSupport then
				local name = tostring(gemData.name)
				local nameLower = name:lower()
				local matched = true
				local isPrefix = false
				if query ~= "" then
					local idLower = tostring(gemData.id or gemId):lower()
					local tagLower = tostring(gemData.tagString or ""):lower()
					local typeLower = tostring(gemData.gemType or ""):lower()
					local famLower = tostring(gemData.gemFamily or ""):lower()
					if nameLower:sub(1, #query) == query then
						matched = true
						isPrefix = true
					elseif nameLower:find(query, 1, true)
						or idLower:find(query, 1, true)
						or tagLower:find(query, 1, true)
						or typeLower:find(query, 1, true)
						or famLower:find(query, 1, true) then
						matched = true
					else
						matched = false
					end
				end
				if matched then
					local entry = {
						id = tostring(gemData.id or gemId),
						name = name,
						isSupport = isSupport,
						color = resolveGemColor(gemData, grantedEffect),
						tags = extractGemTags(gemData, grantedEffect),
						maxLevel = safeNum(gemData.naturalMaxLevel or 20),
						_prefix = isPrefix,
						_nameLower = nameLower,
					}
					if grantedEffect and type(grantedEffect.description) == "string" and grantedEffect.description ~= "" then
						entry.description = stripColorCodes(grantedEffect.description)
					end
					entries[#entries + 1] = entry
				end
			end
		end
	end

	table.sort(entries, function(a, b)
		if a._prefix ~= b._prefix then
			return a._prefix
		end
		if a._nameLower ~= b._nameLower then
			return a._nameLower < b._nameLower
		end
		return a.id < b.id
	end)

	local out = {}
	local n = math.min(#entries, limit)
	for i = 1, n do
		local e = entries[i]
		e._prefix = nil
		e._nameLower = nil
		out[i] = e
	end
	return arr(out)
end

-- Initialize blank build and announce readiness
newBuild()
sendJSON({
	event = "ready",
	treeVersion = getTreeVersion(),
})

-- Main NDJSON RPC loop
local function traceback(err)
	return debug.traceback(tostring(err), 2)
end

while true do
	local line = io.stdin:read("*l")
	if not line then
		break
	end
	line = line:gsub("\r$", "")
	if line ~= "" then
		local req, _, decodeErr = dkjson.decode(line)
		if type(req) ~= "table" then
			sendJSON({
				id = dkjson.null,
				ok = false,
				error = "Invalid JSON request: " .. tostring(decodeErr or "expected object"),
			})
		else
			local id = req.id
			local cmd = req.cmd
			local handler = type(cmd) == "string" and handlers[cmd] or nil
			if not handler then
				sendJSON({
					id = id,
					ok = false,
					error = "Unknown command: " .. tostring(cmd),
				})
			else
				local ok, result = xpcall(function()
					return handler(req.params)
				end, traceback)
				if ok then
					sendJSON({
						id = id,
						ok = true,
						result = result,
					})
				else
					sendJSON({
						id = id,
						ok = false,
						error = tostring(result),
					})
				end
			end
		end
	end
end
