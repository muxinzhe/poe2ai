local lab = require("lab")

local function assertTrue(cond, msg)
	if not cond then
		error("ASSERT FAILED: " .. tostring(msg))
	end
end

-- 1. Boot & create clean build via XML load
local b = lab.build()
assertTrue(b ~= nil, "default build exists after boot")
lab.setLevel(40)
local st0 = lab.stats()
assertTrue(st0.level == 40, "setLevel updated level to 40, got " .. tostring(st0.level))

-- 2. Find nodes, shortest path, passive snapshot & fast rollback, weapon set allocation
local candidates = lab.findNodes("Damage", { allocated = false, type = "Notable", limit = 10 })
assertTrue(#candidates > 0, "findNodes should find Damage notables")
local target = nil
for _, n in ipairs(candidates) do
	if n.pathDist and n.pathDist > 0 and n.pathDist <= 8 then
		target = n
		break
	end
end
assertTrue(target ~= nil, "expected a nearby Damage notable within 8 steps")
local pathInfo = lab.shortestPathTo(target.id)
assertTrue(pathInfo and pathInfo.distance > 0, "shortestPathTo returned valid path")

local passSnap = lab.snapshotPassives()
local okAlloc = lab.allocateNode(target.id, 1)
assertTrue(okAlloc, "allocateNode succeeded with Weapon Set 1")
local idsAfter, modesAfter = lab.getAllocatedNodes()
assertTrue(modesAfter[target.id] == 1, "target notable allocated in Weapon Set 1")

lab.restorePassives(passSnap)
local _, modesRestored = lab.getAllocatedNodes()
assertTrue(modesRestored[target.id] == nil, "restorePassives rolled back target notable")

-- 3. Skills: add socket group, add/replace/set/remove gem
local gems = lab.findGems("Spark", { activeOnly = true, limit = 5 })
assertTrue(#gems > 0, "findGems should find Spark")
local supports = lab.findGems("Controlled Destruction", { supportOnly = true, limit = 5 })
assertTrue(#supports > 0, "findGems should find Controlled Destruction")

local gi = lab.addSocketGroup({ label = "Main", gems = { { name = gems[1].name, level = 12, quality = 10 } } })
lab.setMainSkill(gi)
local dpsBefore = lab.stats().combinedDPS
assertTrue(dpsBefore > 0, "Spark should produce positive DPS, got " .. tostring(dpsBefore))

local supIdx = lab.addGem(gi, supports[1].name, { level = 1 })
local dpsWithSup = lab.stats().combinedDPS
assertTrue(dpsWithSup > dpsBefore, "Adding Controlled Destruction should increase Spark DPS")

lab.setGem(gi, 1, { level = 18 })
local dpsLv18 = lab.stats().combinedDPS
assertTrue(dpsLv18 > dpsWithSup, "Leveling Spark from 12 to 18 should increase DPS")

lab.removeGem(gi, supIdx)
assertTrue(#lab.getSkillGroups()[gi].gems == 1, "removeGem removed support gem")

-- 4. Items: import, compare (non-mutating), equip, remove
local glovesText = table.concat({
	"Rarity: RARE",
	"Test Gloves",
	"Goldcast Cuffs",
	"Implicits: 0",
	"+40 to maximum Energy Shield",
	"+30% to Fire Resistance",
}, "\n")
local cmp = lab.compareItem(glovesText)
assertTrue(cmp.diff.fireResist and cmp.diff.fireResist.delta >= 29, "compareItem should show +30 fire resist delta")
assertTrue(lab.stats().fireResist == cmp.before.fireResist, "compareItem must roll back fireResist")

local itemId = lab.importItem(glovesText, { equip = false })
assertTrue(itemId and itemId > 0, "importItem returned valid itemId")
local eqBefore = lab.getEquipment()
assertTrue(eqBefore.equipped["Gloves"] == nil and #eqBefore.pool >= 1, "item stays in pool when equip=false")

lab.equipItem(itemId, "Gloves")
assertTrue(lab.stats().fireResist > cmp.before.fireResist, "equipItem applies fire resist")

-- 5. Native <Notes> roundtrip via XML export & reload
local sampleNotes = "### 手套\n- **P0 必选**：火焰抗性 ≥ 30%\n- **P1 核心**：最大能量护盾"
lab.setNotes(sampleNotes)
assertTrue(lab.getNotes() == sampleNotes, "getNotes matches setNotes")
local exported = lab.exportXml()
assertTrue(exported:find("<Notes>", 1, true) ~= nil, "exported XML contains <Notes>")

lab.loadXml(exported, "Reloaded")
assertTrue(lab.getNotes() == sampleNotes, "notes survived XML roundtrip")
assertTrue(lab.stats().level == 40, "level survived XML roundtrip")

-- 6. Verify calcs() & summary()
local c = lab.calcs()
assertTrue(c.env ~= nil and c.output ~= nil, "calcs() exposes mainEnv and mainOutput")
local sum = lab.summary()
assertTrue(sum.stats.level == 40 and sum.notes == sampleNotes, "summary() returns complete overview")

print("ALL_LAB_TESTS_PASSED")
