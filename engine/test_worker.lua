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

local function sendBatch(requests)
	local f = assert(io.open(reqFile, "w"))
	for _, req in ipairs(requests) do
		f:write(dkjson.encode(req, { indent = false }) .. "\n")
	end
	f:close()

	local cmd = string.format(
		'"%s/scripts/run_headless.sh" engine/worker.lua < "%s" > "%s" 2> "%s"',
		root, reqFile, respFile, errFile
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
	})

	local ready = resps[1]
	assertTrue(ready.event == "ready", "first message must be ready event")
	assertTrue(type(ready.treeVersion) == "string" and ready.treeVersion ~= "", "ready.treeVersion required")

	local r = byId(resps)
	for i = 1, 16 do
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

	-- 5. import_item weapon
	local wepRes = r[5].result
	assertTrue(wepRes.equippedSlot == "Weapon 1", "weapon equipped in Weapon 1")
	assertTrue(wepRes.delta.combinedDPS > 0 or wepRes.delta.totalDPS > 0, "expected positive DPS delta")

	-- 6. add_socket_group (group 1 is default Mace Strike from equipped weapon; group 2 is Main/Spark)
	assertTrue(#r[6].result.state.skillGroups >= 2, "skill group added")
	assertTrue(#r[6].result.state.skillGroups[2].gems == 2, "2 gems added to Main group")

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
		{ id = 23, cmd = "equip_item", params = { itemId = ringItemId, slotName = "Ring 2" } },
		{ id = 24, cmd = "remove_item", params = { itemId = ringItemId } },
		{ id = 25, cmd = "import_build_file", params = { json = buildFileJson, name = "Imported .build" } },
	})
	local r2 = byId(resps2)
	for i = 20, 25 do
		assertTrue(r2[i] and r2[i].ok == true, "command " .. i .. " failed: " .. tostring(r2[i] and r2[i].error))
	end

	assertTrue(r2[20].result.state.buildName == "Reloaded Build", "load_xml name")
	assertTrue(r2[20].result.state.level == 65, "load_xml preserved level")

	local foundAlloc = false
	for _, nid in ipairs(r2[21].result.state.allocatedNodeIds) do
		if nid == toggleTarget then foundAlloc = true break end
	end
	assertTrue(foundAlloc, "toggle_passive allocated node " .. tostring(toggleTarget))

	local stillAlloc = false
	for _, nid in ipairs(r2[22].result.state.allocatedNodeIds) do
		if nid == toggleTarget then stillAlloc = true break end
	end
	assertTrue(not stillAlloc, "toggle_passive deallocated node " .. tostring(toggleTarget))

	assertTrue(r2[23].result.state.equippedItems["Ring 2"] ~= nil, "equip_item moved ring to Ring 2")
	assertTrue(r2[24].result.state.equippedItems["Ring 2"] == nil, "remove_item removed ring")
	assertTrue(r2[25].result.state.buildName == "Imported .build", "import_build_file name")
	assertTrue(type(r2[25].result.warnings) == "table", "import_build_file warnings array")

	print("ALL engine/test_worker.lua CHECKS PASSED (nodes=" .. #tree.nodes .. ", gems=" .. #gems .. ")")
end, function(e)
	return debug.traceback(tostring(e), 2)
end)

cleanup()
if not ok then
	io.stderr:write(tostring(err) .. "\n")
	os.exit(1)
end
