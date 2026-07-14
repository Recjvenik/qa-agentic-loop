# App notes

Quirks discovered while writing tests, kept here so the next story doesn't
rediscover them by trial-and-error. Check this file before writing new specs
or helpers; add to it whenever a test reveals something surprising about how
the app under test behaves (not what a specific page does — that belongs in
the spec's own comments).

Organize by section as patterns emerge, e.g.:

```
## App-wide

- (framework quirks, auth behavior, timing issues, ARIA gaps, etc. that
  apply across the whole app)

## <Feature/panel name>

- (selector conventions, modal text, endpoint mappings, and other quirks
  specific to one panel/flow)
```

Nothing has been discovered yet for this app — this file starts empty and
builds up over time as Stage 2/2.5 of the qa-loop skill hits real quirks.
