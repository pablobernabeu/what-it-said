import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isImportant } from '../src/history.ts';
import { changedFacts, labelBlockChange } from '../src/labels.ts';
import { diffWords } from '../src/words.ts';
import type { BlockChange, ChangeLabel, TextBlock } from '../src/types.ts';

type Options = Partial<Pick<TextBlock, 'kind' | 'links'>> & { context?: string[]; newLinks?: TextBlock['links'] };
type Case = [name: string, before: string | null, after: string | null, labels: ChangeLabel[], options?: Options];

function change(before: string | null, after: string | null, options: Options = {}): Omit<BlockChange, 'labels'> {
  const { kind = 'paragraph', links, newLinks = links, context = [] } = options;
  const block = (text: string, own: TextBlock['links']): TextBlock => ({ kind, text, ...(own ? { links: own } : {}) });
  const op = before === null ? 'added' : after === null ? 'removed' : 'changed';
  return {
    op,
    context,
    ...(before === null ? {} : { before: block(before, links) }),
    ...(after === null ? {} : { after: block(after, newLinks) }),
    diff: before !== null && after !== null ? diffWords(before, after) : [{ op: op as 'added' | 'removed', text: (before ?? after)! }],
  };
}

function run(cases: Case[]): void {
  for (const [name, before, after, expected, options] of cases) {
    it(name, () => {
      assert.deepEqual(labelBlockChange(change(before, after, options)), expected, JSON.stringify(changedFacts(change(before, after, options))));
    });
  }
}

describe('amounts', () => {
  run([
    ['a weekly rate', 'You’ll get £110.40 a week.', 'You’ll get £114.60 a week.', ['amount']],
    ['a row of a table of rates', 'Daily living part | £73.90 | £110.40', 'Daily living part | £76.70 | £114.60', ['amount'], { kind: 'table-row' }],
    ['a percentage', 'You’ll pay 20% tax on the rest.', 'You’ll pay 22% tax on the rest.', ['amount']],
    ['a savings limit', 'You cannot claim if you have more than £16,000 in savings.', 'You cannot claim if you have more than £18,000 in savings.', ['amount']],
    ['an age', 'You must be aged 16 or over.', 'You must be aged 18 or over.', ['amount']],
    ['hours of work', 'You must work at least 16 hours a week.', 'You must work at least 20 hours a week.', ['amount']],
    ['a distance', 'You can only claim if the school is more than 3 miles away.', 'You can only claim if the school is more than 2 miles away.', ['amount']],
    ['a number of children', 'You’ll get an extra amount for 2 children.', 'You’ll get an extra amount for 3 children.', ['amount']],
    ['a fee in a list', 'the fee is £1,016', 'the fee is £1,042', ['amount'], { kind: 'list-item' }],
    ['the period that an amount covers', 'You can earn up to £196 a week.', 'You can earn up to £196 a month.', ['amount']],
    ['a fee where there was none', 'It’s free to apply.', 'It costs £20 to apply.', ['amount']],
    ['pence', 'You’ll pay 45p a mile.', 'You’ll pay 55p a mile.', ['amount']],
    ['millions', 'Estates worth more than £2 million pay more.', 'Estates worth more than £2.5 million pay more.', ['amount']],
    ['a number of documents in words', 'You must show two documents.', 'You must show three documents.', ['amount']],
  ]);
});

describe('dates, times and periods', () => {
  run([
    ['a deadline in days', 'Reply within 28 days.', 'Reply within 14 days.', ['date']],
    ['days that become working days', 'You’ll hear within 5 days.', 'You’ll hear within 5 working days.', ['date']],
    ['a deadline on a day', 'Send your return by 31 January 2026.', 'Send your return by 31 January 2027.', ['date']],
    ['the hour of a deadline', 'Pay by 5pm on the day.', 'Pay by 11:59pm on the day.', ['date']],
    ['a tax year', 'These are the rates for 2025 to 2026.', 'These are the rates for 2026 to 2027.', ['date']],
    ['how often money is paid', 'It’s usually paid every 4 weeks.', 'It’s usually paid monthly.', ['date']],
    ['a notice period in months', 'Your landlord must give you 2 months’ notice.', 'Your landlord must give you 4 months’ notice.', ['date']],
    ['years of residence', 'You must have lived in the UK for 5 years.', 'You must have lived in the UK for 10 years.', ['date']],
    ['a month', 'The scheme closes in March 2026.', 'The scheme closes in June 2026.', ['date']],
    ['a deadline that is dropped', 'Send the form back within 1 month.', 'Send the form back.', ['date']],
    ['a deadline that is added', 'Tell the council.', 'Tell the council within 21 days.', ['date']],
    ['at once', 'You must tell HMRC immediately.', 'You must tell HMRC.', ['date']],
    ['for how long a visa lasts', 'Your visa lasts for 2 years.', 'Your visa lasts for 18 months.', ['date']],
    ['until and from', 'You can apply until 6 April 2026.', 'You can apply from 6 April 2026.', ['date']],
  ]);
});

