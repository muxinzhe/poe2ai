# Equipment Affix Priority Format (`<Notes>`)

In `poe2ai`, the build's native PoB `<Notes>` text is rendered directly at the bottom of the **Equipment (`装备`)** page as clean slot cards.

Keep `<Notes>` focused on **actionable gear purchasing / crafting affix priorities** — do NOT duplicate passive tree lists, full skill rosters, or long chat commentary that already live in the Passive/Skills views or the conversation.

## Formatting Rules

1. Use `### <部位>（<核心底材/暗金提示>）` for each slot that needs attention; the UI automatically arranges multiple `###` sections into a clean 2-column grid of slot cards.
2. Use these exact tier prefixes so the UI renders color-coded priority badges:
   - `- **P0 必选**：...` (amber badge — hard breakpoints: resists, spirit, attributes, mandatory `+技能等級`, core unique roll threshold)
   - `- **P1 核心**：...` (blue badge — highest value DPS/EHP affixes, ideally with real PoB-measured gains like `+100 ES ≈ +5.8% EHP`)
   - `- **P2 补强**：...` (neutral badge — nice-to-have stats when budget allows)
   - `- **避坑**：...` (red badge — dead/harmful mods to avoid when shopping)
3. Keep each slot concise (3–4 bullet lines). If you placed a reference target item in the Item Pool for comparison, mention `参考装已加入装备库` in the slot heading.

## Example Template

```markdown
### 手套（推薦：高能量護盾底材｜參考裝已加入裝備庫）
- **P0 必選**：混沌抗性 ≥ 25%、敏捷 ≥ 20（滿足輔助寶石需求）
- **P1 核心**：最大能量護盾（+100 ES ≈ +5.8% EHP）、施法速度（+10% ≈ +6.9% DPS）
- **P2 補强**：冰霜/閃電抗性溢出、稀有度
- **避坑**：附加攻擊點傷（法術不吃）

### 主手武器（核心：法杖）
- **P0 必選**：+4 冰霜法術技能等級（每 +1 等級 ≈ +11.2% DPS）
- **P1 核心**：法術傷害、法術暴擊率、施法速度
- **P2 補强**：獲得額外冰霜傷害、最大魔力
- **避坑**：物理/攻擊詞綴、低底材等級

### 核心暗金：藍焰護腕（若採用轉冰流派）
- **P0 必選**：只需確認「火焰傷害轉化為冰霜傷害」完整，其餘數值優先看高火焰抗性
```
