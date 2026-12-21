# What It Said: design

What It Said keeps a dated public record of the wording of 330 GOV.UK guidance pages. Each morning it reads every page, compares it with the wording it last recorded, and stores what changed. A static site shows each change with the words before and after, and the full text of every recorded wording under an address of its own. The project is independent of the government.

## Readers

The record is for advisers on benefits, housing, immigration and employment, and for tax agents, caseworkers, journalists, fact-checkers and researchers. It is also for anybody whose case turns on what a page said on the day they acted on it.

## Purpose

GOV.UK keeps a date of the last major update for every page, but shows it on few kinds of page. An editor can publish an edit as minor, which leaves that date and the page's change history as they were. The record joins two facts for each change: how the wording read before and after, and what GOV.UK's date and change history showed beside it.

## Rules of wording

Five rules govern what the site says and what it covers.

1. Say what GOV.UK's data show, such as 'the date of the last major update was 17 March 2015 before and after', and never that an edit was published as minor, since on guides that date does not always move when a note is added. Never say silent, secret, hidden, stealth or unannounced, since a minor edit is a choice that GOV.UK's editors are allowed to make.
2. The site is unofficial, says so on every page, uses no crest and does not imitate GOV.UK's design.
3. It is a record and not certified evidence. Each page links to the live page and to the UK Government Web Archive, the official archive that The National Archives keeps.
4. Pages that mainly name individuals are out of scope.
5. Labels are given by rules. The methods page and `docs/LABELS.md` report how far the rules agree with a random sample of changed passages that a language model labelled, and say that no person has checked that sample yet.

## Scope

The 330 pages fall into eight topics: benefits, visas and settlement, pay and employment rights, tax and self-employment, housing and renting, students and childcare, health and care costs, and courts, debt and records. The list is in `config/pages.json`, and every path in it was checked against GOV.UK. It was drawn up on 16 December 2026 by Claude Opus 5.5 (`claude-opus-5-5`, effort 'xhigh') from written criteria: pages that people act on when they pay, claim, apply or appeal, starting from GOV.UK's browse pages and main guides, with a few important detailed guides and HTML publications, and without pages that name individuals. No person has reviewed it yet.

## The daily capture

A scheduled GitHub Action, `.github/workflows/capture.yml`, starts at 05:23 UTC each day. GitHub may start scheduled runs late, so the time of every reading is stored.

The capture reads each page from the GOV.UK Content API, `https://www.gov.uk/api/content/<path>`, under the Open Government Licence v3.0. It needs no key. Requests start at least 350 milliseconds apart, so there are fewer than three a second, and the user agent names the project and no person. A page that fails is asked again after 2 and 8 seconds. After five failures the source is taken to be unwell, and the remaining pages get one attempt each. Pages that failed or seemed to be gone are read again at the end of the run. Any that still fail are tried twice more, after pauses of 2 and 5 minutes. Reading stops after 20 minutes, so that everything read can still be stored and pushed before GitHub stops the job at 40 minutes.

Beside the text, the capture keeps GOV.UK's date of the last major update and the page's change history, which the section on major and minor updates describes. The text is taken from the structured content of each page and not from the layout of the web page. That content is made of the parts of a guide, the body of an answer, the sections of a manual or the fields of a transaction. It becomes a list of blocks (parts, headings, paragraphs, list items, table rows and call-outs), with the text and address of every link. A new version is stored only when the text or a link changes. A run log is written every day, also when nothing changed, so that a missed day can be seen. A page that is withdrawn, redirected, removed or restored is an event in its own right.

When the run has stored its record, the workflow commits `data/` under the author's name, pushes it and asks the site to be built again. If the push fails three times, the day is kept on a branch of its own, since a day cannot be read again.

## Alerts

Nobody watches the daily runs, so the workflows open GitHub issues. `scripts/issue.ts` keeps one open issue for each kind of trouble. It opens the issue when there is something to report and adds a comment when the report changes. It closes the issue when nothing is left to report.

The capture's issue is called 'The daily capture needs attention'. It names any step of the workflow that failed, and it reports a run in which more than 5% of the pages could not be read, which is also marked as failed. It lists pages that could not be read for three days or more, pages that now lead to an address outside the record and pages that lost more than 60% of their text. It also lists pages that were withdrawn, redirected, removed or restored, and changes that were held back.

The site workflow, `.github/workflows/site.yml`, opens 'The site could not be built' when a step of the build fails, and names that step. 'The site could not be published' covers failed tests and a failed deployment. The site itself shows a notice when the last successful check is more than three days old, so that readers can see that the record has stopped.

## Held changes

Editors change a few pages a day. One run may find changes of wording on more pages than ten or a tenth of the record, whichever is more, or the same passage changed on more than ten pages. A new template or a fault at the source is then as likely as editing. All wording changes of that run are therefore marked `held`. They stay in the record, but the site, the feeds and the downloads leave them out, and the home page says that changes are waiting.

