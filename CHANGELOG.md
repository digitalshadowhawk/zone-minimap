# Changelog

## Unreleased
New Features
- Minimap HUD showing which section of a configured map the tracked token is in
- Level-aware zones (rectangle, ellipse, polygon, multipolygon with holes, catch-all) with priorities, defined in code
- Minimap anchors just right of the scene navigation by default, and takes the shape of the current section's image
- Arudora Isle (*Bastion of Blasphemies*) map configuration

Development
- Authoring helpers in `tools/dev.mjs` (not shipped): `sceneInfo()`, `dumpRegions()`, `dumpZones()` and a zone debug overlay
