# `craft_sim.mjs` 配方决策树 Schema 参考

`craft_sim.mjs` 接收一个 JSON 工艺计划文件（例如 `/tmp/craft-plan.json`），运行蒙特卡洛模拟（默认 10,000 次）并自动读取 `poe2db` 词缀池与 `poe.ninja` 当前赛季实时价格，输出**单次做成概率、每步通过漏斗、顺风单次成本、做出 1 件成品的期望成本（含 P50/P75/P90 预算分位数）、各材料期望消耗清单，以及与市集预期售价对比的净利/ROI**。

```bash
node .agents/skills/poe2-crafting-advisor/scripts/craft_sim.mjs /tmp/craft-plan.json --iterations 10000
```

---

## 顶层字段结构

```json
{
  "name": "工艺方案名称",
  "slot": "Wands",
  "league": "Conquerors of Wraeclast",
  "startBase": {
    "rarity": "magic",
    "ilvl": 82,
    "costDiv": 2.0,
    "mods": [
      { "type": "Prefix", "textIncludes": "+4 to Level of all Lightning Spell Skills", "fractured": false }
    ],
    "randomFillerPrefixes": 0,
    "randomFillerSuffixes": 1,
    "baseExcludeTags": []
  },
  "priceOverrides": {
    "Transcendent Alloy": 0.5
  },
  "weightOverrides": {},
  "economics": {
    "targetValueDiv": 14.0,
    "salvageValueDiv": 4.0
  },
  "steps": [ ... ]
}
```

### 关键配置说明
- `slot`：支持所有 `poe2db` 部位 slug 或中文别名（如 `Wands` / `法杖` / `Amulets` / `Body_Armours_int`）。
- `startBase`：
  - `rarity`：`"normal"` | `"magic"` | `"rare"`
  - `costDiv`：单个起始底材的市集单价（单位 Divine，推荐先用 `poe2-trade-search` 实查填入）。
  - `mods`：底材自带词缀，支持 `{ type, family, textIncludes, minLevel, fractured, desecrated }` 自动匹配真实词缀，或 `{ custom: true, type, text, level, families, tags, fractured }` 手动声明。
  - `randomFillerPrefixes` / `randomFillerSuffixes`：自动为起始底材填充 N 条随机垃圾前缀/后缀（用于真实模拟买来的带杂词底材）。
- `priceOverrides`：覆盖任意材料单价（单位 Divine），**尤其用于补全 `[Missing Prices]` 中 `poe.ninja` 未收录的新赛季材料（如某些 Alloy）**。
- `economics`：
  - `targetValueDiv`：成品的市集预期售价（Divine，由 `poe2-trade-search` 实查同类成品挂单区间获得）。
  - `salvageValueDiv`：流程走到 `"SALVAGE"` 分支时，副产品/次品大约能卖回血的金额（Divine）。

---

## 步骤（`steps[]`）支持的动作（`action`）

每个步骤包含：`id`, `label`, `action`, `check`（可选）, `onPass`, `onFail`, `onNotExecutable`（可选）, `costItems`（可选，默认根据动作和预兆自动推导）。

终止状态保留字：
- `"SUCCESS"`：达成目标成品
- `"SALVAGE"`：虽未达完美目标，但可卖出回血（计入 `salvageValueDiv` 回血）
- `"FAIL"` 或 `"RETRY_BASE"`：底材报废，需重买底材重开

| `action` | 专属参数 | 支持的 `omens` | 说明 |
| --- | --- | --- | --- |
| `transmute` | `tier`: `normal`/`greater`/`perfect` | — | 白 → 蓝（minModLevel: 1/44/70） |
| `augment` | `tier`: `normal`/`greater`/`perfect` | — | 蓝 + 1 词缀（minModLevel: 1/44/70） |
| `regal` | `tier`: `normal`/`greater`/`perfect` | `sinistral_coronation`, `dextral_coronation`, `homogenising_coronation` | 蓝 → 黄 + 1（minModLevel: 1/35/50） |
| `exalt` | `tier`: `normal`/`greater`/`perfect` | `sinistral_exaltation`, `dextral_exaltation`, `greater_exaltation`, `homogenising_exaltation` | 黄 + 1（或 +2）词缀（minModLevel: 1/35/50） |
| `chaos` | `tier`: `normal`/`greater`/`perfect` | `whittling`, `sinistral_erasure`, `dextral_erasure` | 删 1 加 1（`whittling` 删最低 level 非破裂词缀） |
| `annul` | — | `sinistral_annulment`, `dextral_annulment`, `light`, `greater_annulment` | 移除 1（或 2）条非破裂词缀；`light` 只移亵渎词缀 |
| `essence` | `essenceName`: 精确精髓/合金名 | `sinistral_crystallisation`, `dextral_crystallisation` | 普通/高阶精髓蓝→黄；完美/腐化/合金黄装删 1 加 1 |
| `fracture` | — | — | 至少 4 条非破裂词缀时随机锁 1 条 |
| `desecrate` | `bone`: 骨头名, `lord`: `ulaman`/`amanamu`/`kurgal`, `prefer`: `[matchObj...]`, `exclusiveOnly`: bool | `sinistral_necromancy`, `dextral_necromancy`, `abyssal_echoes`, `sovereign`, `liege`, `blackblooded` | 深渊 3 选 1（`abyssal_echoes` 允许重随一次） |
| `custom` | `successRate`: `0..1`, `costItems`: `[...]` | — | 自定义概率转移（如重组器、瓦尔双瓦等） |
| `check_only` | — | — | 不消耗通货，仅根据 `check` 做条件分流 |

---

## 条件语法（`check` 与 `prefer`）

- 逻辑组合：`allOf: [...]`、`anyOf: [...]`、`not: {...}`
- 词缀存在判断 `hasMod`：
  ```json
  {
    "hasMod": {
      "type": "Suffix",
      "family": "IncreasedCastSpeed",
      "textIncludes": "Cast Speed",
      "minLevel": 60,
      "maxTier": 2,
      "fractured": false,
      "desecrated": false
    }
  }
  ```
- 多词缀计数 `countMods`：
  ```json
  {
    "countMods": {
      "match": { "type": "Suffix", "tag": "resistance", "minLevel": 50 },
      "count": { "min": 2 }
    }
  }
  ```
- 槽位数量：`prefixCount`, `suffixCount`, `totalMods`, `openPrefixes`, `openSuffixes`（可传数字或 `{ "min": 1, "max": 2 }`）。

---

## 循环洗词缀的写法示例（如消磨预兆洗低级词缀）

可以在步骤里把 `onFail` 指回自身（或指去剥离/重洗步骤），`craft_sim.mjs` 内置单次尝试最大动作保护（200 步）防止死循环：

```json
{
  "id": "whittle_junk",
  "label": "Omen of Whittling + Greater Chaos Orb 洗掉最低级垃圾词缀",
  "action": "chaos",
  "tier": "greater",
  "omens": ["whittling"],
  "check": {
    "hasMod": { "type": "Suffix", "family": "IncreasedCastSpeed", "maxTier": 2 }
  },
  "onPass": "SUCCESS",
  "onFail": "check_safe_to_retry"
}
```
先用 `check_safe_to_retry`（`action: "check_only"`）确认核心词缀还在且没变成最低级词缀，若是则跳回 `whittle_junk` 继续洗，否则走 `SALVAGE` 或 `FAIL` 止损！
