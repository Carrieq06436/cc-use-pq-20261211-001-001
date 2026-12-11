export const fresh = () => ({
  revision: 0,
  minute: 480,
  nextCase: 1,
  nextEvidence: 1,
  nextLine: 1,
  cases: {},
  operations: {},
  events: [],
  published: {},
});
export function clone(state) {
  return structuredClone(state);
}
