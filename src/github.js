import { b64_to_utf8, utf8_to_b64 } from './utils';

const contentsUrl = ({ owner, repo }, path) => `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
const authHeader = ({ token }) => ({ 'Authorization': `token ${token}` });

const toError = async (res) => {
    if (res.status === 401) return new Error('GitHub token er ugyldig eller udløbet. Opdater den i Indstillinger.');
    if (res.status === 404) return new Error('Repository eller fil blev ikke fundet. Tjek Indstillinger.');
    const body = await res.json().catch(() => ({}));
    return new Error(`HTTP ${res.status}: ${body.message || 'Ukendt fejl'}`);
};

/** Returns { text, sha }, or null if an optional file doesn't exist. */
export const readFile = async (config, path, { optional = false } = {}) => {
    const res = await fetch(contentsUrl(config, path), { headers: authHeader(config), cache: 'no-store' });
    if (optional && res.status === 404) return null;
    if (!res.ok) throw await toError(res);
    const json = await res.json();
    return { text: b64_to_utf8(json.content), sha: json.sha };
};

/** Returns the new sha, or null if the file has changed since `sha`. */
export const writeFile = async (config, path, text, sha) => {
    const res = await fetch(contentsUrl(config, path), {
        method: 'PUT',
        headers: { ...authHeader(config), 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Update', content: utf8_to_b64(text), ...(sha ? { sha } : {}) })
    });
    if (res.status === 409 || res.status === 422) return null;
    if (!res.ok) throw await toError(res);
    return (await res.json()).content.sha;
};
