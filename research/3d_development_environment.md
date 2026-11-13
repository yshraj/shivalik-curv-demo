# 3D Development Environment - CURV

Audited 2026-11-11, macOS 26.6.2, Apple Silicon (arm64, M4 Pro), 117 GB free. Nothing here builds the tower or the website.

## 1. Skills discovered (skills.sh via `npx skills find`)

| Skill | Installs | Source | Verdict |
|---|---|---|---|
| blender-web-pipeline | 3.9K | freshtechbro/claudedesignskills (1.3K stars, MIT; last push 2025-11) | **Installed** |
| blender-modeling / -materials / -export / -rendering / -cameras (+ ~30 more) | 2-3.4K each | roble3/cc-blender-skill (157 stars, MIT, active 2026-10) | Optional - see below |
| blender-mcp | 2.5K | vladmdgolam/agent-skills (9 stars) | Skip (tiny repo, MCP) |
| Blender (adapter) | 2.9K | sfkislev/flue | Skip (installs a Blender bridge addon) |
| scenario-blender-expert, blender-addon-development, blender-python-addon, ra100 blender-* | <1.5K | various | Skip (add-on dev / animation / rigging; not our need) |
| threejs-fundamentals/geometry/materials/shaders/animation/... | 18-25K | cloudai-x/threejs-skills (4.1K stars, MIT) | Optional, later (website phase) |
| react-three-fiber | 2.4K | vercel-labs/json-render (19.6K stars) | Optional, later (website phase) |
| react-three-fiber | 4.2K | freshtechbro/claudedesignskills | Redundant with the above |
| three-gltf-pipeline-optimization | 6 | avnehsbhatia/ultraui | Skip (<100 installs) |
| cad (text-to-cad), meshy-3d-generation, threejs-3d-generator | 4-15K | various | **Rejected**: AI/CAD generation of imaginary geometry conflicts with "do not invent" |

Already present (pre-existing, not installed by us): `threejs-webgl`, `frontend-design`, `performance`. These cover Three.js generally -> cloudai-x three.js skills are redundant for now.

## 2. Evaluation notes

- **blender-web-pipeline**: SKILL.md + 3 references (bpy API, glTF export guide, optimization strategies) + 3 ~30-line scripts (no network, no subprocess/exec; only `os`, `sys`). skills.sh scan: Gen Safe / Socket 0 alerts / Snyk Low. Content is generic and Blender-4.x era: **verify operator args against Blender 5.2** (the real exporter signature is the source of truth).
- **roble3/cc-blender-skill**: good Blender 5.x notes (Principled v2 quirks, glTF-safe material rules), but every skill routes through a **Blender MCP backend** (`mcp__blender__execute_blender_code`) and links to a shared `text-to-blender` reference. Installing a subset would leave dangling references; installing all is ~35 skills. Not needed: we run **headless `Blender --background --python`**, which is deterministic and scriptable. Revisit only if interactive MCP is wanted (see 6).
- Skills run with agent permissions: reviewed SKILL.md + scripts before installing; no install scripts executed.

## 3. Installed

| Item | Location | Source |
|---|---|---|
| Skill `blender-web-pipeline` | `~/.agents/skills/blender-web-pipeline` (symlinked into `~/.claude/skills/`) | `npx skills add freshtechbro/claudedesignskills@blender-web-pipeline -g -y` |
| Skill `curv-architectural-modeling` (project) | `.claude/skills/curv-architectural-modeling/SKILL.md` | written for this project |
| npm dev tools (project-local) | `node_modules/`, `package.json` | `@gltf-transform/cli` 4.5.1, `gltf-validator` 2.0.0-dev.3.10 |

Verification: `blender-web-pipeline` appears in the live skill list (loadable). The project skill file exists with valid frontmatter; Claude Code lists project skills at session start, so **restart the session once to confirm it appears** (not yet confirmed in this session). No name conflicts observed.

## 4. Environment audit

