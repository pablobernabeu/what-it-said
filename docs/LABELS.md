# Labels: rules and check

Each changed passage carries one or more of eight labels. They decide whether a change is shown straight away or only with the switch for minor edits, so the site says how far they can be trusted.

## The rules

`src/passage-facts.ts` reads the facts of a passage: amounts, dates and periods, words of duty and permission, conditions, negations and contact details. It starts from the facts that the StillSays engine finds (version 0.2.0, copied into `vendor/stillsays-engine`) and adds what government guidance needs, such as 'every 4 weeks', 'a month' after an amount, opening hours and instructions ('Send the form'). Rights, entitlements and penalties count as duties: 'the right to', 'entitled to', 'you could be fined', 'you'll lose your deposit'. 'You may have to pay' is read as a softer duty than 'you have to pay'. 'You will not have to pay' frees from the duty, as 'you do not have to pay' does. 'Cannot' is 'can' with a 'not', and 'unable to' and 'prohibited' give no word of duty at all. 'Permitted' and 'allowed' alone count as 'can', except in the name of a thing, as in 'a permitted paid engagement'.

`src/labels.ts` compares the facts before and after. It pairs the sentences of the two wordings by likeness and keeps the facts that one side has and the other has not. These rules follow from that.

- A fact that moved within the passage is no change. Neither are two ways of writing the same fact, such as '2 weeks' and '14 days', or 'entitled to' and 'can get'.
- In a sentence that was only edited, 'can', 'cannot' and 'will' count when they replace each other or another word of duty. In a sentence that is new or gone, they always count.
- A heading counts where a figure in it gives way to another figure, where 'must', 'should', 'can' or 'cannot' gives way to another of them, and where it denies something, as in 'Who cannot apply'. 'If you're under 18' as a new heading announces a rule that stands below it, and the passages below carry their own labels.

An item that was added to a list or removed from it counts as a condition when the sentence that introduces the list sets a requirement or a case: 'You'll need:', 'You can apply if you:', 'one of the following:'. Without such a sentence, the heading decides, as 'Eligibility' or 'Documents you'll need' does. Items under a sentence that points to advice or information ('You can get help from:') do not count, and neither does an item that is only a link under a sentence that offers a choice ('You can:').

A passage that stands in another place but says the same is shown once, as moved. It changes nothing unless the heading or the introducing sentence above it differs from the old one in a negation or in 'must', 'should', 'can' or 'cannot'. For a list item or a sentence that names no case of its own, a difference in a condition ('if', 'unless', 'only', 'except') counts too. Then the passage gets the label of that difference: 'students' that moved from under 'You can claim if:' to under 'You cannot claim if:' is a negation. A change that consists only of moves without such a difference is minor. Passages that moved together with their heading count as one move.

An added or removed passage whose text still stands unchanged elsewhere in the other wording is marked as such, so that nobody reads 'removed' as gone from the page.

A passage with none of these facts gets the label 'link' if an address changed, and 'wording' otherwise. Amount, date, duty, condition and negation make a change more than a minor edit.

## The check against a reading

The labels against which the rules were checked were not given by a person. A language model, Claude Opus 5.5 (`claude-opus-5-5`, made by Anthropic, at effort 'xhigh'), read three random samples of real changes and labelled each passage. Each time it wrote its labels down before it was shown what the rules said. The same model had also written the rules, so it may share their blind spots. No person has checked these labels yet. Until somebody has, the figures say how far the rules agree with one careful reading, and not how often they are right.

For each passage the reader also answered one question: does it alter what somebody must do, pay or receive, or by when?

The first sample had 95 passages, drawn on 16 December 2026 while the record held few changes. It showed where the rules were weak, and they were corrected with it.

The second sample had 100 passages, drawn at random on 16 December 2026 from 5,917. Some faults found with it were corrected, and the rules on moves and lists were written while it was at hand, so it flatters today's rules too. As the rules stood when it was drawn, 59 of the 65 passages that they called more than a minor edit were so in the reading (91%), and they found 59 of the 62 that were due (95%).

The third sample has 100 passages, drawn at random on 17 December 2026 from the 6,307 changed passages of the rebuilt record. The passages of the first two samples and the changes of two pages that had been read while the rules were written were left out, which left 5,993. All 100 labels were written down before the labels of the rules were looked at, and nothing was corrected with this sample. The rules have since moved to version 0.2.0 of the StillSays engine, and they still give every passage of the sample the labels that they gave when it was drawn. These are the figures on the methods page. The range in brackets is the 95% interval after Wilson.

