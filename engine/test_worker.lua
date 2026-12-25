-- Verification suite for engine/worker.lua over strict NDJSON stdin/stdout.
-- Run via: ./scripts/run_headless.sh engine/test_worker.lua

local dkjson = require("dkjson")

local function assertTrue(cond, msg)
	if not cond then
		error("ASSERTION FAILED: " .. tostring(msg), 2)
	end
end

local function assertFiniteNumber(v, name)
	assertTrue(type(v) == "number", name .. " should be number, got " .. type(v))
	assertTrue(v == v and v ~= math.huge and v ~= -math.huge, name .. " should be finite, got " .. tostring(v))
end

local function findRepoRoot()
	-- When launched via scripts/run_headless.sh, arg[0] is <root>/engine/test_worker.lua
	local scriptPath = arg and arg[0] or ""
	local root = scriptPath:match("^(.*)/engine/test_worker%.lua$")
	if root and root ~= "" then
		return root
	end
	local p = io.popen("git rev-parse --show-toplevel 2>/dev/null")
	if p then
		local line = p:read("*l")
		p:close()
		if line and line ~= "" then
			return line
		end
	end
	return "."
end

local root = findRepoRoot()
local reqFile = os.tmpname()
local respFile = os.tmpname()
local errFile = os.tmpname()

local function cleanup()
	os.remove(reqFile)
	os.remove(respFile)
	os.remove(errFile)
end

