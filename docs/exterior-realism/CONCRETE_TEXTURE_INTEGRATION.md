# Concrete texture integration

Written for: engineers picking up the material work. Status: BLOCKED, not integrated.

## Status

Not integrated into `web/src/tower.ts`. No texture files added to `web/public/textures/`.

Reason: the brief allows concrete only with validated UV0 on the slab and exoskeleton, or behind a development flag until UV0 is ready. UV0 exists only in the candidate lightmap GLB, which is not shipped (see `UV0_SLAB_EXOSKELETON.md`, "Decision needed"). Without it, a concrete map would sample one texel per face on the production model. I did not add untested shader code behind a flag, so nothing in this change touches concrete.

## Texture candidates (checked, not used)

Processed sets from `modeling/scripts/process_textures.py` (scratchpad `tex_out`, 6.8 MB total, not copied into the repo):

| Set | Source | Licence | Maps | Notes |
|---|---|---|---|---|
| Concrete034 | ambientCG | CC0 | albedo, normal, ORM, height | 2K source, 2048 output for cast concrete |
| Concrete046, Concrete025 | ambientCG | CC0 | as above | slab, core |
| Asphalt031, PavingStones142/136, Ground109/096A | ambientCG | CC0 | as above | roads and ground, not in scope here |

Licence per `docs/exterior-realism/02_asset_licences.md`. Texture sources were fetched by `modeling/scripts/fetch_textures.py` and are git-ignored under `modeling/textures/src/`.

## Plan once UV0 ships

1. Copy processed `*_albedo.webp`, `*_normal.webp`, `*_orm.webp` for the chosen set into `web/public/textures/`. Mobile too, if used.
2. In `tower.ts`, only for `CURV_Slab` and `CURV_Frame_White`, map albedo, normal, and ORM through the `uv` attribute (UV0).
3. Albedo is sRGB. Normal and ORM are non-colour. Set `texture.colorSpace` accordingly.
4. Exoskeleton albedo: normalise its mean (linear) so colour × map stays near `#eeece6`, otherwise the tower greys out.
5. With maps on, disable the procedural fine bump and fine mottling (`tower.ts` lines near 147–165). Keep only the low-frequency streaks. Add the flag to `customProgramCacheKey`.
6. Enable only when `geometry.attributes.uv` exists. Current `curv.glb` and the shipped `curv_lm.glb` have no usable UV0.
7. Swap neutral 1×1 placeholders in after first frame, so there is no recompile on the load path.
8. Mobile: 1024 px or smaller. Three 2048 maps are about 65 MB GPU memory, against about 73 MB total phone budget.

## Not verified

- Any render with concrete maps (no UV0 in served assets).
- Texture memory on device, mipmapping, texel density on screen.
- Performance impact.