A person decides about them. `npm run release-held -- <date>` publishes the held changes of that day's run, and `npm run discard-held -- <date> [<path> ...]` drops them, for all pages or for those named. Either way the wordings stay in the record. The ids of dropped changes are listed under `discarded` in `data/index.json`, and a rebuild keeps every decision. The page of such a wording says that a fault or a new template made the difference.

## The back-fill from Common Crawl

The daily checks began on 16 December 2026. Earlier wordings come from copies that Common Crawl, a non-profit body independent of the government, made of the web pages and publishes. `src/backfill.ts` looks up the pages in the indexes of the crawls since October 2025. It reads the copies that were complete and had a status of 200, and extracts the same blocks from the HTML (`src/page-html.ts`). It takes only guides, answers and detailed guides, whose web pages hold the same text as the Content API, and only copies from before the first daily reading of the page. Each version comes from a single copy, so that no wording is pieced together from different editions. For a guide, this means a copy of its first page, which is the only one that describes the whole guide. Pages marked `backfill` in `config/pages.json` came first, then those with copies in the most crawls. Every such version records where its copy lies in Common Crawl's files, and the page of the wording shows how to fetch the same bytes.

The back-fill has clear limits. It found copies of 121 of the 330 pages, 485 versions in all. Of the 406 changes on record on 17 December 2026, 405 come from the copies. In 364 of them, the new wording comes from a later copy, and in 41 from the first daily reading. Such a change is dated as an interval between two readings. The record cannot say on which day the words changed, whether in one edit or several, or whether another wording stood there in between. The median interval is 29 days, 23 intervals are longer than 90 days, and three are longer than 180 days, the longest 280 days. These changes are marked with their source on the site, have a feed of their own, and are never mixed with daily changes.

Two random samples of 40 back-filled changes were judged against their source pages by a language model, Claude Opus 5.5 (`claude-opus-5-5`), on 16 December 2026. The first found 4 changes that GOV.UK had not published, all of them errors of comparison that were then corrected. The second found none. `test/fixtures/backfill-review.json` holds the method and the judgements, which no person has checked yet.

## GOV.UK's major and minor updates

