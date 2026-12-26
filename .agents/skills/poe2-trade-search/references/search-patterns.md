# PoE2 模糊需求 → 高级市集搜索套路手册

核心原则：**不要把所有想要的词缀全塞进 `And`！**
新手把 5–6 条词缀全写 `And`，结果要么搜出 0 件，要么全是 20D 天价溢价货。高手用 **`And` 锁刚需 + `Weighted Sum` 算总分 + `Count` 多选几 + `Not` 排雷**，花 1/3 预算买到同样甚至更强的装备。

---

## 一、模糊词翻译对照表（怎么把玩家口语拆成高级搜索）

| 玩家模糊说法 | 拆解成的搜索策略 |
| --- | --- |
| “帮我补抗性 / 缺冰抗火抗” | 用 `explicit` 的 **`Weighted Sum`**：缺的单项抗性权重=1，全元素抗性权重=3，混抗按缺口设 1.5~2；**已溢出的抗性权重设为 0**（绝不为溢出的抗性花钱！） |
| “要双抗 / 三抗” | 若明确缺哪两种，用 `Weighted Sum` 给对应抗性加权；若泛泛补总抗，用 `Weighted Sum`（火=1 冰=1 电=1 全抗=3，设 `min: 60~100`）比死写三条 `And` 便宜得多 |
| “补敏捷 / 补力量 / 属性不够穿装备” | 查清楚缺多少点（如缺 35 敏），用 **`Weighted Sum`** 把 `敏捷=1` + `全属性=1`（`min: 35`），避免错过「全属性 + 敏捷」双吃词缀 |
| “高盾 / 血盾 / 肉一点” | 防具白值优先放 `equipment_filters`（`es` / `ar` / `ev`），生命用 `explicit` 词条；血盾装可把 `最大生命` 与 `护盾/抗性` 分开，**白值设合理下限，剩下靠 `Weighted Sum` 排序** |
| “带点精魂” | 胸甲/项链/权杖/盾牌等用 `equipment_filters.spirit` 设硬下限（或若在多部位凑精魂，给 `explicit` 精魂加高权重） |
| “便宜点 / 性价比高 / 捡漏” | ① 放宽 `corrupted`（不限已腐化常便宜 40%–60%）；② 降低 1 档单条下限改用 `Count` 或 `Weighted Sum`；③ 搜 **空前缀/空后缀半成品** 回来自己拍崇高/工艺；④ `price` 不锁死单一币种，用崇高石等值上限 |
| “我要买回来自己加工 / 还能提升的” | 必加 `misc_filters.corrupted = false`、`mirrored = false`，并在 `And` 中加 `pseudo.pseudo_number_of_empty_prefix_mods >= 1`（或 `suffix`），同时查对应词缀所需的 `type_filters.ilvl` |
| “我现在 XX 级马上能穿” | 必加 `req_filters.lvl.max = 当前等级`，并参考角色现有力/敏/智加 `str/dex/int.max`（或预留本件自带属性） |
| “不要等卖家回复 / 秒买” | `status.option = "securable"`（PoE2 离线即时直购） |

---

## 二、分部位实战模板

### 1. 鞋子（最典型：移速刚需 + 防御/抗性凑分）
- **`And`（刚需）**：`#% increased Movement Speed`（开荒 `>= 20~25`，异界常规 `>= 30`，后期 `>= 35`）。
- **`equipment_filters`**：按流派防线设 `es` / `ev` / `ar` 下限（纯 ES 流派至少按预算设 200~350+）。
- **`Weighted Sum`（凑分排序）**：最大生命 / 缺口元素抗性（1）/ 全抗（3）/ 混沌抗（1.5~2）/ 缺口属性（0.5~1）。
- **省钱技巧**：35% 移速往往是 30% 的数倍价格；预算紧张时把移速从 35 降到 30，把省下的预算换高 ES 或高抗性，性价比飙升。

### 2. 法系主手（法杖 `weapon.wand` / 长杖 `weapon.staff`）
- **`And`（核心门槛）**：对应流派的 `+# to Level of all [Lightning/Cold/Fire/Chaos/Physical/Spell] Skills`（法杖常规 `>= 3` 或 `>= 4`，毕业 `>= 5`）。
- **`Weighted Sum`（输出加权排序）**：
  - `% increased Spell Damage`（权重 ~1）
  - `% increased [对应元素] Damage`（权重 ~1）
  - `Gain #% of Damage as Extra [元素] Damage`（PoE2 极强词缀，权重通常 ~2.5–3.5！）
  - `% increased Cast Speed`（权重 ~2.5–4，视施法手感与蓝耗而定）
  - `% increased Critical Hit Chance for Spells` / `Critical Damage Bonus`（暴击流按 PoB 边际权重填）
