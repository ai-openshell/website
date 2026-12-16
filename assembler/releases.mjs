// SPDX-License-Identifier: Apache-2.0

// The release tags a source publishes, from its `releases` rule in sources.yml.
//
//   releases: { since: v0.1.10, keep: 5, skip: [v0.1.11] }
//
// Every stable release tag (vX.Y.Z or X.Y.Z; -pre.N, -rc.N and other suffixes
// are not releases) at or after `since` is published, newest first, except the
// tags in `skip`. `keep` (optional) publishes only that many of the newest.
// The tags are listed with `git ls-remote` on every build, so a new release
// goes live on the next build without a change to this repo.
import { listTags } from './fetch.mjs';

/** [major, minor, patch] for a stable release tag or name, else null. */
export function parseRelease(tag) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag);
  return m ? m.slice(1).map(Number) : null;
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Throws if `rule` is not a valid `releases` rule. */
export function checkRule(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error('must be a map with `since`');
  const unknown = Object.keys(rule).filter((k) => !['since', 'keep', 'skip'].includes(k));
  if (unknown.length) throw new Error(`unknown key(s): ${unknown.join(', ')}`);
  if (!parseRelease(String(rule.since ?? '')))
    throw new Error(`since: ${JSON.stringify(rule.since)} is not a vX.Y.Z tag`);
  if (rule.keep !== undefined && !(Number.isInteger(rule.keep) && rule.keep > 0))
    throw new Error(`keep: ${JSON.stringify(rule.keep)} is not a positive integer`);
  if (rule.skip !== undefined && !(Array.isArray(rule.skip) && rule.skip.every((t) => typeof t === 'string')))
    throw new Error('skip: must be a list of tags');
}

/** The versions (`{ name, ref }`, newest first) that `rule` selects from `tags`. */
export function selectReleases(tags, rule) {
  checkRule(rule);
  const since = parseRelease(String(rule.since));
  const skip = new Set(rule.skip ?? []);
  const seen = new Set();
  const picked = tags
    .map((tag) => ({ tag, v: parseRelease(tag) }))
    .filter(({ tag, v }) => v && !skip.has(tag) && compare(v, since) >= 0)
    // v1.2.3 and 1.2.3 are the same release; keep the v tag.
    .sort((a, b) => compare(b.v, a.v) || (a.tag.startsWith('v') ? -1 : 1))
    .filter(({ v }) => {
      const key = v.join('.');
      return !seen.has(key) && seen.add(key);
    })
    .map(({ tag, v }) => ({ name: v.join('.'), ref: tag }));
  return rule.keep ? picked.slice(0, rule.keep) : picked;
}

/**
 * A source's versions: the tags its `releases` rule selects, plus the entries
 * listed in `versions`, which win on the same name. Releases are ordered
 * newest first; listed versions that aren't vX.Y.Z keep their order after them.
 */
export async function versionsOf(src) {
  const listed = src.versions ?? [];
  if (!src.releases) return listed;
  const nameOf = (v) => String(v.name ?? v.ref.replace(/^v/, ''));
  const names = new Set(listed.map(nameOf));
  const found = selectReleases(await listTags(src.repo), src.releases).filter((r) => !names.has(r.name));
  const all = [...listed, ...found];
  const semver = all.filter((v) => parseRelease(nameOf(v)));
  const other = all.filter((v) => !parseRelease(nameOf(v)));
  semver.sort((a, b) => compare(parseRelease(nameOf(b)), parseRelease(nameOf(a))));
  return [...semver, ...other];
}
