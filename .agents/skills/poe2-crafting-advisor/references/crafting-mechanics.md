# PoE2 做装机制与通货规则速查（当前版本核实版）

> **铁律**：所有部位的精确词缀前后缀、ilvl 门槛、互斥组（Mod Family）、Tag、精髓固定词缀与亵渎专属池，**必须先通过 `scripts/craft_data.mjs` 实查**，严禁凭记忆或旧赛季印象脑补（例如当前版本法杖的 `+Spell Skills` 已在前缀，法伤词缀为 `more Spell Damage`）。

---

## 1. 基础词缀与互斥规则

- **词缀上限**：
  - 魔法（Magic / 蓝装）：最多 **1 前缀 + 1 后缀**（共 2 条）。
  - 稀有（Rare / 黄装）：最多 **3 前缀 + 3 后缀**（共 6 条）。
- **互斥组（`ModFamilyList`）**：同一件装备上**不能共存**任何共享相同 `ModFamily` 的词缀。
  - **卡池技巧（Mod Blocking）**：主动保留或打上某条不需要但占高权重/同组的词缀，可把它所在 `ModFamily` 从后续崇高、混沌或深渊亵渎池中彻底排除，大幅提高目标词缀命中率。
- **基底专属限制（Base Tags）**：部分基底（如元素隐含技能法杖 `Galvanic Wand` 的 `no_fire_spell_mods` 等）会屏蔽其它元素系法术词缀，选购底材时务必核对基底标签。
- **破裂词缀（Fractured）**：永久锁定，无法被 Chaos / Annul / Perfect Essence / Alloy / Whittling / Desecrate 移除，但仍然占用前后缀槽位与 `ModFamily`（且保留其 Crafting Tags，可供同质化预兆利用）。

---

## 2. 基础 / 高阶（Greater）/ 完美（Perfect）通货

PoE2 的高阶与完美通货通过**最低词缀等级（Minimum Modifier Level）**直接剪枝低级 Tier，大幅压缩词缀池总权重：

| 通货 | 作用 | 最低词缀等级 (`minModLevel`) |
| --- | --- | --- |
| Orb of Transmutation / Greater / Perfect | 白装 → 蓝装（1 词缀） | `1` / **`44`** / **`70`** |
| Orb of Augmentation / Greater / Perfect | 蓝装 + 1 词缀（至 2 条） | `1` / **`44`** / **`70`** |
| Regal Orb / Greater / Perfect | 蓝装 → 黄装（保留原词缀 + 1 条） | `1` / **`35`** / **`50`** |
| Exalted Orb / Greater / Perfect | 黄装 + 1 条随机词缀 | `1` / **`35`** / **`50`** |
| Chaos Orb / Greater / Perfect | 黄装随机移除 1 条非破裂词缀 + 加 1 条随机词缀 | `1` / **`35`** / **`50`** |
| Orb of Annulment | 移除 1 条随机非破裂词缀 | 无 |
| Fracturing Orb | 对**至少拥有 4 条可破裂词缀**的黄装随机锁定 1 条为破裂词缀 | 无（单件装限 1 条破裂） |
| Vaal Orb | 腐化装备（可能变基底/加孔/改词缀/无事发生；腐化后不可再加工） | 无 |

---

## 3. 精髓与合金（Essences & Alloys）

两类完全不同的使用逻辑，**动手前必须用 `craft_data.mjs essences <slot>` 核实该部位实际给出的词缀与前后缀归属**：

1. **Lesser / Normal / Greater Essence（升黄型，不删词缀）**
   - 仅作用于 **魔法装（Magic）** → 升级为 **稀有装（Rare）**，保留原本 1–2 条词缀，**必加**对应部位的固定词缀。
   - 若原蓝装已存在与该精髓词缀相同 `ModFamily` 的词缀，则无法使用。
   - 实战意义：蓝装买 1–2 条高价值核心底子，用 `Greater Essence` 无损注入第 2/3 条核心词缀，是低风险起手黄金法则。

