# PoE2 机制与本地原始数据查阅索引

分析 BD 时务必以本地 `thirdparty/PathOfBuilding-PoE2/src/` 中的实际数据和公式为准，不要凭记忆推断或套用 PoE1 习惯。

## 常用源码与数据路径

| 查阅内容 | 路径 |
| --- | --- |
| 主动技能、辅助宝石与触发类元技能（如 Cast on Ailment / Critical / Freeze / Shock） | `thirdparty/PathOfBuilding-PoE2/src/Data/Skills/`（`act_int.lua`、`act_dex.lua`、`act_str.lua`、`sup_int.lua`、`sup_dex.lua`、`sup_str.lua`、`other.lua`、`minion.lua`） |
| 宝石元数据、标签、等级与属性成长 | `thirdparty/PathOfBuilding-PoE2/src/Data/Gems.lua` |
| 暗金装备（精确词缀与数值范围） | `thirdparty/PathOfBuilding-PoE2/src/Data/Uniques/` |
| 装备底材（护甲/护盾/闪避/武器基础值、基底词缀、等级需求） | `thirdparty/PathOfBuilding-PoE2/src/Data/Bases/` |
| 符文与灵魂核心（含羁绊 / Bonded 词缀） | `thirdparty/PathOfBuilding-PoE2/src/Data/ModRunes.lua` |
| 天赋树节点、大点、核心大点与升华 | `thirdparty/PathOfBuilding-PoE2/src/TreeData/1_0/tree.lua` |
| 核心计算引擎（DPS、暴击、速度、命中、异常、触发能量、防御与 EHP） | `thirdparty/PathOfBuilding-PoE2/src/Modules/CalcOffence.lua`、`CalcDefence.lua`、`CalcActiveSkill.lua`、`CalcPerform.lua`、`CalcSetup.lua` |
| 游戏繁体中文（`zh-rTW`）术语词典 | `thirdparty/PoeCharm2/Data/Translate/zh-rTW/` |

## PoE2 必查防坑清单（与 PoE1 的关键区别）

1. **辅助宝石不可重复**：PoE2 中绝大多数辅助宝石全角色只能插一颗（除非特定升华/装备允许）。给出技能改法前必须检查是否与其他技能组冲突。
2. **精魂（Spirit）机制**：光环、捷、召唤物以及 CoA / CoC / 诅咒光环等元技能占用的是**精魂**而非魔力。任何技能或装备调整后都要确认 `lab.stats().spiritUnreserved >= 0`。
3. **武器组天赋（Weapon Set 1 / 2）**：武器组点数（`allocMode = 1` 或 `2`）受武器组点数上限约束，且核心大点（Keystone）、珠宝孔与常规升华点通常不能仅分配到单个武器组（除非节点标记了 `isOnlyWeaponSet`）。
4. **能量型触发技能（如 CoA 异常时施放 / 暴击时施放）**：
   - 触发频率取决于**每次施加异常/击中获得的能量**（受怪物强度、异常幅度/几率、元技能能量获取词缀影响）除以**触发能量上限**（受被触发法术的基础施法时间影响）。
   - 诊断触发频率慢时，务必先查 `Data/Skills/` 中该元技能的实际定义并检查 `lab.calcs().env`。
5. **防御构成**：PoE2 天赋树几乎没有 `% 最大生命` 节点，生存核心依赖装备基础生命、能量护盾/充能、护甲/闪避/格挡、四抗（含混抗）拉满以及异常/晕眩阈值。
6. **构造参考装备语法**：`lab.importItem(...)` 内部需要英文 PoB 装备文本。构造达标参考黄装时，对照 `Data/Bases/` 和 `Data/ModItem.lua` 确保每条词缀都能被 PoB 正确解析生效。
