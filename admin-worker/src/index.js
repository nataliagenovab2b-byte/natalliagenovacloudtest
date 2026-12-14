import { onRequest } from './admin.js';

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/admin/')) return Response.json({ error: 'not_found' }, { status: 404 });
    return onRequest({ request, env }, path.slice('/api/admin/'.length));
  },
};
