const API = 'https://api.github.com/repos/nataliagenovab2b-byte/natalliagenovacloudtest';
const BRANCH = 'main';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encode64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function decode64(value) {
  const binary = atob(value.replace(/\s/g, ''));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
const pathUrl = path => path.split('/').map(encodeURIComponent).join('/');

export class GitHubError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export class GitHubRepo {
  constructor(token) { this.token = token; }
  async request(method, path, body, accept = 'application/vnd.github+json') {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'NatalliaGenovaWebsiteAdmin',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 404) throw new GitHubError(404, 'not_found');
    if (response.status === 409 || response.status === 422) throw new GitHubError(409, 'git_conflict');
    if (!response.ok) throw new GitHubError(response.status >= 500 ? 503 : 502, 'github_unavailable');
    if (response.status === 204) return null;
    return response.json();
  }
  async file(path, ref = BRANCH) {
    try {
      const result = await this.request('GET', `/contents/${pathUrl(path)}?ref=${ref}`);
      if (result.type !== 'file' || !result.content || result.encoding !== 'base64') throw new GitHubError(502, 'github_file_unavailable');
      return { sha: result.sha, bytes: decode64(result.content) };
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }
  async exists(path, ref = BRANCH) {
    try { await this.request('GET', `/contents/${pathUrl(path)}?ref=${ref}`); return true; }
    catch (error) { if (error.status === 404) return false; throw error; }
  }
  async raw(path, ref = BRANCH) {
    const response = await fetch(`${API}/contents/${pathUrl(path)}?ref=${ref}`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'NatalliaGenovaWebsiteAdmin',
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new GitHubError(502, 'github_unavailable');
    return new Uint8Array(await response.arrayBuffer());
  }
  async json(path, fallback, ref = BRANCH) {
    const file = await this.file(path, ref);
    if (!file) return { sha: null, data: structuredClone(fallback) };
    try { return { sha: file.sha, data: JSON.parse(decoder.decode(file.bytes)) }; }
    catch { throw new GitHubError(502, 'github_file_invalid'); }
  }
  async put(path, bytes, message, sha = null) {
    return this.request('PUT', `/contents/${pathUrl(path)}`, {
      message, content: encode64(bytes), branch: BRANCH, ...(sha ? { sha } : {}),
    });
  }
  async putJson(path, data, message, sha = null) {
    return this.put(path, encoder.encode(JSON.stringify(data, null, 2) + '\n'), message, sha);
  }
  async head() {
    const { sha, commit } = await this.request('GET', `/commits/${BRANCH}`);
    return { sha, tree: commit.tree.sha };
  }
  async blob(bytes) {
    const blob = await this.request('POST', '/git/blobs', { encoding: 'base64', content: encode64(bytes) });
    return blob.sha;
  }
  async commitFiles(head, entries, message) {
    const tree = await this.request('POST', '/git/trees', {
      base_tree: head.tree,
      tree: entries.map(entry => ({ mode: '100644', type: 'blob', ...entry })),
    });
    const commit = await this.request('POST', '/git/commits', { message, tree: tree.sha, parents: [head.sha] });
    await this.request('PATCH', `/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false });
  }
  async mutateJson(path, fallback, update, message) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { sha, data } = await this.json(path, fallback);
      const result = await update(data);
      if (result === false) return false;
      try { await this.putJson(path, data, message, sha); return result; }
      catch (error) { if (error.code !== 'git_conflict' || attempt === 2) throw error; }
    }
  }
  async delete(path, message, sha) {
    return this.request('DELETE', `/contents/${pathUrl(path)}`, { message, sha, branch: BRANCH });
  }
  async list(prefix) {
    const result = await this.request('GET', `/git/trees/${BRANCH}?recursive=1`);
    if (result.truncated) throw new GitHubError(503, 'github_tree_truncated');
    return result.tree.filter(item => item.type === 'blob' && item.path.startsWith(prefix)).map(item => item.path);
  }
}
