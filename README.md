# What It Said

What It Said is an unofficial, dated record of the wording of 330 GOV.UK guidance pages. They cover benefits, visas and settlement, pay and employment rights, tax, housing, students and childcare, health and care costs, and courts, debt and records. Each morning it reads every page and stores any change of wording. Its site, <https://pablobernabeu.github.io/what-it-said/>, shows what was removed and added, when the new wording was first seen, and whether GOV.UK's date of the last major update moved with it. Every recorded wording keeps an address of its own that can be cited.

It is meant for advisers, caseworkers, journalists, researchers and anybody else who needs to show what a GOV.UK page said on a given day. GOV.UK keeps a date of the last major update for every page, but 292 of these 330 pages show no date to readers. An edit published as minor changes neither that date nor the page's own list of changes.

## Limits

The record is unofficial, and nobody certifies it. Where a dispute turns on the wording of a page, compare the entry with the copy in the UK Government Web Archive and cite both. The site describes what changed and does not judge the law or whether a change was right.

Labels such as 'amount', 'condition' or 'negation' are given by fixed rules. They were checked against a random sample of 100 changed passages that a language model, Claude Opus 5.5, labelled before it saw the rules' labels. No person has checked that sample yet, and the same model wrote the rules, so the figures show how far the rules agree with one reading. Of the passages that the rules called more than a minor edit, the reading agreed for 56 of 65 (86%), and the rules found 56 of the 60 that the reading called so (93%). `docs/LABELS.md` gives the figures for every label and the known mistakes.

Where a change has many passages, an entry quotes the few that fixed rules rank highest. When the same language model read 60 entries beside their passages, about one in twenty led with a lesser passage than the one that mattered most. No person has checked that reading, and the ranking of moved passages has changed since. The page of the change always lists every passage.

The daily checks began on 16 December 2026. Earlier changes come from copies that Common Crawl made of 121 of the pages. Such a change can only be dated as lying between two readings, often weeks and sometimes months apart, and the longest interval is 280 days. The other 209 pages have no wording on record from before the daily checks.

## The daily capture

A scheduled GitHub Action reads every page from the GOV.UK Content API at 05:23 UTC, with fewer than three requests a second and a user agent that names no person. It stores a new version only when the text or a link has changed, and writes a log every day, so that a missed day can be seen. It then commits the record to this repository, and the site is built again from it.

When one run finds changes on many pages at once, a new template or a fault at the source is likelier than editing. Those changes are then held back until a person has looked at them. A failed run, a run in which more than 5% of the pages could not be read, and a failed build each open a GitHub issue, and the next good run closes it. The site shows a notice when its last successful check is more than three days old. `docs/DESIGN.md` describes the capture, the back-fill and the data in full.

## Running it

The code needs Node 22.18 or later, which runs TypeScript directly, and has no runtime dependencies.

```bash
npm ci                        # the tools for checks, the build and the browser tests
npm run check                 # type checks
npm test                      # unit tests
npm run build                 # writes the site to dist/ from the record in data/
node src/site/check-links.ts  # checks every link and anchor in dist/
npm run serve                 # serves dist/ on this computer
npm run test:e2e              # browser tests with Playwright, after a build
```

`npm run capture` reads every page from GOV.UK and adds what changed to `data/`. `npm run rebuild` derives every change again from the stored wordings, which is needed after a change to the rules for comparing or labelling. `npm run backfill` collects copies from Common Crawl. `npm run release-held -- <date>` and `npm run discard-held -- <date>` decide about held changes. Files in `data/` are written by these commands and never by hand.

## Licences

The code is under the MIT licence. The text of GOV.UK pages in the record is Crown copyright, reused under the Open Government Licence v3.0 with this attribution:

> Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

The dates, labels and summaries that the record adds are by Pablo Bernabeu, under the Creative Commons Attribution 4.0 licence, as `data/README.md` says. The typefaces are under the SIL Open Font License.

## Related tools

Other tools follow changes to UK government guidance in other ways. Free Movement's [Immigration Updates Dashboard](https://updates.freemovement.org.uk/) checks hourly for changes to Home Office guidance, legislation, case law and reports on immigration and legal aid, and shows the differences. Its digests and the search of its archive are for Free Movement's members. Civil Help's [law changes tracker](https://civilhelp.co.uk/law-changes) lists changes to legislation and GOV.UK guidance that its guides rely on, with a note of the effect and a link to the source. [ILR Tracker](https://ilrtracker.com/) helps visa holders plan for indefinite leave to remain and reports changes to the rules. The [HMRC manual tracker](https://github.com/mt568/hmrc-manual-tracker) records wording changes in selected HMRC internal manuals in a public repository, checking each manual in full about once a week. Many GOV.UK pages keep their own list of major updates, and the [UK Government Web Archive](https://webarchive.nationalarchives.gov.uk/), kept by The National Archives, holds official copies of GOV.UK taken at intervals. What It Said adds a daily, word-by-word record of a fixed set of guidance pages across many areas, including the edits published as minor.

## If the author stops

The record stays in this repository and on the site as it stands. The daily capture stops, and the site's notice tells readers the date of the last check. GitHub turns off scheduled workflows in a public repository after 60 days without activity. Its documentation does not say whether the capture's own daily commits count, so the capture may stop 60 days after the author's last activity. Anybody with write access can turn it on again in the Actions tab.

## Citing

To cite the record as a whole:

> Bernabeu, P. (2026). *What It Said* (Version 0.1.0) [Computer software]. https://pablobernabeu.github.io/what-it-said/

`CITATION.cff` holds the same details for reference managers. To cite one wording, use the sentence that its page gives, with its address and the day on which you opened it.

## Problems and corrections

Please report a mistake, a fault of the site or a page worth adding by [opening an issue](https://github.com/pablobernabeu/what-it-said/issues). Issues are public, so please leave out anything about your own case. For anything that should not be public, please write to the author through [pablobernabeu.github.io](https://pablobernabeu.github.io). Corrections are made by hand, and each one is a dated change in the history of this repository. Security problems go through [a private report](https://github.com/pablobernabeu/what-it-said/security/advisories/new). `.github/CONTRIBUTING.md` explains how to contribute code.
