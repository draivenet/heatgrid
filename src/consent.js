// Google Analytics sets cookies, so people here are asked first: the European Economic Area (with its
// territories that have their own country code), the United Kingdom with its islands, and Switzerland.
const ASK = new Set(('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO '
  + 'AX GF GP MF MQ RE YT GB GG GI IM JE CH').split(' '));

// Unknown places (no country, Tor) are asked too.
export const asksFirst = (country) => !/^[A-Z]{2}$/.test(country || '') || country === 'XX' || ASK.has(country);
