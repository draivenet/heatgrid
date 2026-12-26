// Where a request should have gone, or null when it came to the right address.
// workers.dev and www go to the main address (sign-in only knows one), and http goes to https because browsers mark it as not secure.
export function betterAddress(address, main) {
  const url = new URL(address);
  if (!main) return null;
  if (url.hostname !== main && !url.hostname.endsWith('.workers.dev') && url.hostname !== 'www.' + main) return null;
  if (url.hostname === main && url.protocol === 'https:') return null;
  url.hostname = main;
  url.protocol = 'https:';
  return url.toString();
}
