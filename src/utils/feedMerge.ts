/**
 * Merge a freshly fetched first page into an already-paginated feed:
 * new posts appear at the top, edited posts update in place, deleted
 * first-page posts disappear, and older pages the user scrolled to are
 * preserved instead of being thrown away by the live-refresh poller.
 */
export interface FeedItemLike {
  id: string;
  isPinned?: boolean;
}

export function mergeFirstPage<T extends FeedItemLike>(current: T[], firstPage: T[]): T[] {
  if (current.length === 0) return [...firstPage];
  if (firstPage.length === 0) return [...current];
  const freshById = new Map(firstPage.map((post) => [post.id, post]));
  const currentIds = new Set(current.map((post) => post.id));
  const brandNew = firstPage.filter((post) => !currentIds.has(post.id));
  // Posts that were in the previously loaded range but vanished from the
  // fresh first page were deleted — unless they are older than the fresh
  // page window. The fresh page's oldest non-pinned post marks the window:
  // anything at/after it that is missing was deleted; older items stay.
  const freshNonPinned = firstPage.filter((post) => !post.isPinned);
  const windowOldestId = freshNonPinned[freshNonPinned.length - 1]?.id;
  const windowIdx = windowOldestId ? current.findIndex((post) => post.id === windowOldestId) : -1;

  const kept = current.filter((post, idx) => {
    if (freshById.has(post.id)) return true;
    if (post.isPinned) return false;
    return windowIdx >= 0 && idx > windowIdx;
  });
  const updated = kept.map((post) => freshById.get(post.id) || post);
  const pinnedNew = brandNew.filter((post) => post.isPinned);
  const regularNew = brandNew.filter((post) => !post.isPinned);
  const pinnedKept = updated.filter((post) => post.isPinned);
  const regularKept = updated.filter((post) => !post.isPinned);
  return [...pinnedNew, ...pinnedKept, ...regularNew, ...regularKept];
}