local function sendBatch(requests, disableLocalization)
	local f = assert(io.open(reqFile, "w"))
	for _, req in ipairs(requests) do
		f:write(dkjson.encode(req, { indent = false }) .. "\n")
	end
	f:close()

	local cmd = string.format(
		'"%s/scripts/run_headless.sh" engine/worker.lua%s < "%s" > "%s" 2> "%s"',
		root, disableLocalization and ' -' or '', reqFile, respFile, errFile
	)
	local code = os.execute(cmd)
	assertTrue(code == 0 or code == true, "worker exited non-zero: " .. tostring(code))

	local lines = {}
	local rf = assert(io.open(respFile, "r"))
	for line in rf:lines() do
		lines[#lines + 1] = line
	end
	rf:close()

	assertTrue(#lines >= 1, "worker emitted no stdout lines")
	local decoded = {}
	for i, line in ipairs(lines) do
		local obj, _, err = dkjson.decode(line)
		assertTrue(type(obj) == "table", string.format("stdout line %d is not valid JSON (%s): %s", i, tostring(err), line))
		decoded[i] = obj
	end
	return decoded
end

local function byId(responses)
	local map = {}
	for i = 2, #responses do
		local r = responses[i]
		if r.id ~= nil then
			map[r.id] = r
		end
	end
	return map
end

local ok, err = xpcall(function()
	local sampleRing = table.concat({
		"Rarity: RARE",
		"Glyph Band",
		"Iron Ring",
		"--------",
		"Item Level: 70",
		"--------",
		"+65 to maximum Life",
		"+30% to Fire Resistance",
		"+25% to Cold Resistance",
	}, "\n")

	local sampleWeapon = table.concat({
		"Rarity: RARE",
		"Doom Edge",
		"Smithing Hammer",
		"--------",
		"Quality: +20%",
		"Item Level: 70",
		"--------",
		"120% increased Physical Damage",
		"Adds 20 to 40 Physical Damage",
		"+20% to Attack Speed",
	}, "\n")

	local sampleRuneStaff = table.concat({
		"Rarity: RARE", "Translation Fixture", "Gelid Staff", "Item Level: 81",
		"Sockets: S", "Rune: Saqawal's Rune of the Sky",
	}, "\n")

	-- Phase 1: Core commands & mutations
	local resps = sendBatch({
		{ id = 1, cmd = "ping", params = {} },
		{ id = 2, cmd = "new_build", params = { name = "Test Warrior", classId = 6, level = 50 } },
		{ id = 3, cmd = "get_state", params = { includeXml = true } },
		{ id = 4, cmd = "import_item", params = { rawText = sampleRing, slotName = "Ring 1", equip = true } },
		{ id = 5, cmd = "import_item", params = { rawText = sampleWeapon, slotName = "Weapon 1", equip = true } },
		{ id = 6, cmd = "add_socket_group", params = { pasteText = "Label: Main\nSpark 20/0 1\nAccelerated Growth 1/0 1" } },
		{ id = 7, cmd = "set_level", params = { level = 65 } },
		{ id = 8, cmd = "toggle_skill_group", params = { index = 2, enabled = false } },
		{ id = 9, cmd = "toggle_skill_group", params = { index = 2, enabled = true } },
		{ id = 10, cmd = "toggle_gem", params = { groupIndex = 2, gemIndex = 1, enabled = false } },
		{ id = 11, cmd = "toggle_gem", params = { groupIndex = 2, gemIndex = 1, enabled = true } },
		{ id = 12, cmd = "set_main_skill", params = { index = 2 } },
		{ id = 13, cmd = "export_xml", params = {} },
		{ id = 14, cmd = "export_build_file", params = { name = "Test Export", author = "poe2ai", description = "Test" } },
		{ id = 15, cmd = "get_tree_data", params = {} },
		{ id = 16, cmd = "get_gem_catalog", params = { query = "spark", limit = 10 } },
		{ id = 17, cmd = "add_socket_group", params = { pasteText = "Label: Multi Effect\nFirestorm 20/20 1" } },
		{ id = 18, cmd = "add_socket_group", params = { pasteText = "Label: Quality\nSpark 1/20 1" } },
		{ id = 19, cmd = "import_item", params = { rawText = sampleRuneStaff, equip = false } },
	})

	local ready = resps[1]
	assertTrue(ready.event == "ready", "first message must be ready event")
	assertTrue(type(ready.treeVersion) == "string" and ready.treeVersion ~= "", "ready.treeVersion required")

	local r = byId(resps)
	for i = 1, 19 do
		assertTrue(r[i] and r[i].ok == true, "command " .. i .. " failed: " .. tostring(r[i] and r[i].error))
	end

	-- 1. ping
	assertTrue(r[1].result.pong == true, "ping pong")

	-- 2. new_build
	local st = r[2].result.state
	assertTrue(st.buildName == "Test Warrior", "buildName")
	assertTrue(st.level == 50, "level 50")
	assertTrue(st.className == "Warrior", "className Warrior, got " .. tostring(st.className))
	assertTrue(type(r[2].result.xml) == "string" and #r[2].result.xml > 50, "xml generated")

	-- 3. get_state
	assertTrue(r[3].result.xml ~= nil and #r[3].result.xml > 50, "includeXml works")
	assertFiniteNumber(r[3].result.stats.life, "stats.life")
	assertFiniteNumber(r[3].result.stats.combinedDPS, "stats.combinedDPS")

	-- 4. import_item ring (life delta > 0)
	local ringRes = r[4].result
	assertTrue(ringRes.equippedSlot == "Ring 1", "ring equipped in Ring 1")
	assertTrue(ringRes.delta.life > 0, "expected positive life delta, got " .. tostring(ringRes.delta.life))
	assertTrue(ringRes.item.name:find("Glyph Band", 1, true) ~= nil, "ring name")
	local ringMods = table.concat(ringRes.item.explicitMods, "\n")
	assertTrue(ringMods:find("+65 to maximum Life", 1, true) ~= nil, "life mod text preserved")
	for _, line in ipairs(ringRes.item.explicitMods) do
		assertTrue(line:sub(1, 1) == "+", "no leftover color digits in ring mods: " .. line)
	end

	-- 5. import_item weapon
	local wepRes = r[5].result
	assertTrue(wepRes.equippedSlot == "Weapon 1", "weapon equipped in Weapon 1")
	local weaponMods = table.concat(wepRes.item.explicitMods, "\n")
	assertTrue(weaponMods:find("Adds 20 to 40 Physical Damage", 1, true) ~= nil, "color removal preserves leading A in Adds")
	assertTrue(weaponMods:find("120% increased Physical Damage", 1, true) ~= nil, "color removal preserves leading number")
	assertTrue(wepRes.delta.combinedDPS > 0 or wepRes.delta.totalDPS > 0, "expected positive DPS delta")

	-- 6. add_socket_group (group 1 is default Mace Strike from equipped weapon; group 2 is Main/Spark)
	assertTrue(#r[6].result.state.skillGroups >= 2, "skill group added")
	assertTrue(#r[6].result.state.skillGroups[2].gems == 2, "2 gems added to Main group")

	-- Skill stats must retain every effect section and scale with the gem instance.
	local multiGroups = r[17].result.state.skillGroups
	local firestorm = multiGroups[#multiGroups].gems[1]
	assertTrue(#firestorm.statSections > 1, "multi-effect skill must include more than its first stat set")
	local flattened = {}
	for _, section in ipairs(firestorm.statSections) do
		assertTrue(section.label ~= "", "effect sections retain labels")
		for _, line in ipairs(section.lines) do flattened[#flattened + 1] = line end
	end
	assertTrue(table.concat(flattened, "\n") == table.concat(firestorm.statText, "\n"), "section lines agree with flattened stats")
	local qualityGroups = r[18].result.state.skillGroups
	local qualitySpark = qualityGroups[#qualityGroups].gems[1]
	local oldSpark = r[6].result.state.skillGroups[2].gems[1]
	assertTrue(qualitySpark.level == 1 and qualitySpark.quality == 20, "gem level and quality preserved")
	assertTrue(table.concat(qualitySpark.statText, "\n"):find("30%% increased Projectile Speed") ~= nil, "quality contributes to described stats")
	assertTrue(qualitySpark.statText[1] ~= oldSpark.statText[1], "level scales described damage")
	for _, group in ipairs(qualityGroups) do
		for _, gem in ipairs(group.gems) do assertTrue(gem.name ~= "", "gem names must not be empty") end
	end

	-- Continuations identified by PoB statOrder must remain one logical modifier.
	local runeStaff = r[19].result.item
	local bondedLines = {}
	for _, line in ipairs(runeStaff.runeMods) do
		if line:find("Bonded:", 1, true) then bondedLines[#bondedLines + 1] = line end
	end
	assertTrue(#bondedLines == 1, "one Bonded stat, not two unrelated fragment rows")
	assertTrue(bondedLines[1] == "Bonded: 12% chance when collecting an Elemental Infusion to gain an\nadditional Elemental Infusion of the same type", "preserve full rune stat, percentage and single condition label")

	-- 7. set_level
	assertTrue(r[7].result.state.level == 65, "level updated to 65")

	-- 8-11. toggles
	assertTrue(r[8].result.state.skillGroups[2].enabled == false, "group disabled")
	assertTrue(r[9].result.state.skillGroups[2].enabled == true, "group enabled")
	assertTrue(r[10].result.state.skillGroups[2].gems[1].enabled == false, "gem disabled")
	assertTrue(r[11].result.state.skillGroups[2].gems[1].enabled == true, "gem enabled")

	-- 13. export_xml
	local exportedXml = r[13].result.xml
	assertTrue(exportedXml:find("<PathOfBuilding2", 1, true) ~= nil, "export_xml contains PathOfBuilding2")

	-- 14. export_build_file
	local buildFileJson = r[14].result.json
	assertTrue(type(buildFileJson) == "string" and #buildFileJson > 10, "export_build_file json")
	assertTrue(type(r[14].result.filename) == "string" and r[14].result.filename:find("%.build$") ~= nil, "filename ends in .build")
	assertTrue(type(r[14].result.defaultDir) == "string" and r[14].result.defaultDir ~= "", "defaultDir")

	-- 15. get_tree_data
	local tree = r[15].result
	assertTrue(#tree.nodes > 4000, "expected >4000 tree nodes, got " .. tostring(#tree.nodes))
	assertTrue(#tree.classes >= 6, "expected >=6 classes")
	local firstNode = tree.nodes[1]
	assertFiniteNumber(firstNode.x, "tree node x")
	assertFiniteNumber(firstNode.y, "tree node y")

	-- Pick a node connected to Warrior start node to test toggle_passive
	local warriorStartId
	for _, c in ipairs(tree.classes) do
		if c.id == 6 then warriorStartId = c.startNodeId end
	end
	assertTrue(warriorStartId ~= nil, "warrior startNodeId")
	local toggleTarget
	for _, n in ipairs(tree.nodes) do
		if n.id == warriorStartId and #n.connections > 0 then
			toggleTarget = n.connections[1]
			break
		end
	end
	assertTrue(toggleTarget ~= nil, "toggle target node")

	-- 16. get_gem_catalog
	local gems = r[16].result
	assertTrue(#gems >= 1, "gem catalog returned results for spark")
	assertTrue(gems[1].name:lower():find("spark", 1, true) ~= nil, "first gem matches spark")

	-- Phase 2: Round-trips (load_xml, import_build_file, toggle_passive, equip_item, remove_item)
	local ringItemId = ringRes.item.id
	local resps2 = sendBatch({
		{ id = 20, cmd = "load_xml", params = { xml = exportedXml, name = "Reloaded Build" } },
		{ id = 21, cmd = "toggle_passive", params = { nodeId = toggleTarget } },
		{ id = 22, cmd = "toggle_passive", params = { nodeId = toggleTarget } },
		{ id = 26, cmd = "toggle_passive", params = { nodeId = toggleTarget, allocMode = 1 } },
		{ id = 27, cmd = "toggle_passive", params = { nodeId = toggleTarget } },
		{ id = 28, cmd = "toggle_passive", params = { nodeId = toggleTarget, allocMode = 2 } },
		{ id = 29, cmd = "toggle_passive", params = { nodeId = toggleTarget } },
		{ id = 23, cmd = "equip_item", params = { itemId = ringItemId, slotName = "Ring 2" } },
		{ id = 24, cmd = "remove_item", params = { itemId = ringItemId } },
		{ id = 25, cmd = "import_build_file", params = { json = buildFileJson, name = "Imported .build" } },
	})
	local r2 = byId(resps2)
	for _, i in ipairs({ 20, 21, 22, 23, 24, 25, 26, 27, 28, 29 }) do
		assertTrue(r2[i] and r2[i].ok == true, "command " .. i .. " failed: " .. tostring(r2[i] and r2[i].error))
	end

	assertTrue(r2[20].result.state.buildName == "Reloaded Build", "load_xml name")
	assertTrue(r2[20].result.state.level == 65, "load_xml preserved level")

	local foundAlloc = false
	for _, nid in ipairs(r2[21].result.state.allocatedNodeIds) do
		if nid == toggleTarget then foundAlloc = true break end
	end
	assertTrue(foundAlloc, "toggle_passive allocated node " .. tostring(toggleTarget))
	assertTrue(r2[21].result.state.allocatedNodeModes[tostring(toggleTarget)] == nil, "normal passive has no weapon set mode")

	local stillAlloc = false
	for _, nid in ipairs(r2[22].result.state.allocatedNodeIds) do
		if nid == toggleTarget then stillAlloc = true break end
	end
	assertTrue(not stillAlloc, "toggle_passive deallocated node " .. tostring(toggleTarget))

	assertTrue(r2[26].result.state.allocatedNodeModes[tostring(toggleTarget)] == 1, "weapon set 1 mode extracted")
	assertTrue(r2[26].result.xml:find("WeaponSet1", 1, true) ~= nil, "weapon set 1 persisted to XML")
	local wsReload = byId(sendBatch({
		{ id = 260, cmd = "load_xml", params = { xml = r2[26].result.xml, name = "Reloaded WS1" } },
	}))[260]
	assertTrue(wsReload and wsReload.ok == true, "load_xml with WeaponSet1 succeeded")
	assertTrue(wsReload.result.state.allocatedNodeModes[tostring(toggleTarget)] == 1, "load_xml preserved WeaponSet1 mode")
	assertTrue(r2[28].result.state.allocatedNodeModes[tostring(toggleTarget)] == 2, "weapon set 2 mode extracted")
	assertTrue(r2[28].result.xml:find("WeaponSet2", 1, true) ~= nil, "weapon set 2 persisted to XML")

	assertTrue(r2[23].result.state.equippedItems["Ring 2"] ~= nil, "equip_item moved ring to Ring 2")
	assertTrue(r2[24].result.state.equippedItems["Ring 2"] == nil, "remove_item removed ring")
	assertTrue(r2[25].result.state.buildName == "Imported .build", "import_build_file name")
	assertTrue(type(r2[25].result.warnings) == "table", "import_build_file warnings array")

	-- Independent native-calculation comparison, with localization enabled/disabled.
	-- Bonded is a gameplay condition, not a translated text decoration.
	local druidId, shamanId, wisdomId
	for _, class in ipairs(tree.classes) do
		if class.name == "Druid" then
			druidId = class.id
			for _, ascendancy in ipairs(class.ascendancies) do
				if ascendancy.name == "Shaman" then shamanId = ascendancy.id end
			end
		end
	end
	for _, node in ipairs(tree.nodes) do
		if node.name == "Wisdom of the Maji" then wisdomId = node.id end
	end
	assertTrue(druidId and shamanId and wisdomId, "native Shaman unlock fixture exists")
	local requests = {
		{ id = 30, cmd = "new_build", params = { name = "Locale Invariance", classId = druidId, ascendClassId = shamanId, level = 90 } },
		{ id = 31, cmd = "import_item", params = { rawText = sampleRuneStaff, slotName = "Weapon 1", equip = true } },
		{ id = 32, cmd = "toggle_passive", params = { nodeId = wisdomId } },
		{ id = 33, cmd = "toggle_passive", params = { nodeId = wisdomId } },
		{ id = 34, cmd = "import_item", params = { slotName = "Body Armour", equip = true, rawText = table.concat({
			"Rarity: RARE", "Idol Condition Fixture", "Sacramental Robe", "Item Level: 90", "Sockets: S S S",
			"Rune: Fox Idol", "Rune: Rabbit Idol", "Rune: Greater Desert Rune",
		}, "\n") } },
	}
	local localized = byId(sendBatch(requests))
	local original = byId(sendBatch(requests, true))
	for id = 30, 34 do
		assertTrue(localized[id].ok and original[id].ok, "native locale comparison command " .. id)
		for key, value in pairs(original[id].result.state.stats) do
			assertTrue(localized[id].result.state.stats[key] == value, "translation changed calculated " .. key)
		end
	end
	for _, id in ipairs({ 31, 32, 33 }) do
		local details = localized[id].result.state.equippedItems["Weapon 1"].modifierDetails.rune
		local checked = false
		for _, detail in ipairs(details) do
			if detail.bonded then
				checked = true
				assertTrue(detail.conditionMet == (id == 32), "Bonded unlock state follows native calculations")
			end
		end
		assertTrue(checked, "Bonded metadata preserved")
	end

	local idolConditions = localized[34].result.state.equippedItems["Body Armour"].modifierDetails.rune
	local selfUnlockExcluded, otherIdolIncluded, runeExcluded = false, false, false
	for _, detail in ipairs(idolConditions) do
		if detail.bonded then
			if detail.sourceType == "Rune" then runeExcluded = detail.conditionMet == false
			elseif detail.text:find("Quality of all Skills", 1, true) then selfUnlockExcluded = detail.conditionMet == false
			elseif detail.sourceType == "Idol" then otherIdolIncluded = detail.conditionMet == true end
		end
	end
	assertTrue(selfUnlockExcluded and otherIdolIncluded and runeExcluded, "Idol-only unlock excludes itself and Runes")

	-- Per-gem calculator selection (including two actives in one group), deletion and XML persistence.
	local skillSetup = byId(sendBatch({
		{ id = 40, cmd = "new_build", params = { name = "Skills UI Fixture", level = 90 } },
		{ id = 41, cmd = "add_socket_group", params = { pasteText = "Label: Pair\nSpark 20/0 1\nArc 20/0 1\nAccelerated Growth 1/0 1" } },
		{ id = 42, cmd = "add_socket_group", params = { pasteText = "Label: Other\nFirestorm 20/0 1" } },
	}))
	assertTrue(skillSetup[42].ok, "skill calculator fixture")
	local refs = {}
	for _, group in ipairs(skillSetup[42].result.state.skillGroups) do
		for _, gem in ipairs(group.gems) do refs[gem.name] = { groupIndex = group.index, gemIndex = gem.index } end
	end
	local spark, arc, support, firestorm = refs.Spark, refs.Arc, refs["Accelerated Growth"], refs.Firestorm
	assertTrue(spark and arc and support and firestorm, "all fixture gems parsed")
	local selection = byId(sendBatch({
		{ id = 43, cmd = "load_xml", params = { xml = skillSetup[42].result.xml } },
		{ id = 44, cmd = "configure_calculation", params = { output = arc, enabledSkills = { arc } } },
		{ id = 45, cmd = "configure_calculation", params = { output = support, enabledSkills = { support } } },
		{ id = 46, cmd = "get_state", params = { includeXml = true } },
		{ id = 47, cmd = "configure_calculation", params = { output = arc, enabledSkills = { spark, arc, firestorm } } },
		{ id = 48, cmd = "remove_gem", params = support },
		{ id = 49, cmd = "remove_gem", params = spark },
	}))
	for _, id in ipairs({ 43, 44, 46, 47, 48, 49 }) do assertTrue(selection[id].ok, "skill mutation " .. id .. ": " .. tostring(selection[id].error)) end
	local single = selection[44].result.state
	assertTrue(single.calculationOutput.gemIndex == arc.gemIndex, "output selects the second gem, not just its socket group")
	assertTrue(not single.skillGroups[spark.groupIndex].gems[spark.gemIndex].enabled, "unselected active disabled")
	assertTrue(single.skillGroups[support.groupIndex].gems[support.gemIndex].enabled, "linked supports applied automatically")
	assertTrue(not single.skillGroups[firestorm.groupIndex].enabled, "unselected group disabled")
	assertTrue(not selection[45].ok and selection[46].result.xml == selection[44].result.xml, "invalid selection leaves the build unchanged")
	assertTrue(selection[47].result.state.stats.fullDPS > 0, "selected skills feed native Full DPS")
	assertTrue(#selection[48].result.state.skillGroups[spark.groupIndex].gems == 2, "support removed")
	assertTrue(selection[49].result.state.calculationOutput.gemIndex == 1, "removing a preceding gem preserves output identity")
	assertTrue(selection[49].result.state.skillGroups[arc.groupIndex].gems[1].name == "Arc", "remaining gem is Arc")
	local persistence = byId(sendBatch({
		{ id = 50, cmd = "load_xml", params = { xml = selection[44].result.xml } },
		{ id = 51, cmd = "load_xml", params = { xml = selection[49].result.xml } },
		{ id = 52, cmd = "remove_gem", params = { groupIndex = arc.groupIndex, gemIndex = 1 } },
		{ id = 53, cmd = "remove_gem", params = { groupIndex = 1, gemIndex = 1 } },
	}))
	for id = 50, 53 do assertTrue(persistence[id].ok, "skill persistence/removal " .. id .. ": " .. tostring(persistence[id].error)) end
	assertTrue(persistence[50].result.state.calculationOutput.gemIndex == arc.gemIndex, "output survives XML reload")
	assertTrue(not persistence[50].result.state.skillGroups[firestorm.groupIndex].enabled, "enabled selection survives XML reload")
	assertTrue(persistence[52].result.state.skillGroups[1].gems[1].name == "Firestorm", "empty group removed without removing another skill")
	assertTrue(persistence[52].result.state.calculationOutput.groupIndex == 1, "deleted output selects a valid remaining skill")
	assertTrue(#persistence[53].result.state.skillGroups == 0 and not persistence[53].result.state.calculationOutput, "last gem can be deleted")

	print("ALL engine/test_worker.lua CHECKS PASSED (nodes=" .. #tree.nodes .. ", gems=" .. #gems .. ")")
end, function(e)
	return debug.traceback(tostring(e), 2)
end)

cleanup()
if not ok then
	io.stderr:write(tostring(err) .. "\n")
	os.exit(1)
end
