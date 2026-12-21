/**
 * Tracks the newest asynchronous request within a UI scope (such as one chat).
 * A stale response must not update a view after the user has switched scope.
 */
export interface CommunityRequestGeneration {
  next(): number;
  current(): number;
  isCurrent(generation: number): boolean;
  updateIfCurrent<T>(generation: number, value: T, update: (value: T) => T): T;
  invalidate(): void;
}

export interface CommunityMessageLike {
  id: string;
  createdAt?: string;
}

export function createCommunityRequestGeneration(): CommunityRequestGeneration {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    current() {
      return current;
    },
    isCurrent(generation) {
      return generation === current;
    },
    updateIfCurrent<T>(generation: number, value: T, update: (value: T) => T) {
      return generation === current ? update(value) : value;
    },
    invalidate() {
      current += 1;
    },
  };
}

export interface KeyedCommunityRequestGeneration {
  next(key: string): number;
  isCurrent(key: string, generation: number): boolean;
  invalidate(key: string): void;
}

/** Tracks independent latest requests for keyed community panels such as post comments. */
export function createKeyedCommunityRequestGeneration(): KeyedCommunityRequestGeneration {
  const scopes = new Map<string, CommunityRequestGeneration>();
  const getScope = (key: string) => {
    let scope = scopes.get(key);
    if (!scope) {
      scope = createCommunityRequestGeneration();
      scopes.set(key, scope);
    }
    return scope;
  };

  return {
    next(key) {
      return getScope(key).next();
    },
    isCurrent(key, generation) {
      return scopes.get(key)?.isCurrent(generation) ?? false;
    },
    invalidate(key) {
      scopes.get(key)?.invalidate();
    },
  };
}

export function prependCommunityMessagesIfCurrent<T extends CommunityMessageLike>(
  scope: CommunityRequestGeneration,
  generation: number,
  current: T[],
  older: T[],
): T[] {
  return scope.updateIfCurrent(generation, current, (messages) => {
    const knownIds = new Set(messages.map((message) => message.id));
    const uniqueOlder = older.filter((message) => {
      if (knownIds.has(message.id)) return false;
      knownIds.add(message.id);
      return true;
    });
    return [...uniqueOlder, ...messages];
  });
}

export function appendCommunityMessageIfCurrent<T extends CommunityMessageLike>(
  scope: CommunityRequestGeneration,
  generation: number,
  current: T[],
  message: T,
): T[] {
  return scope.updateIfCurrent(generation, current, (messages) =>
    messages.some((item) => item.id === message.id) ? messages : [...messages, message]
  );
}

export function mergeLatestCommunityMessagesIfCurrent<T extends CommunityMessageLike & { createdAt: string }>(
  scope: CommunityRequestGeneration,
  generation: number,
  current: T[],
  latest: T[],
): T[] {
  return scope.updateIfCurrent(generation, current, (messages) => {
    const byId = new Map(messages.map((message) => [message.id, message]));
    for (const message of latest) byId.set(message.id, message);
    return [...byId.values()].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
  });
}
