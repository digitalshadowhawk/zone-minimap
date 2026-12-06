# Changelog

## 0.1.0
New Features
- Region behavior functionality that allows minimap sections to be configured in-game
- layered configs -- configurations that are shipped with the module will display for matching scenes, but GM-configured regions will override

## 0.0.1
New Features
- Minimap HUD showing which section of a configured map the tracked token is in
- Level-aware zones (rectangle, ellipse, polygon, multipolygon with holes, catch-all) with priorities, defined in code
- Minimap anchors just right of the scene navigation by default, and takes the shape of the current section's image
- Arudora Isle (*Bastion of Blasphemies*) map configuration

Development
- Authoring helpers in `tools/dev.mjs` (not shipped): `sceneInfo()`, `dumpRegions()`, `dumpZones()` and a zone debug overlay
