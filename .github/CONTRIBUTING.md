# Contributing to What It Said

Thank you for considering a contribution.

## Reporting a mistake in the record, or proposing a page

Please open an issue at <https://github.com/pablobernabeu/what-it-said/issues>
with the address of the entry and what is wrong with it. Issues are public, so
please leave out anything about your own case. Mistakes are corrected by hand,
and each correction is a dated change in the history of the repository.

To propose a page, give its address on GOV.UK and say who relies on its wording.
Pages that mainly name individuals are out of scope. The list is in
`config/pages.json`.

## Setting up

What It Said needs Node 22.18 or later, which runs TypeScript directly.

```bash
npm ci
npm run check       # types
npm test            # unit tests
npm run build       # writes the site to dist/
npm run serve       # serves it on this computer
npm run test:e2e    # browser tests, with Playwright
```

## Conventions

- Files in `data/` are written by the capture, the back-fill, the rebuild and the
  commands for held changes, never by hand.
- A false change is worse than a missing one.
- The wording rules are in `docs/DESIGN.md`. The site describes what changed and
  what GOV.UK's data say about it, and does not guess at reasons.
- The site is unofficial and must not look official. It uses no crest and none of
  GOV.UK's design.
- After a change to the labels or the comparison, run `npm run rebuild` and draw a
  fresh sample for `docs/LABELS.md`.

## Pull requests

Please base your work on `main`, keep the change focused, and add or update tests
with the code. The workflows check every pull request.

By contributing, you agree that your contribution is licensed under the MIT licence
and that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md).