describe('obligation words', () => {
  run([
    ['must becomes should', 'You must tell your landlord in writing.', 'You should tell your landlord in writing.', ['obligation']],
    ['should becomes must', 'You should keep your receipts.', 'You must keep your receipts.', ['obligation']],
    ['will becomes may', 'You will get a decision letter.', 'You may get a decision letter.', ['obligation']],
    ['may becomes will, in the short form', 'You may get extra money.', 'You’ll get extra money.', ['obligation']],
    ['may is dropped', 'You may get a refund.', 'You get a refund.', ['obligation']],
    ['can becomes must', 'You can pay online.', 'You must pay online.', ['obligation']],
    ['need to becomes do not need to', 'You need to send your passport.', 'You do not need to send your passport.', ['obligation', 'negation']],
    ['must is dropped from an instruction', 'You must send the form to HMRC.', 'Send the form to HMRC.', ['obligation']],
    ['a new duty', null, 'You must tell the Home Office about changes to your address.', ['obligation']],
    ['a duty is removed', 'Employers must keep records of the checks.', null, ['obligation']],
    ['a new instruction', null, 'Send the original documents and not copies to your local office.', ['obligation', 'negation']],
    ['a new right', null, 'You can ask for a review of the decision.', ['obligation']],
    ['a new item that tells what to send', null, 'send proof of your address', ['obligation'], { kind: 'list-item' }],
    ['what somebody will need', 'You may need a medical certificate.', 'You will need a medical certificate.', ['obligation']],
    ['will have to becomes may have to', 'They’ll have to pay a fine and may be named online by the government.', 'They may have to pay a fine.', ['obligation']],
    ['a new requirement in a sentence of its own', 'Fill in the form.', 'Fill in the form. You’ll need your National Insurance number.', ['obligation']],
    ['will not have to frees from the duty', 'You will have to pay it back.', 'You will not have to pay it back.', ['obligation', 'negation']],
    ['will in its short form is one will', 'Any delay may mean you will have to make a repayment.', 'Any delay may mean you’ll have to make a repayment.', ['wording']],
    ['permitted as a permission', 'Voluntary work is permitted.', null, ['obligation']],
    ['permitted in the name of an activity', null, 'if you are visiting to do a permitted paid engagement', ['condition'], { kind: 'list-item' }],
  ]);
});

describe('rights, entitlements and penalties', () => {
  run([
    ['a right is removed', 'You have the right to free legal advice if you’re questioned at a police station.', null, ['obligation', 'condition']],
    ['a right is gone from a paragraph', 'Ask the court for a form. You have a right to an interpreter.', 'Ask the court for a form.', ['obligation']],
    ['an entitlement is added', null, 'All employees are entitled to 5 days.', ['date', 'obligation']],
    ['an entitlement is taken away', 'You’re entitled to statutory pay.', 'You’re not entitled to statutory pay.', ['negation']],
    ['a penalty is added', 'You must tell HMRC about it.', 'You must tell HMRC about it or pay a penalty.', ['obligation']],
    ['prosecution is dropped', 'You could be fined or prosecuted.', 'You could be fined.', ['obligation']],
    ['a benefit can be lost', 'Tell the office about changes.', 'Tell the office about changes. Your partner might lose their benefits.', ['obligation']],
    ['eligible for entitled', 'You’re entitled to free childcare.', 'You’re eligible for free childcare.', ['wording']],
    ['you can get for entitled', 'You’re entitled to a refund.', 'You can get a refund.', ['wording']],
    ['a fine for a penalty', 'You may get a penalty.', 'You may get a fine.', ['wording']],
    ['the right to work as a thing to prove', 'You must prove your right to work.', 'You must show your right to work.', ['wording']],
    ['another circumstance', 'Tell us if you lose your job.', 'Tell us if you leave your job.', ['wording']],
  ]);
});

describe('headings', () => {
  run([
    ['who can becomes who cannot', 'Who can apply', 'Who cannot apply', ['obligation', 'negation'], { kind: 'part' }],
    ['a new heading that denies', null, 'What you cannot claim for', ['obligation', 'negation'], { kind: 'heading' }],
    ['a new heading that names a case', null, 'If you do not have a passport', ['wording'], { kind: 'heading' }],
    ['can becomes must', 'Documents you can send', 'Documents you must send', ['obligation'], { kind: 'heading' }],
  ]);
});