In GOV.UK's publishing system, an editor marks each edit as major or minor. A major update is meant to set `public_updated_at` to the time of publishing and can carry a change note, which enters the page's change history (`details.change_history` in the Content API) and goes to people who subscribe to alerts. A minor update, meant for corrections such as a typing error, leaves the date and the history as they were. The [Inside GOV.UK blog](https://insidegovuk.blog.gov.uk/2013/09/09/when-should-you-add-change-notes/) explains the rule to editors, and the [documentation of the Publishing API](https://docs.publishing.service.gov.uk/repos/publishing-api/api.html) describes the fields.

Detailed guides, guidance, policy papers and HTML publications show that date to readers. Guides, answers, transactions and most other kinds do not. Of the 330 pages in the record, 292 show no date, 34 show the date of the last major update and 4 show a date of another kind (`src/document-types.ts`). The site therefore writes 'last major update, in GOV.UK's data' and never 'the date on the page' for these. Only on pages that show the date does it say that the date shown stayed the same.

On guides, the date is not a reliable mark of a major update. GOV.UK's Content API, as read on 19 December 2026, gave 17 March 2015 as the last major update of `/state-pension`, while the change history of the same page held a note timed 23:01 UTC on 5 April 2026, which is 6 April in London. It describes the very edit that the record holds between two copies of March and April 2026: 'The full basic State Pension rate has changed from £176.45 per week to £184.90 per week.' `/deferring-state-pension` gave 8 November 2024, with two notes of the same moment in April 2026. The web pages of guides do not show their change history either. An unchanged date therefore does not show that an edit was published as minor, and the site never says so. Each change carries only what GOV.UK's data show: the date before and after, and the notes of the change history that are dated between the two readings. The weekly summaries count the changes with which the date or the history moved. The square mark stands only where readers saw a date that stayed the same and the record holds no note from between the readings.

### Notes of the change history

The record holds GOV.UK's notes in three places. Each version keeps the newest note as it stood when the wording was first seen and, under `closing`, as it stood when the wording was replaced. The index keeps the newest note of the latest reading. From the first daily capture of version 0.2.0, the capture also keeps each page's whole change history in `data/pages/<page>/notes.json`, one note to a line, with the reading that first held it (`firstSeen`). A note that GOV.UK removes or rewords stays in the file, and `goneBy` names the first reading without it. A note that comes back loses that mark, so that one faulty response of the API does not mark the history for good. An entry of the Content API with no history at all leaves the file as it was, and a page whose history never held a note has no file.

The file is written only when the history changes, so a quiet day leaves it alone. It touches no version and no change, and so it moves no address of a wording. Readings made before the file existed have none, and the site works without it. The back-fill writes no such file. It keeps the newest note that a copy shows in its version, as before, and the web pages of guides show none.

The site gathers the notes from all three places and puts beside each change those dated after the earlier wording was last seen and no later than the new one was first seen (`notesBetween` in `src/site/record.ts`). Notes are not stored with the changes, so a rebuild derives the same changes as before, and a note read today can stand beside a change between two copies of months ago. Over such an interval a note may belong to an edit other than the one shown, and the site quotes it with its own date. The downloads carry the same notes, in `notes_between` and `notesBetween`. With the whole history as it stood on 19 December 2026, the change of the employers' rates between March and November 2026 would have four notes beside it, where the newest notes alone give one.

The record does not yet read the publication to which an HTML publication belongs, which holds the change history of such pages. Their notes are therefore missing, as for the change to Family court fees (EX50) found on 18 December 2026. Reading them would need a second request for each such page, and a rule to tell notes about the page from notes about the other documents of the same publication.

## Data

The record is kept in plain JSON files, which Git versions and anybody can read.

| Path | Contents |
|---|---|
| `config/pages.json` | The topics and the pages in the record, and the pages marked for the back-fill |
| `data/index.json` | One entry for each page: title, topic, status, dates and counts, and the ids of discarded changes |
| `data/pages/<page>/versions/<time>.json` | One recorded wording: its blocks, GOV.UK's dates, the source, the checksum and, for a copy, where it lies in Common Crawl |
| `data/pages/<page>/changes.json` | The changes of the page, newest first, each with its passages and labels |
| `data/pages/<page>/notes.json` | GOV.UK's change history of the page as the capture has read it since the first capture of version 0.2.0, newest first, one note to a line |
| `data/runs/<date>.json` | The log of each day's check: its times, the number of pages read, and the pages that changed, were held back, were discarded or failed |
| `dist/data/` | The downloads that the build writes: the changes as CSV and JSON, a list of the recorded wordings as CSV, and the label sample |

`<page>` is the path on GOV.UK with `/` written as `__`, and long names are shortened with a checksum. The types are in `src/types.ts` and `src/store.ts`, and `data/README.md` describes the files for people who reuse them. Files in `data/` are written by the capture, the back-fill, the rebuild and the commands for held changes, and never by hand.

## Labels

Each changed passage gets one or more of eight labels: amount, date or period, duty or option, condition, negation, contact details, link and wording. A change with any of the first five is shown straight away. Changes of links, contact details or wording alone are minor edits, which appear when readers turn on a switch.

A passage that stands in another place with the same words is shown once, as moved, and a section that moved as a whole is one move. A move is minor, and stays out of the summary of the change, unless the heading or the sentence that introduces it differs from the old one in a negation, a word of duty or a condition.

The facts behind the labels come from the engine of the sister project StillSays, version 0.2.0, which is copied into `vendor/stillsays-engine` with checksums. `src/passage-facts.ts` adds what government guidance needs. `docs/LABELS.md` sets out the rules and how far they agree with a sample, and `node scripts/vendor-engine.ts` takes a newer engine on purpose. After a change of the rules, `npm run rebuild` derives every change again from the stored wordings.

## The site

`npm run build` writes a static site to `dist/`. It holds the latest changes and a page for every GOV.UK page with its changes and wordings, and the full text of each recorded wording. Topic pages, weekly pages, Atom feeds, the downloads and pages on the methods and the project complete it. The site has no accounts, cookies or analytics, loads nothing from other sites, and can be read without scripts. GitHub Pages serves it. Until a visitor chooses a theme, the site stores nothing in the browser. The choice is then kept in session storage, which the browser drops when the tab is closed, so that nothing the site stores outlasts the visit.

The address of a recorded wording must never change after launch, since people will cite it. It is `page/<path>/on/<day>/` for the first wording found on a day, and a wording found later on the same day adds its time, as in `on/2026-04-11-1832/` (`src/site/paths.ts`). The address follows from the order of the wordings within a day. A wording added later with an earlier time on the same day would move the address of the one already there, and so would a removed version. After launch, a back-fill must therefore add no copy to a day that already has a wording, and no version may be deleted. `src/backfill.ts` refuses copies from the day of a page's first daily reading. It does not yet refuse a copy for an earlier day that already holds a wording from another copy, so a back-fill run after launch needs that check first.

## If the author stops

The record stays in the repository and on the site as it stands. The daily capture stops, and the notice on the site tells readers when the last check was.

GitHub turns off scheduled workflows in a public repository after 60 days without activity in the repository ([GitHub documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)). The capture commits a run log every day, but GitHub's documentation does not say what counts as activity, or whether commits that a workflow pushes with its own token count. Tools that keep schedules alive by committing on a schedule assume that they do, which GitHub has not confirmed. The capture may therefore stop 60 days after the author's last activity. Anybody with write access can turn it on again in the Actions tab of the repository or with `gh workflow enable capture.yml`.

## Look

The site shares its palette and typefaces with the sister sites: ink `#0E2233`, teal `#0F6E6E`, amber `#E8A33D` and paper `#FBFAF6`, set in Spectral, Inter and JetBrains Mono. The signature of its design is a ledger, a dated line down the page with removed words struck through and added words underlined beside them. The target for accessibility is WCAG 2.2 AA.

## Left out of the first version

Email alerts, a connector for assistants, R and Python packages, the whole guidance section of GOV.UK, consultations and caseworker guidance.
