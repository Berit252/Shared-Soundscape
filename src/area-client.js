// Only the static Pages build runs without the Node room service.
export const standalone = import.meta.env.MODE === 'pages';
export const get = id => document.getElementById(id);
export const endpoint = path => new URL('./api/' + path, location.href);

export async function request(path, input) {
  const response = await fetch(endpoint(path), {
    ...(input && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
    cache: 'no-store', signal: AbortSignal.timeout(20000)
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw Error('The room server is offline. Start it with npm start.');
  }
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Please try again.');
  return result;
}

export function link(kind, id, address) {
  const url = new URL(location.pathname, location.href);
  url.searchParams.set(kind, id);
  if (address && ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname)) {
    url.hostname = address;
  }
  return url.href;
}

export function node(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}