| Tool | Status | Version / note |
|---|---|---|
| Blender | Installed `/Applications/Blender.app` (not on PATH) | 5.2.2 LTS (build 2026-09-15) |
| bpy | Available inside Blender only (embedded Python 3.13.13) | system python has no `bpy` (and not needed) |
| glTF exporter/importer | OK (`io_scene_gltf2`, with bundled Draco bridge) | verified headless |
| Cycles | OK | CPU + Metal GPU (M4 Pro 20-core) visible headless |
| System Python | 3.9.6 (Apple) | only for light scripts; Blender uses its own |
| Node | v26.4.0 | working |
| npm / pnpm | 11.17.0 / 10.30.1 | working |
| gltf-transform CLI | Installed local, 4.5.1 | `npx gltf-transform`; `inspect` tested |
| glTF-Validator | Installed local | tested on a throwaway triangle GLB (0 errors) |
| Draco | Blender exporter Draco + gltf-transform draco (bundled) | no standalone `draco_encoder` needed |
| MeshLab | Not installed | optional; not needed |
| three / @react-three/fiber / drei | **Not installed** | deferred to website phase |
| Project config | Created `package.json` (new; nothing existed) | no existing files overwritten |

`npm audit`: 4 moderate advisories (glob/minimatch via CLI dev tooling). Dev-only, not shipped; **not force-fixed**.

## 5. Needed now vs later

| Now (standalone modeling) | Later (website) |
|---|---|
| Blender 5.2.2 headless, glTF exporter | three, @react-three/fiber, @react-three/drei |
| gltf-transform, glTF-Validator | R3F / three skills (optional) |
| `curv_params.json`, generator scripts | KTX2/meshopt decoders, Vite/Next setup |
| env_check, validate scripts | Draco decoder hosting |

## 6. MCP / additional tools

- **None required.** Headless Blender covers generation, render and export.
- Optional: a Blender MCP server + add-on for live viewport iteration (e.g. `ahujasid/blender-mcp`). Needs a Blender add-on and a local socket; **not installed - needs your confirmation**, and it changes the trust surface (arbitrary Python execution in Blender).
- Optional: MeshLab / gltf-viewer for visual inspection; `npx @gltf-transform/cli` already gives stats. Visual check can use Blender's own render or a local three.js viewer in the website phase.
- No API keys, paid services or elevated permissions were needed.

### 6a. Blender MCP - installed 2026-11-11 (user approved)

| Item | Detail |
|---|---|
| Server | `mcp-for-blender` 2.2.7 (PyPI; formerly `blender-mcp`), repo `ahujasid/blender-mcp` (MIT, ~34K stars, active) |
| Registered | project scope, `.mcp.json`: `uvx mcp-for-blender==2.2.7`, env `DISABLE_TELEMETRY=true` (pinned version; no `curl \| sh` installer used) |
| Add-on | `~/Library/Application Support/Blender/5.2/scripts/addons/blender_mcp.py`, enabled in user prefs, auto-starts on Blender launch |
| Socket | `127.0.0.1:9876`, no authentication (anyone on this machine can run Python in Blender while it is open) |
| Verified | Blender 5.2.2 launched; port listening; `get_scene_info` over the socket returned the default scene |
| Not verified | Claude Code tool calls: server shows **Pending approval** until approved in an interactive `claude` session, then restart |
| Safe mode | Off (`BLENDER_MCP_SAFE_MODE=1` blocks file read/write needed for export/save). Turn on if generating only in-scene |
| Optional add-on features | Poly Haven / Sketchfab / Meshy / Tripo asset fetch exist in the add-on; **not used** here (they pull or generate external geometry, against the no-invention rule) |

Use MCP for live inspection/iteration; keep the generator scripts as the reproducible source (anything built interactively must be moved into `modeling/scripts/`).

## 7. Recommended folder structure

```
shivalik-curv/
  research/                  # read-only source of truth (do not edit)
  modeling/
    params/curv_params.json  # confidence-tagged parameters (created)
    scripts/                 # env_check.py, validate_glb.mjs (created); generator, materials, lighting, export (to come)
    blend/                   # generated .blend files (gitignore-able)
    exports/                 # .glb outputs
    renders/                 # calibration renders / overlays
    reports/                 # validation + calibration reports
  .claude/skills/curv-architectural-modeling/
  package.json               # gltf tooling only
  web/                       # (future) R3F app - not created
```

Commands: `npm run env:check`, `npm run glb:validate <file>`, `npm run glb:inspect <file>`, `npm run glb:optimize <in> <out>`.

## 8. Open items / not done
- Project skill discovery after restart: unconfirmed.
- Blender-5.2 compatibility of `blender-web-pipeline` examples: unverified until the exporter is run on real geometry.
- Lean direction, twist direction, plate/core dimensions remain `null`/estimate in params - need plan tracing or INI CAD (see `missing_references.md`).
- Generator script, materials and camera setup intentionally not written (no building yet).
