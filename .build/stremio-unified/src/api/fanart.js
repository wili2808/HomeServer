const FANART_API = 'https://webservice.fanart.tv/v3';

export async function getFanartLogo(id, language, apiKey, type = 'movie') {
  if (!apiKey || !id) return null;
  try {
    const res = await fetch(`${FANART_API}/${type === 'movie' ? 'movies' : 'tv'}/${id}?api_key=${apiKey}`);
    if (!res.ok) return null;
    const data = await res.json();
    // Prefer clear (> hdogtlogos), fallback to hdtvlogos
    if (type === 'movie') {
      return data.hdmovielogo?.[0]?.url
        || data.hdmovielogoclear?.new?.url
        || data.hdmovielogoclear?.old?.url
        || data.movielogo?.[0]?.url
        || null;
    }
    return data.hdtvlogo?.[0]?.url
      || data.hdtvlogoclear?.new?.url
      || data.hdtvlogoclear?.old?.url
      || data.tvbanner?.[0]?.url
      || null;
  } catch {
    return null;
  }
}
