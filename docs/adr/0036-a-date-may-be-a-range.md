---
status: accepted
---

# A Date may be a range

The Date certainty ADR (0025, `a-date-may-be-a-guess`) left a range in one Date for later, and the parser refused one as a Span in one value. A Date may now be a range, or a century, which is a range. It means one moment somewhere within those years.

## Considered options

- **Write a start and an end.** Rejected: that is a Span, and says the thing lasted that long.
- **Keep the range as a note and date by its middle.** Rejected: the app would show a year that nobody claims.
- **Allow it on finds only.** Rejected: births, deaths and Events are dated by ranges too.

## Consequences

- Someone who types a whole lifespan into Born is no longer refused. The field says that it reads one moment, and that a start and an end are two Dates.
- A range is drawn unlike a Span everywhere a Date is drawn.
