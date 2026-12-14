# 2026-12-15 — How sights are verified against Wikipedia and Wikidata

**Status:** decided by the data agent for this pass; open to owner review.

## Context

403 of 888 sights had no verification record. No search engine was reachable, but `curl`/Node
`fetch` reached the Wikipedia and Wikidata APIs. The verification format (`data/SCHEMA.md`) needs
a real, cited source for every "confirmed" or "corrected" entry.

## Decision

1. Verify with a script (`scripts/verify-wikidata.mjs`), not by hand. Its matching rules are pure
   functions in `scripts/verify/match.mjs`, tested offline on evidence recorded from the real APIs.
2. A sight is confirmed when a Wikipedia article (or its Wikidata item) names it and puts it within
   400 m (single site), 1 km (area) or 3 km (town, island, park, mountain) of the file point. The
   400 m limit stays below the ~500 m GCJ-02 shift; China points shifted east by 350–750 m and
   source points published to 2 decimals or whole arc-minutes are flagged, never confirmed.
3. The script never writes "confirmed" or "corrected" without a source URL and the date the
   response was retrieved. It never moves a sight on its own: moves come only from a reviewed list
   (`scripts/verify/corrections.json`) and are recorded as "corrected" with `old -> new`.
4. When a sight's name does not match its article, a person adds an alias
   (`scripts/verify/aliases.json`). The alias picks the page and shuts out namesakes; the distance
   check still applies, and the note says the match came from an alias.
5. Categories are not changed from Wikidata's P31: its kinds are worded for an encyclopedia, the
   dataset's for a visitor. The note keeps the first three kinds for a reader.

## Consequences

Coverage 485 → 798 of 888. 90 sights stay unconfirmed with a reason. Wikimedia rate-limits this
address, so a fresh full run takes about two hours; the response cache makes reruns free. Rail
times are outside this pass and stay labelled as estimates.
