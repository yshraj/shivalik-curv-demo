# CURV UX and realism plan

Branch: `redesign-realism`, cut from `mobile-site`. Nothing is pushed or deployed.

## Baseline findings

- Trees: bright, smooth leaf masses. The strongest "game" cue.
- Glass: flat blue stripes with little reflected-sky gradient.
- Lighting: hemisphere light and sky environment both supply ambient, so shadow sides are lifted and forms look flat.
- Ground: one flat tan field, very visible from the aerial stop.
- Desktop UI: caption card, stop dots, a time slider and time buttons (the same control twice), reset, credit and disclaimer are all on screen.
- Mobile: no 3D model. The walkthrough has a chip row, a tool row, a plan button and markers.
- Many of the 12 techniques already exist behind `?fx=` tokens. The work there is measure, tune, keep or reject.

## Phases, dependencies, risks

| Phase | Work | Depends on | Main risk | Expected gain | Cost |
|---|---|---|---|---|---|
| B | Desktop and mobile UX | - | Existing tests rely on current controls | Clear first visit | None |
| C | Real 3D tower on the mobile site | B | Two builds sharing `web/src`; phone GPU | 3D on phones | +three.js on that route |
| D | Light balance, materials | capture script | Night and golden keyframes drift | Largest visual gain | Near zero |
| E | 12 techniques, one token each | D | Draw-call headroom is almost zero | Incremental | Per technique |
| F | Regression, cross-browser | all | No physical phone available | - | - |

Draw calls are at the budget (170 of 200 desktop, 89 of 90 phone), so realism must come from
materials and light, not geometry or extra render passes.
