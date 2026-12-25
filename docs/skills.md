# Skills library and damage calculator

The skill library is for adding, inspecting and removing gems. Active gems appear above their linked supports. It has no enable checkboxes or main-skill buttons.

A single floating card previews a gem on hover and stays at that position when clicked. Clicking a different gem replaces its contents; Escape, the close button or an outside click dismisses it. Pinned cards allow scrolling, selection, copying and explicit external lookup. They do not allocate sidebar width. Gem details use the Chinese-only presentation policy in `shared/gemPresentation.ts`.

Each actual gem has an individual remove action. Removing a support preserves the active gem; removing one active preserves other gems in that group. Empty groups are removed. Removing an output gem selects another remaining active, while removing a preceding gem/group preserves the output's identity. A generated equipment/passive skill is not a removable gem: its disabled remove action explains that its source must be removed instead. Linked supports in those groups can still be removed.

The right-hand calculator has:

- **Output skill**: a single active gem, identified by group **and gem** indices. This selects the native PoB active skill belonging to that instance, not just the group's first skill.
- **Participating skills**: multiple active gems, including the output. The selection controls native gem/group enable flags and each selected group's Full DPS inclusion. Linked support gems are enabled automatically. Existing skill effect settings and PoB conditions still govern their effects.

The selected skill's Combined/Total DPS and native aggregate Full DPS are different readouts. Aggregate DPS is not a promise that the character can cast every selected skill simultaneously. An empty library has no selected output, rather than presenting PoB's implicit unarmed default as a selected gem.

`POST /api/builds/:id/calculation` takes `{ output: {groupIndex, gemIndex}, enabledSkills: [{groupIndex, gemIndex}] }`. Selection validation precedes mutation; failed native selection rolls back the XML. `POST /api/builds/:id/skills/remove-gem` takes one gem reference. Both persist through the normal build mutation/XML path. Legacy toggle/main-skill endpoints remain compatible, but the new UI no longer calls them.

Validation includes real worker tests for a group with two active gems, support application, invalid selection rollback, XML reload, deletion/index shifts and deletion of the last gem; API validation; and presentation tests for Chinese-only content and the separation of library/calculator controls.
