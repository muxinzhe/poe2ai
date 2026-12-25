-- End-to-end verification script for PathOfBuilding-PoE2 headless mode
dofile("HeadlessWrapper.lua")

local function assertNear(actual, expected, eps, label)
	eps = eps or 1e-4
	if type(actual) ~= "number" or math.abs(actual - expected) > eps then
		error(string.format("[FAIL] %s: expected %s, got %s", label, tostring(expected), tostring(actual)))
	end
end

local function assertTrue(cond, label)
	if not cond then
		error("[FAIL] " .. label)
	end
end

print("\n=== 1. Create fresh PoE2 build ===")
newBuild()
build.characterLevelAutoMode = false
build.characterLevel = 80
build.buildFlag = true
runCallback("OnFrame")

local baseOut = build.calcsTab.mainOutput
local baseLife = baseOut.Life
local baseFireRes = baseOut.FireResist
print(string.format("Base Lv.%d -> Life=%d, Mana=%d, Spirit=%d, FireRes=%d%%",
	build.characterLevel, baseLife, baseOut.Mana, baseOut.Spirit or 0, baseFireRes))
assertTrue(baseLife > 0, "Base life should be positive")

print("\n=== 2. Equip items & verify defensive stats ===")
build.itemsTab:CreateDisplayItemFromRaw([[
Rarity: Rare
Test Vestment
Elementalist Robe
Energy Shield: 116
+100 to maximum Life
+35% to Fire Resistance
]])
build.itemsTab:AddDisplayItem()

build.itemsTab:CreateDisplayItemFromRaw([[
Rarity: Rare
Test Blade
Kopis
Adds 40 to 80 Physical Damage
20% increased Attack Speed
]])
build.itemsTab:AddDisplayItem()

build.itemsTab:CreateDisplayItemFromRaw([[
Rarity: Rare
Test Ring
Ruby Ring
+50 to maximum Life
Adds 10 to 20 Fire Damage to Attacks
]])
build.itemsTab:AddDisplayItem()

runCallback("OnFrame")
local equippedOut = build.calcsTab.mainOutput
print(string.format("After gear -> Life=%d (+%d), ES=%d, FireRes=%d%% (+%d%%)",
	equippedOut.Life, equippedOut.Life - baseLife,
	equippedOut.EnergyShield,
	equippedOut.FireResist, equippedOut.FireResist - baseFireRes))
assertTrue(equippedOut.Life >= baseLife + 150, "Equipped gear should increase Life by at least +150")
assertTrue(equippedOut.EnergyShield > 0, "Equipped robe should grant Energy Shield")
assertTrue(equippedOut.FireResist > baseFireRes, "Equipped gear should increase Fire Resistance")

print("\n=== 3. Add active skill & verify offence calculation ===")
build.skillsTab:PasteSocketGroup("Eviscerate 20/0  1")
build.mainSocketGroup = 1
build.configTab.input.useFrenzyCharges = true
build.configTab:BuildModList()
runCallback("OnFrame")

local skillOut = build.calcsTab.mainOutput
print(string.format("Skill calc -> TotalDPS=%.2f, CombinedDPS=%.2f, AvgHit=%.2f, Speed=%.2f, CritChance=%.2f%%",
	skillOut.TotalDPS or 0,
	skillOut.CombinedDPS or 0,
	skillOut.AverageDamage or 0,
	skillOut.Speed or 0,
	skillOut.CritChance or 0))
assertTrue((skillOut.CombinedDPS or 0) > 0, "CombinedDPS should be > 0")
assertTrue((skillOut.Speed or 0) > 0, "Attack Speed should be > 0")

print("\n=== 4. Save XML & reload via loadBuildFromXML ===")
local xml = build:SaveDB("code")
assertTrue(type(xml) == "string" and #xml > 100, "SaveDB should produce valid XML")

loadBuildFromXML(xml, "ReloadedBuild")
local reloadedOut = build.calcsTab.mainOutput
print(string.format("Reloaded -> Life=%d, ES=%d, FireRes=%d%%, CombinedDPS=%.2f",
	reloadedOut.Life, reloadedOut.EnergyShield, reloadedOut.FireResist, reloadedOut.CombinedDPS or 0))

assertNear(reloadedOut.Life, skillOut.Life, 1e-4, "Reloaded Life")
assertNear(reloadedOut.EnergyShield, skillOut.EnergyShield, 1e-4, "Reloaded ES")
assertNear(reloadedOut.FireResist, skillOut.FireResist, 1e-4, "Reloaded FireResist")
assertNear(reloadedOut.CombinedDPS, skillOut.CombinedDPS, 1e-2, "Reloaded CombinedDPS")

print("\n[OK] PathOfBuilding-PoE2 headless mode verified successfully!")
