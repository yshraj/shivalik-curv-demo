// Small shared state between the Home entry and the walkthrough page.
// Not persisted: a reload or a deep link starts without the entry clip.
export const entryState = {
  /** true while the entry (tap) started the walkthrough */
  handoff: false,
};