- **或用 `Count`（中低预算极好用）**：上面 5–6 条输出词缀里 `Count >= 2` 或 `>= 3`，防止单条“+4 级 + 施速”被炒贵，轻松捡漏“+4 级 + 额外电伤 + 法伤”。

### 3. 攻击武器（弓 `weapon.bow` / 弩 `weapon.crossbow` / 细杖 `weapon.warstaff` / 锤/矛）
- **`equipment_filters`**：直接筛 **`pdps`**（纯物理/物转流）或 **`edps`**（三元素攻击流）或 **`dps`**（综合），同时可设 **`crit`**（暴击流）或 **`aps`**（手感要求）。
- **`And` / `Count`**：只额外锁关键机制词缀（如 `+投射物技能等级` / `+近战技能等级` / `额外投射物` / `攻击速度`），**不要同时在 `And` 里重复锁点伤和百分比物伤**——`pdps`/`edps` 已经把它们综合算完了！
- **捡漏技巧**：很多低价武器没打 20% 品质、没插铁符文，直接按 `pdps` 搜时可以稍微把下限放低 10%–15% 并设 `corrupted: false`，买回打品质+插符文直接白嫖 20%+ DPS。

### 4. 胸甲（`armour.chest`）
- **核心判断**：是否要 **精魂（Spirit）**？
  - 要精魂：`equipment_filters.spirit.min` 设硬下限（如 40 / 50+），注意自带精魂底子/精魂前缀会占防具前缀位，防具白值下限要相应下调。
  - 纯防线：`equipment_filters` 设高 `es` / `ev` / `ar` 下限（PoE2 胸甲是护盾/闪避最大来源！）。
- **`Weighted Sum`**：缺口抗性 + 混抗 + 生命 + 缺口属性（如果角色属性吃紧）。

### 5. 项链（`accessory.amulet`）
- **PoE2 项链三大抢手位**：`+技能等级`（法术/投射物/近战/召唤）、`精魂（Spirit）`、`全局防御（%最大ES / 最大生命）`。
- **关键策略**：三者全要必天价！先明确 **哪 1–2 个必须在这件项链上解决**（放 `And`），剩下的用 `Weighted Sum` 或 `Count`；
- **涂油（Anoint）捡漏**：
  - 预算紧买成品：直接搜已涂好目标大点的项链（`enchant.stat_2954116742` + 对应 `option`），有时已腐化带涂油的项链比单买油还便宜！
  - 打算自己涂油：**必须加 `misc_filters.corrupted = false`**！

### 6. 戒指 / 腰带（`accessory.ring` / `accessory.belt`）—— 抗性与属性平衡器
- 戒指和腰带是**全 BD 最适合用 `Weighted Sum` 补齐全身缺口**的位置！
- 典型写法：
  - `And`：留空，或仅放 1 条核心（如攻击流点伤、电法蓝量/施速、腰带 `Charm Slots` 护符槽数）。
  - `Weighted Sum`：把**角色真实缺口**（如缺火抗=1、缺混抗=2、缺敏捷=1.2、最大生命=0.5、最大魔力=0.3）全部放进去，按 `statgroup` 总分降序，再设好最高预算。

### 7. 暗金装备（Unique）选购
- `query.name` 填英文暗金名，`type_filters.rarity = "unique"`。
- 只筛选**真正影响强度的高变量（Roll）词缀**放进 `And` 或 `Weighted Sum`；
- 明确提醒玩家：看瓦尔结果（多 1 孔 / 额外附魔 / 高于上限 Roll）时**不要勾选 `corrupted: false`**，反而可以专门筛 `rune_sockets >= N` 找双孔/三孔瓦尔成品！

---

## 三、结果太多 / 太少时的「2 步放宽与收紧阶梯」

每次给玩家搜索方案时，必须附上针对性的微调建议：

1. **搜出来太少（0–5 件）或远超预算**：
   - 第一步：把 `status` 从 `securable` 切到 `available`（纳入在线面交）；
   - 第二步：按代价从低到高依次放宽——① 去掉 `corrupted: false`（看已腐化捡漏）→ ② 降低 `Weighted Sum` 的 `min` 门槛 15%–20% → ③ 把 `And` 里次要词条移进 `Count` 或降 1 档数值（如移速 35→30、+4 级→+3 级）。
2. **搜出来太多（上百件挑花眼）**：
   - 第一步：点一下市集结果列表里 **`Sum: XX` 标题按加权总分降序**（或已由 URL 默认排序）；
   - 第二步：提高 `equipment_filters` 白值下限（ES/DPS），或加 `corrupted: false` / `empty_prefix/suffix >= 1` 筛出更有潜力的底子。