2. **Perfect Essence / Corrupted Essence / Alloy（置换型，先删后加）**
   - 作用于 **稀有装（Rare）** → **随机移除 1 条非破裂词缀**，并**必加**该精髓/合金在对应部位的专属词缀（如法杖上 `Perfect Essence of Sorcery` 给前缀 `+2 all Spell Skills`，`Transcendent Alloy` 给后缀 `26-31% Cast Speed + Extra Cold`）。
   - **关键组合**：可与 **`Omen of Sinistral Crystallisation`（只移前缀）** 或 **`Omen of Dextral Crystallisation`（只移后缀）** 搭配！
     - 例：装备已有 2 条核心前缀 + 2 条垃圾后缀，若想上后缀完美精髓/合金，开启**右旋结晶（Dextral Crystallisation）**即可 100% 保护前缀不被误删，只从后缀中随机移 1 条并注入目标后缀。
     - 注意槽位限制：若目标词缀是前缀且已有 3 前缀，必须移除前缀腾出空位（此时不能配右旋结晶）。

---

## 4. 预兆（Omens）核心做装速查表

> 预兆放在背包右键激活后，对**下一次**对应通货生效（同类冲突预兆不能同时触发，但不同维度如「左旋死灵 + 深渊回响 + 领主预兆」可叠加）。

### A. 结晶系（搭配合金 / 完美 / 腐化精髓）
- **左旋結晶之兆**（`Omen of Sinistral Crystallisation`）：下一次合金/完美/腐化精髓**仅移除前缀**。
- **右旋結晶之兆**（`Omen of Dextral Crystallisation`）：下一次合金/完美/腐化精髓**仅移除后缀**。

### B. 深渊亵渎系（搭配深渊骨头）
- **左旋死靈術之兆**（`Omen of Sinistral Necromancy`）：下一次亵渎**仅添加前缀**（若前缀已满且走置换，也定向前缀）。
- **右旋死靈術之兆**（`Omen of Dextral Necromancy`）：下一次亵渎**仅添加后缀**。
- **深淵迴響之兆**（`Omen of Abyssal Echoes`）：揭示亵渎词缀时，若第一轮 3 选 1 不满意，可**重随一次选项**（相当于最多 6 选 1）。
- **領主之兆**（`Omen of the Sovereign`）：武器/首饰下一次亵渎必保一条 **乌拉曼（Ulaman）** 专属词缀。
- **諸侯之兆**（`Omen of the Liege`）：武器/首饰下一次亵渎必保一条 **阿曼纳姆（Amanamu）** 专属词缀。
- **黑血者之兆**（`Omen of the Blackblooded`）：武器/首饰下一次亵渎必保一条 **库尔加（Kurgal）** 专属词缀。
- **光明之兆**（`Omen of Light`）：下一次剥离石（廢止石）**仅移除亵渎词缀**（昂贵但允许无损重做亵渎槽位！）。
- **腐化之兆/腐敗系**（`Omen of Putrefaction`）：将整件装备所有词缀替换为最多 6 条未揭示亵渎词缀并**腐化**（赌博型，常规工艺慎用）。

### C. 崇高 / 富豪 / 点金系
- **左旋提升之兆 / 右旋提升之兆**（`Omen of Sinistral / Dextral Exaltation`）：下一次崇高石**仅添加前缀 / 后缀**。
- **高階提升之兆**（`Omen of Greater Exaltation`）：下一次崇高石**添加两条**随机词缀。
- **均勻喜悅之兆**（`Omen of Homogenising Exaltation` / `Coronation`）：下一次崇高/富豪添加的词缀必须与装备上**已有词缀共享至少一个词缀标签**（可通过精准控标签极大压缩词缀池；动手前务必用 `craft_data.mjs mods <slot> --tag ...` 实测真实池子！）。
- **催化提升之兆**（`Omen of Catalysing Exaltation`）：消耗首饰上的催化剂品质，提高对应类别词缀的崇高命中权重。
- **左旋加冕之兆 / 右旋加冕之兆**（`Omen of Sinistral / Dextral Coronation`）：下一次富豪石仅添加前缀 / 后缀。
- **左旋煉金之兆 / 右旋煉金之兆**（`Omen of Sinistral / Dextral Alchemy`）：下一次点金石尽可能填满前缀 / 后缀。

### D. 混沌 / 剥离系（修补与洗词缀）
- **削切之兆**（`Omen of Whittling`）：下一次混沌石**强制移除词缀需求等级（`level`）最低**的那条非破裂词缀（多条并列最低时随机移除其一）。
  - *实战核心*：结合 `craft_data.mjs parse-item` 核对每条词缀的精确 `modLevel`，确认垃圾词缀确实是全场最低 `level` 再下手！
