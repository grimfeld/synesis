// Edits of one page, one after the other: one made while another is being
// saved waits for it, and is never dropped.
import { registerFlush } from "./pending";

/** The end of the last edit asked for, by page. */
const last = new Map<string, Promise<void>>();

/**
 * Run `edit` once every edit of page `id` asked for before it is over, failed
 * ones included, and answer what it answers. What waits is a pending write
 * (`flushPending`): closing the Window or the Vault lets it land first.
 */
export function inTurn<T>(id: string, edit: () => Promise<T>): Promise<T> {
  const answer = (last.get(id) ?? Promise.resolve()).then(edit);
  const over: Promise<void> = answer.then(
    () => {},
    () => {},
  );
  last.set(id, over);
  const landed = registerFlush(`edits:${id}`, () => over);
  void over.then(() => {
    landed();
    if (last.get(id) === over) last.delete(id);
  });
  return answer;
}