describe('conditions', () => {
  run([
    ['if becomes unless', 'You’ll pay a charge if you tell us.', 'You’ll pay a charge unless you tell us.', ['condition']],
    ['only is added', 'You can apply by post.', 'You can only apply by post.', ['condition']],
    ['at least becomes up to', 'You must have worked for at least 2 years.', 'You must have worked for up to 2 years.', ['condition']],
    ['before becomes after', 'You must apply before your visa runs out.', 'You must apply after your visa runs out.', ['condition']],
    ['over becomes or over', 'You must be over 18.', 'You must be 18 or over.', ['condition']],
    ['a condition is added', 'You’ll get help with childcare.', 'You’ll get help with childcare if you’re in work.', ['condition']],
    ['a condition is removed', 'You can claim if you live in England.', 'You can claim.', ['condition']],
    ['eligible is dropped', 'Eligible families get 30 hours.', 'Families get 30 hours.', ['condition']],
    ['an item in a list of who can claim', null, 'a British citizen living abroad', ['condition'], { kind: 'list-item', context: ['Eligibility'] }],
    ['an item in a list of what does not count', 'money from selling your home', null, ['condition'], { kind: 'list-item', context: ['Savings', 'What does not count'] }],
    ['a document that is no longer asked for', 'your birth certificate', null, ['condition'], { kind: 'list-item', context: ['Documents you must provide'] }],
    ['except', 'Everyone pays.', 'Everyone pays except students.', ['condition']],
  ]);
});

describe('negation', () => {
  run([
    ['not is added', 'You will be charged.', 'You will not be charged.', ['negation']],
    ['cannot becomes can', 'You cannot appeal.', 'You can appeal.', ['obligation', 'negation']],
    ['no longer', 'You get the family element.', 'You no longer get the family element.', ['negation']],
    ['never', 'HMRC will ask for your password.', 'HMRC will never ask for your password.', ['negation']],
  ]);
});

describe('contact details', () => {
  run([
    ['a telephone number', 'Telephone: 01632 960 433', 'Telephone: 01632 960 644', ['contact'], { kind: 'callout' }],
    ['opening hours', 'Monday to Friday, 8am to 6pm', 'Monday to Friday, 9am to 5pm', ['contact'], { kind: 'callout' }],
    ['a number within a sentence', 'Call HMRC on 01632 960 300.', 'Call HMRC on 01632 960 310.', ['contact']],
    ['an email address', 'Email pensions@example.org to ask.', 'Email retirement@example.org to ask.', ['contact']],
    ['a postcode', 'HM Revenue and Customs, BX9 1AS', 'HM Revenue and Customs, BX9 1AN', ['contact']],
    ['a relay service, although it says if and cannot', null, 'Relay UK (if you cannot hear or speak on the phone): 18001 then 01632 960 433', ['contact'], { kind: 'callout' }],
    ['hours over Christmas', null, 'Monday 21 December 2026 | Open 8am to 6pm', ['contact'], { kind: 'table-row', context: ['Helpline opening times over Christmas and New Year'] }],
    ['call charges', null, 'Find out about call charges', ['contact', 'link'], { kind: 'callout', newLinks: [{ text: 'Find out about call charges', href: '/call-charges' }] }],
  ]);
});

