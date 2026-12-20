# The record

These files hold the wording of GOV.UK pages as it stood on the dates given. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The record is unofficial, and GOV.UK has not approved it. Earlier wordings were read from copies in [Common Crawl](https://commoncrawl.org/), as each file says.

The dates, labels and summaries that the record adds are by Pablo Bernabeu, under the [Creative Commons Attribution 4.0 licence](https://creativecommons.org/licenses/by/4.0/).

| Path | Contents |
|---|---|
| `index.json` | One line for each page: title, topic, status, dates and counts |
| `pages/<page>/versions/<time>.json` | One recorded wording: text blocks, dates and source |
| `pages/<page>/notes.json` | GOV.UK's change history of the page as the capture has read it, one note to a line, with the reading that first held each note. Kept from the first daily check of version 0.2.0 |
| `pages/<page>/changes.json` | The changes of that page, newest first |
| `runs/<date>.json` | The log of each daily check: pages read, changed, held back and failed |

`<page>` is the address on GOV.UK with `/` written as `__`, and long names are shortened. The fields are described in `src/types.ts`. The files are written by the capture, so please report a mistake and do not edit them.

When a daily check finds changes on more than a tenth of the pages, or the same passage changed on more than ten pages, its changes are marked `held` and kept off the site until somebody has looked at them. `npm run release-held -- <date>` publishes them, and `npm run discard-held -- <date>` drops them. The wordings stay in the record either way, and the ids of dropped changes are listed under `discarded` in `index.json`.
