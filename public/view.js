export function readView(search, hash) {
  const query = new URLSearchParams(search),
    params = new URLSearchParams(hash.replace(/^#/, ''));
  const view = params.get('view') || query.get('view');
  return {
    embed: query.get('embed') === '1',
    demo: query.get('demo') === '1',
    view: ['flipbook', 'writeup', 'carrara', 'prompts'].includes(view) ? view : null,
  };
}
