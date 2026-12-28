/**
 * Currencies as spending limits read them: the codes of ISO 4217 and the number of decimals it gives each (its minor
 * unit). Both are stated here, from ISO's list of current currencies and funds (list one, published 2026-09-17), and
 * not asked of the runtime's `Intl`, whose codes differ between runtimes and whose decimals differ from ISO's for some
 * currencies. A code ISO has withdrawn is not on the list.
 */

/** The currencies ISO 4217 gives no decimals. */
const NONE: ReadonlySet<string> = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'UYI',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);
/** Three decimals. */
const THREE: ReadonlySet<string> = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
/** Four. */
const FOUR: ReadonlySet<string> = new Set(['CLF', 'UYW']);

/** Every code on the list. */
const CODES: ReadonlySet<string> = new Set(
  [
    'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD',
    'CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP',
    'GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR',
    'KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN',
    'MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD',
    'SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX',
    'USD USN UYI UYU UYW UZS VED VES VND VUV WST XAD XAF XAG XAU XBA XBB XBC XBD XCD XCG XDR XOF XPD',
    'XPF XPT XSU XTS XUA XXX YER ZAR ZMW ZWG',
  ]
    .join(' ')
    .split(' ')
);

export const isCurrencyCode = (code: string): boolean => CODES.has(code);

export const currencyDecimals = (code: string): number =>
  NONE.has(code) ? 0 : THREE.has(code) ? 3 : FOUR.has(code) ? 4 : 2;

/** How many decimals the decimal text of `value` has: of the shortest text that reads back as the same number. */
function decimalsOfText(value: number): number {
  const [, fraction = '', exponent = '0'] =
    /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value)) ?? [];
  return Math.max(0, fraction.length - Number(exponent));
}

/** Whether `amount` has no more decimals than the currency has. */
export const fitsCurrency = (amount: number, code: string): boolean =>
  decimalsOfText(amount) <= currencyDecimals(code);
