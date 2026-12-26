import type { Deps } from '../deps';

interface Indexed {
  owner: string;
  repo: string;
  isPrivate: boolean;
}

/**
 * An index is a copy of the code. For a private repository, check that this person can
 * still read it on GitHub (at most a minute old) before answering from the copy.
 */
export const assertStillReadable = async (
  { cache, github, githubFor }: Deps,
  index: Indexed,
  userId: string
) => {
  if (!index.isPrivate) return;

  const { client, scope } = githubFor ? await githubFor(userId) : { client: github, scope: 'public' };
  const key = `gh:${scope}:${index.owner}/${index.repo}:info`.toLowerCase();
  if (await cache.get(key)) return;
  // Throws "not found" when access has been lost.
  await cache.set(key, await client.getRepo(index.owner, index.repo), 60);
};