- **左旋抺除之兆 / 右旋抺除之兆**（`Omen of Sinistral / Dextral Erasure`）：下一次混沌石**仅移除前缀 / 后缀**（注意新加的词缀仍可能落在任意有空位的一侧）。
- **左旋廢止之兆 / 右旋廢止之兆**（`Omen of Sinistral / Dextral Annulment`）：下一次剥离石（廢止石）**仅移除前缀 / 后缀**。
- **高階廢止之兆**（`Omen of Greater Annulment`）：下一次剥离石移除两条词缀。

### E. 腐化 / 神圣 / 机会系
- **腐化之兆**（`Omen of Corruption`）：下一次瓦尔宝珠必定产生变化（消除“无事发生”结果）。
- **重組之兆**（`Omen of Recombination`，注意当前版本效果）：下一次神圣石**仅重随基底隐含词缀**。
- **機會之兆**（`Omen of Chance`）：下一次机会石不会摧毁底材。

### F. 常用材料官方中文名速查（常见易混项）
- `Preserved Jawbone` = **保存良好的顎骨**，`Ancient Jawbone` = **古老的顎骨**
- `Greater Essence of Sorcery` = **高階巫術精髓**，`Perfect Essence of Sorcery` = **完美巫術精髓**
- `Greater Exalted Orb` = **高階崇高石**，`Perfect Exalted Orb` = **完美崇高石**
- `Greater Chaos Orb` = **高階混沌石**，`Perfect Chaos Orb` = **完美混沌石**
- `Fracturing Orb` = **破裂石**，`Transcendent Alloy` = **超凡合金**
- **注意切勿混淆**：`Omen of the Sovereign` = **領主之兆**（乌拉曼），`Omen of the Liege` = **諸侯之兆**（阿曼纳姆）！

---

## 5. 深渊亵渎（Desecration）骨头体系

- **适用部位**：
  - 武器 / 箭袋：`Gnawed Jawbone`（最大 ilvl 64）/ `Preserved Jawbone`（无限制）/ `Ancient Jawbone`（**最低词缀等级 40**）
  - 防具：`Gnawed Rib` / `Preserved Rib` / `Ancient Rib`（`minModLevel = 40`）
  - 项链 / 戒指 / 腰带：`Gnawed Collarbone` / `Preserved Collarbone` / `Ancient Collarbone`（`minModLevel = 40`）
- **核心特性**：
  - 每件装备同时**最多只能有 1 条亵渎词缀**（若已有亵渎词缀且不满意，需用 `Omen of Light + Orb of Annulment` 精准洗掉再重上）。
  - 揭示时给 **3 选 1**；若搭配 `Omen of Abyssal Echoes`，不满意可重随第二轮 3 选 1。
  - 若搭配 `Essence of the Abyss`（赋予 `Mark of the Abyssal Lord`），可作为后续深渊加工的定向替换锚点。
  - **高阶用法**：先用普通/精髓词缀把同 `ModFamily` 的不需要的领主词缀卡死（Mod Blocking），再开 `Sinistral/Dextral Necromancy` + 领主预兆，常常能把目标亵渎词缀的命中率拉到 **50%–100%**！

---

## 6. 收尾与风控提醒

- **破裂（Fracture）时机**：`Fracturing Orb` 要求装备至少有 **4 条**可破裂词缀（单条目标锁定成功率最高仅 `25%`，若是 2 条都能接受的词缀则 `50%`）。很多时候**直接去市集买别人破裂好的底材**，比自己买白/蓝装+4 词缀赌 `1/4` 便宜得多——务必用 `craft_sim.mjs` + `trade_helper.mjs` 比价后再决定！
- **客户端隐藏权重（Weight Unknown）**：当前版本部分新重做词缀（如法杖的 `more Spell Damage` 与前缀 `+Spell Skills`）在客户端 GGPK 中未公开真实 SpawnWeight（`poe2db` 占位为 `1`）。设计工艺路线时，**对未知权重的高价值词缀，应优先通过“市集直买底材 / 精髓必出 / 合金注入 / 领主亵渎卡池”等确定性手段获取**，尽量避免盲目混沌/崇高硬抽。
