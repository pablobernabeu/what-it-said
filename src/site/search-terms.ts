/**
 * Short forms and everyday terms that advisers type and that the titles on
 * GOV.UK do not use, each with the pages on record that deal with it.
 *
 * Terms are in lower case. When a page leaves `config/pages.json`, it has to
 * leave this list too, and a test says so.
 */
export const SEARCH_TERMS: [terms: string[], paths: string[]][] = [
  // Benefits
  [['uc'], ['/universal-credit', '/health-conditions-disability-universal-credit', '/self-employment-and-universal-credit', '/universal-credit-advance-hardship-payment', '/universal-credit-reviews', '/guidance/move-to-universal-credit-if-you-get-a-migration-notice-letter', '/guidance/universal-credit-money-savings-and-investments']],
  [['lcwra', 'lcw', 'limited capability for work', 'work capability assessment', 'wca'], ['/health-conditions-disability-universal-credit', '/employment-support-allowance', '/guidance/new-style-employment-and-support-allowance']],
  [['managed migration', 'migration notice'], ['/guidance/move-to-universal-credit-if-you-get-a-migration-notice-letter']],
  [['pip', 'daily living', 'mobility component'], ['/pip']],
  [['mr', 'mandatory reconsideration', 'benefit appeal'], ['/mandatory-reconsideration', '/appeal-benefit-decision']],
  [['budgeting advance', 'benefit advance', 'social fund'], ['/universal-credit-advance-hardship-payment', '/budgeting-help-benefits', '/short-term-benefit-advance']],
  [['bedroom tax', 'rent help'], ['/housing-benefit', '/universal-credit']],
  [['widow', 'widower', 'bereavement'], ['/bereavement-support-payment', '/parental-bereavement-pay-leave', '/funeral-payments', '/when-someone-dies']],
  [['terminal illness', 'special rules'], ['/benefits-end-of-life']],
  [['triple lock', 'pension age'], ['/new-state-pension', '/state-pension']],
  // Visas and settlement
  [['ilr', 'settlement', 'leave to remain'], ['/indefinite-leave-to-remain', '/indefinite-leave-to-remain-family', '/indefinite-leave-to-remain-tier-2-t2-skilled-worker-visa', '/long-residence', '/guidance/indefinite-leave-to-remain-in-the-uk-your-rights-and-status']],
  [['brp', 'brc', 'residence permit'], ['/biometric-residence-permits', '/evisa', '/change-circumstances-visa-brp']],
  [['ihs', 'health surcharge'], ['/healthcare-immigration-application', '/apply-immigration-health-surcharge-refund']],
  [['euss', 'pre-settled status', 'settled status'], ['/settled-status-eu-citizens-families', '/family-permit']],
  [['spouse visa', 'partner visa', 'fiance visa', 'appendix fm'], ['/uk-family-visa', '/guidance/immigration-rules/immigration-rules-appendix-fm-family-members', '/marriage-visa']],
  [['tier 2', 'work visa', 'sponsorship', 'cos', 'certificate of sponsorship'], ['/skilled-worker-visa', '/health-care-worker-visa', '/uk-visa-sponsorship-employers', '/guidance/immigration-rules/immigration-rules-appendix-skilled-worker']],
  [['tier 4', 'cas'], ['/student-visa', '/guidance/financial-evidence-for-student-and-child-student-route-applicants']],
  [['naturalisation', 'british passport'], ['/british-citizenship', '/apply-citizenship-indefinite-leave-to-remain', '/apply-citizenship-spouse']],
  [['refugee', 'humanitarian protection'], ['/claim-asylum', '/settlement-refugee-or-humanitarian-protection', '/asylum-support']],
  [['share code'], ['/prove-right-to-work', '/prove-right-to-rent', '/evisa']],
  // Work
  [['ssp', 'sick pay'], ['/statutory-sick-pay', '/employers-sick-pay', '/taking-sick-leave']],
  [['smp', 'maternity pay'], ['/maternity-pay-leave', '/maternity-allowance', '/employee-rights-when-on-leave']],
  [['nmw', 'nlw', 'living wage'], ['/national-minimum-wage-rates', '/minimum-wage-different-types-work', '/guidance/calculating-the-minimum-wage/overview']],
  [['unfair dismissal', 'sacked', 'fired'], ['/dismissal', '/employment-tribunals']],
  [['et', 'acas', 'early conciliation'], ['/employment-tribunals']],
  [['annual leave', 'holiday pay'], ['/holiday-entitlement-rights']],
  [['fit note', 'sick note'], ['/government/publications/the-fit-note-a-guide-for-patients-and-employees/the-fit-note-guidance-for-patients-and-employees', '/taking-sick-leave']],
  // Tax
  [['ni', 'nic', 'nics', 'class 2', 'class 4'], ['/national-insurance', '/self-employed-national-insurance-rates', '/voluntary-national-insurance-contributions', '/national-insurance-rates-letters', '/national-insurance-credits']],
  [['cgt'], ['/capital-gains-tax', '/report-and-pay-your-capital-gains-tax', '/guidance/capital-gains-tax-rates-and-allowances', '/tax-sell-home']],
  [['iht', 'seven year rule'], ['/inheritance-tax', '/paying-inheritance-tax', '/tax-property-money-shares-you-inherit']],
  [['sdlt'], ['/stamp-duty-land-tax']],
  [['hicbc'], ['/child-benefit-tax-charge']],
  [['mtd', 'making tax digital'], ['/guidance/find-out-if-and-when-you-need-to-use-making-tax-digital-for-income-tax', '/self-assessment-tax-returns']],
  [['time to pay'], ['/difficulties-paying-hmrc']],
  [['tax return', 'sa100'], ['/self-assessment-tax-returns', '/register-for-self-assessment', '/pay-self-assessment-tax-bill']],
  // Housing
  [['section 21', 'section 8', 'no-fault eviction', 'no fault eviction', 's21', 's8', 'notice to quit'], ['/private-renting-evictions', '/evicting-tenants', '/guidance/notices-of-possession-served-from-1-may-2026-a-guide-for-tenants-who-are-renting-from-a-private-landlord', '/guidance/repossessing-your-privately-rented-property-after-1-may-2026']],
  [['ast', 'assured shorthold tenancy'], ['/assured-periodic-tenancies-tenants', '/assured-tenancy-agreements-a-guide-for-landlords', '/private-renting']],
  [['hmo', 'house in multiple occupation', 'shared house'], ['/private-renting', '/renting-out-a-property']],
  [['right to rent'], ['/prove-right-to-rent', '/check-tenant-right-to-rent-documents', '/landlord-immigration-check', '/penalties-illegal-renting']],
  [['council tax band'], ['/council-tax', '/challenge-council-tax-band', '/council-tax-appeals']],
  [['council tax support'], ['/apply-council-tax-reduction']],
  [['rent increase', 'rent rise', 'rra', 'renters reform'], ['/private-renting', '/guidance/renters-rights-act-overview-for-tenants', '/assured-periodic-tenancies-tenants']],
  [['dfg'], ['/disabled-facilities-grants']],
  // Students, children, health, courts
  [['dsa'], ['/disabled-students-allowance-dsa']],
  [['lle'], ['/apply-for-student-finance-lifelong-learning-entitlement']],
  [['send', 'ehc plan', 'ehcp'], ['/children-with-special-educational-needs']],
  [['cms', 'csa'], ['/child-maintenance-service', '/how-child-maintenance-is-worked-out', '/unpaid-child-maintenance']],
  [['30 hours', '15 hours'], ['/free-childcare-if-working', '/check-childcare-funding', '/help-with-childcare-costs']],
  [['chc'], ['/government/publications/nhs-continuing-healthcare-and-nhs-funded-nursing-care-public-information-leaflet/public-information-leaflet-nhs-continuing-healthcare-and-nhs-funded-nursing-care--2']],
  [['ppc', 'free prescriptions'], ['/get-a-ppc', '/help-nhs-costs']],
  [['lpa', 'poa'], ['/power-of-attorney', '/become-deputy']],
  [['dro'], ['/guidance/how-to-get-a-debt-relief-order-dro', '/options-for-dealing-with-your-debts']],
  [['iva'], ['/options-for-dealing-with-your-debts']],
  [['ccj', 'small claims'], ['/county-court-judgments-ccj-for-debt', '/make-court-claim-for-money', '/respond-to-court-claim-for-money']],
  [['ex160', 'fee remission'], ['/get-help-with-court-fees']],
  [['pcn', 'parking fine'], ['/parking-tickets']],
  [['foi', 'subject access request', 'sar'], ['/make-a-freedom-of-information-request', '/data-protection']],
];
