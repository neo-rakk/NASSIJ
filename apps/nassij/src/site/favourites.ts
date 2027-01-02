// A visitor's own selection of the agenda. It stays in their browser: nothing is recorded by the association.
const name = 'nassij-favoris';
const entry = /^[0-9a-f-]{36}$/;
const most = 30;

export function favourites(header: string | undefined) {
  const found = (header ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(name + '='));
  return (found?.slice(name.length + 1).split('.') ?? []).filter((id) => entry.test(id)).slice(0, most);
}

export function toggleFavourite(header: string | undefined, id: string, secure: boolean) {
  const kept = favourites(header);
  const next = kept.includes(id) ? kept.filter((item) => item !== id) : [id, ...kept].slice(0, most);
  return name + '=' + next.join('.') + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (next.length ? 15_552_000 : 0) +
    (secure ? '; Secure' : '');
}
