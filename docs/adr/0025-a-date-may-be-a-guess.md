---
status: accepted
---

# A Date may be a guess, written with "?"

A Date already carried whether it was approximate ("c. 1513 BCE"). Users also need Dates they do not know at all but must write so a Span can be drawn, such as Job's birth. Those are not estimates, and drawing them like one overstates what the user knows. We decided that a Date carries a certainty of three levels: exact, approximate ("c.", "ca.", "~", "vers", "env.") and guess, written as a "?" on the year ("2000? BCE", "2000 ? av. n. è.", "? 2000 BCE"). The picker writes "2000? BCE" in English and "2000 ? av. n. è." in French. When both markers appear, the Date is a guess.

On the Timeline, uncertainty shows on the end that carries it: a Span's exact end is solid, an approximate end fades over a short stretch, and a guessed end fades over a long one. Certainty never changes where a Date counts: Periods, Lane order and the Map use the written year whatever its certainty.

## Considered options

- **Approximate only.** No new syntax, but it cannot tell an estimate from a placeholder. Rejected by the user: "an estimate is different from a complete guess".
- **A word ("guess 2000 BCE", "hypothèse …").** Readable, but longer, different per language, and unlike how scholars mark conjectural years. Rejected.
- **A range for one Date ("2100–1900 BCE").** More precise about the doubt, but a bigger change to the model and the Period logic. Left for a later decision; it is still the `SpanInOneValue` error.

## Consequences

- The engine's approximate flag becomes a certainty enum in the parsed Date, the reading and the pick; the index stores it, and the parser version bump re-reads existing Vaults.
- A Span with only one uncertain end is no longer drawn wholly faded.