| Label | Labels of the rules that the reader gave too | Labels of the reader that the rules gave too |
|---|---|---|
| More than a minor edit | 56 of 65: 86% (76 to 93%) | 56 of 60: 93% (84 to 97%) |
| Amount | 13 of 14: 93% (69 to 99%) | 13 of 15: 87% (62 to 96%) |
| Date or period | 11 of 11: 100% (74 to 100%) | 11 of 15: 73% (48 to 89%) |
| Duty or option | 23 of 28: 82% (64 to 92%) | 23 of 30: 77% (59 to 88%) |
| Condition | 27 of 33: 82% (66 to 91%) | 27 of 41: 66% (51 to 78%) |
| Negation | 5 of 6: 83% (44 to 97%) | 5 of 6: 83% (44 to 97%) |
| Contact details | 3 of 3: 100% (44 to 100%) | 3 of 6: 50% (19 to 81%) |
| Link | 16 of 16: 100% (81 to 100%) | 16 of 16: 100% (81 to 100%) |
| Wording | 17 of 31: 55% (38 to 71%) | 17 of 20: 85% (64 to 95%) |

The rules give 'wording' beside 'link' when the text changed with the address, and to headings that name a case, which the reader labelled as conditions. That explains most of the low figure for wording. It does not change whether a passage counts as more than a minor edit, since headings of that kind were not judged so by the reader either.

## Limits of the figures

The figures should be read with five limits in mind.

- The same language model judged every passage, and it had written the rules. A person, or a second reader, would have decided some cases differently, above all whether a new sentence of general advice alters what somebody must do.
- The rules on moves and lists were written with examples from the whole record, so a few passages of the third sample may have been seen before.
- The samples count passages and not pages. A page that was rewritten as a whole has more passages in them than a page with one new amount.
- Most earlier wordings come from copies that Common Crawl made, weeks or months apart. Daily changes are smaller and may be easier or harder to label.
- Where a label is rare, as contact details and negations are, its interval is wide and the percentage says little.

## Known mistakes

Called more than a minor edit without need, in the third sample:

- A sentence that only opens a list: 'You can:' or 'Depending on your circumstances, you may be asked about:'.
- A notice that had lapsed and was taken down: 'The Warm Home Discount Scheme will reopen at the end of October 2025'.
- A pointer that went: 'Sign into your UKVI account to access your eVisa', or 'Check if you're eligible for the discount for winter 2026 to 2027'.
- A sentence that moved from under 'If you want to opt out' to under 'How to opt out'. The heading lost its 'if' but not its sense.
- 'After the age of 16' read as an amount, and 'You can check: if you have an ETA' read as a condition.

Missed as more than a minor edit:

- A wider area or a narrower group of people named inside a sentence that otherwise stays the same: 'the UK, Jersey, Guernsey or the Isle of Man' where it said 'the UK'.
- A new heading that is itself a step or a requirement: 'Apply to register the written notice', 'Applying for permission after 6 years'.
- A title of a part that now gives an amount: '15 hours free childcare'.
- A thing added to a duty without any word of duty: 'business assets or cryptoassets' where it said 'or business assets'.

Found in the published record outside the samples, on 17 December 2026:

- Figures in a postal address read as amounts. The change of /life-in-the-uk-test of 13 November 2025 is called more than a minor edit only because a new address gives '2nd Floor' and '64 Broadway'. 'Freepost DWP PIP 7' on /claim-benefits-abroad is read as an amount too.
- 'You can also appoint' becoming 'You can no longer appoint' on /uk-visa-sponsorship-employers is labelled as a change of duty or option but not of negation. The change is still called more than a minor edit.
- A sentence that only moved under a heading that lost a 'without' is labelled as a negation: on /after-a-death on 16 December 2026, 'This guide is also available in Welsh (Cymraeg).'

## The files

`docs/labels-sample.json` holds the third sample with the text before and after, the labels of the reader (`reader`, `readerImportant`), a short note that the reader wrote down about each passage (`readerNote`), and the labels of the rules on the day it was drawn (`rules`). `docs/labels-sample-second.json` and `docs/labels-sample-first.json` hold the earlier samples in the same form, without notes. Each file names its reader and says how it was drawn. This prints the table again, for the rules of that day and for those of today:

```
node src/site/label-check.ts
```

`test/labels.test.ts` has more than 100 made-up edits in the manner of GOV.UK with the labels that they must get.