describe('changes that are not important', () => {
  const link = (href: string, text = 'your local council'): TextBlock['links'] => [{ text, href }];
  run([
    ['a link that leads elsewhere', 'Contact your local council.', 'Contact your local council.', ['link'], { links: link('http://local.direct.gov.uk/1'), newLinks: link('/find-local-council') }],
    ['a link with and without its last slash', 'Contact your council now.', 'Contact your council today.', ['wording'], { links: link('https://example.org/a/'), newLinks: link('http://example.org/a') }],
    ['a longer link text', 'Find your council.', 'Find your council.', ['wording'], { links: link('/find', 'council'), newLinks: link('/find', 'your council') }],
    ['spelling', 'You can enrol your childs school online.', 'You can enrol your child’s school online.', ['wording']],
    ['straight and curly apostrophes', "You don't need to apply.", 'You don’t need to apply.', ['wording']],
    ['do not for don’t', 'You don’t need to apply.', 'You do not need to apply.', ['wording']],
    ['have to for need to', 'You have to apply online.', 'You need to apply online.', ['wording']],
    ['punctuation', 'Apply online, by phone or by post.', 'Apply online, by phone, or by post.', ['wording']],
    ['a renamed heading', 'What you will get', 'What you may get', ['wording'], { kind: 'heading' }],
    ['a new heading with a condition', null, 'If you’re under 18', ['wording'], { kind: 'heading' }],
    ['a removed heading with must', 'Documents you must provide', null, ['wording'], { kind: 'heading' }],
    ['another name for the same body', 'Contact the Pension Service.', 'Contact the Pension Centre.', ['wording']],
    ['words for figures', 'You’ll get it in two weeks.', 'You’ll get it in 2 weeks.', ['wording']],
    ['14 days for 2 weeks', 'You’ll get it within 14 days.', 'You’ll get it within 2 weeks.', ['wording']],
    ['12 months for a year', 'It lasts for a year.', 'It lasts for 12 months.', ['wording']],
    ['a comma in an amount', 'You’ll pay £1000.', 'You’ll pay £1,000.', ['wording']],
    ['per cent for %', 'You’ll pay 20 per cent.', 'You’ll pay 20%.', ['wording']],
    ['9am for 9:00am', 'Arrive at 9:00am.', 'Arrive at 9am.', ['wording']],
    ['an amount that moved', 'You’ll get £50 if you claim by 1 May 2026.', 'If you claim by 1 May 2026, you’ll get £50.', ['wording']],
    ['when for if', 'If you apply by phone, have your bank details ready.', 'When you apply by phone, have your bank details ready.', ['wording']],
    ['an instruction without can', 'You can apply online.', 'Apply online.', ['wording']],
    ['you get for you’ll get', 'You’ll get the higher rate.', 'You get the higher rate.', ['wording']],
    ['a new pointer to another page', null, 'Find out how to appeal if you disagree.', ['link', 'wording'], { newLinks: link('/appeal', 'how to appeal') }],
    ['a new pointer with can', null, 'You can also read the guidance on tenancies.', ['wording']],
    ['check if you can', 'Check if you can get help.', 'Find out whether you’re eligible for help.', ['wording']],
    ['valuation band for Council Tax band', 'the valuation band for your home', 'the Council Tax band for your home', ['wording'], { kind: 'list-item' }],
    ['the number of a step', 'Step 2: apply', 'Step 3: apply', ['wording']],
    ['unable to for cannot', 'If you cannot work, tell us.', 'If you are unable to work, tell us.', ['wording']],
    ['a minimum of for at least', 'You must work a minimum of 16 hours a week.', 'You must work at least 16 hours a week.', ['wording']],
    ['the year of an Act', 'This is set out in the Housing Act 1988.', 'This is in the Housing Act 1988.', ['wording']],
  ]);
});

describe('several facts at once', () => {
  run([
    ['an amount and a date', 'You’ll pay £100 if you’re 3 months late.', 'You’ll pay £200 if you’re 6 months late.', ['amount', 'date']],
    ['a removed sentence carries its facts', 'You have 1 month to return it. Contact the enquiry line if you need more time.', 'Contact the enquiry line if you need more time.', ['date']],
    ['a new paragraph with a duty and a deadline', null, 'You must tell the council within 21 days if your income changes.', ['date', 'obligation', 'condition']],
  ]);
});

describe('verbs and nouns that look alike', () => {
  run([
    ['an email address on a list of things to have ready', null, 'email address', ['condition'], { kind: 'list-item' }],
    ['an instruction to email somebody', null, 'Email the council.', ['obligation']],
    ['post as a noun', null, 'post code', ['condition'], { kind: 'list-item' }],
    ['post as a verb', null, 'Post or deliver the letter.', ['obligation']],
  ]);
});

describe('figures that belong to something else', () => {
  run([
    ['a limit and its amount are one fact', null, 'You can get up to £7,335 for the academic year 2026 to 2027.', ['amount', 'date', 'obligation']],
    ['the size of a file', 'Download the plan template (PDF, 0.5MB).', 'Download the plan template (PDF, 0.7MB).', ['wording']],
  ]);
});

describe('importance', () => {
  it('follows from the labels', () => {
    assert.equal(isImportant(['amount']), true);
    assert.equal(isImportant(['link', 'contact', 'wording']), false);
  });

  it('is the same in both directions', () => {
    const pairs = [
      ['You must apply within 28 days.', 'You can apply within 3 months.'],
      ['You’ll get £20 if you’re eligible.', 'You may get £20.'],
    ] as const;
    for (const [a, b] of pairs) assert.deepEqual(labelBlockChange(change(a, b)), labelBlockChange(change(b, a)));
  });

  it('finds nothing but wording when a passage is compared with itself', () => {
    const text = 'You must apply within 28 days if you’re 18 or over. You can call 01632 960 433.';
    assert.deepEqual(changedFacts(change(text, text)), { removed: [], added: [] });
  });
});
