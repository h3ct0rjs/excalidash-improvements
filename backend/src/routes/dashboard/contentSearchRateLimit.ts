// Fork: search inside drawings. A request that runs a content scan reads and
// parses up to a few megabytes of JSON, far more than any other list request,
// so those requests get their own limit on top of the general one. It is
// built like the other limiters of the backend (express-rate-limit).
import type { Request, Response } from "express";
import rateLimit, { MemoryStore } from "express-rate-limit";

export const CONTENT_SEARCH_RATE_LIMIT_WINDOW_MS = 60_000;
export const CONTENT_SEARCH_RATE_LIMIT_MAX = 30;
/** `code` of the 429 body, so a client can tell it from the general limit. */
export const CONTENT_SEARCH_RATE_LIMITED_CODE = "CONTENT_SEARCH_RATE_LIMITED";

/**
 * One budget per signed-in user. With authentication off every request acts
 * as the same bootstrap user, so the address is used instead.
 */
export const contentSearchRateLimitKey = (req: Request): string => {
  const user = req.user;
  if (user && user.authCredentialType !== "bootstrap") {
    return `content-search:user:${user.id}`;
  }
  const ip = (req.ip || req.socket?.remoteAddress || "unknown").slice(0, 255);
  return `content-search:ip:${ip}`;
};

export const createContentSearchRateLimiter = (
  options: { windowMs?: number; max?: number } = {},
) => {
  const store = new MemoryStore();
  const limiter = rateLimit({
    windowMs: options.windowMs ?? CONTENT_SEARCH_RATE_LIMIT_WINDOW_MS,
    max: options.max ?? CONTENT_SEARCH_RATE_LIMIT_MAX,
    message: {
      error: "Rate limit exceeded",
      message:
        "Too many searches inside drawings, please try again in a moment",
      code: CONTENT_SEARCH_RATE_LIMITED_CODE,
    },
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false, xForwardedForHeader: false },
    store,
    keyGenerator: (req) => contentSearchRateLimitKey(req as Request),
  });

  return {
    /**
     * Counts one content search for the caller. Resolves to true when it may
     * run; otherwise the 429 has already been sent and it resolves to false.
     * Called from inside the route, after the cache, so a request that does
     * not scan anything is never counted.
     */
    consume: async (req: Request, res: Response): Promise<boolean> => {
      let allowed = false;
      let failure: unknown;
      // The middleware calls `next` when the request is within the limit and
      // answers by itself when it is not.
      await limiter(req, res, (error?: unknown) => {
        if (error) failure = error;
        else allowed = true;
      });
      if (failure) throw failure;
      return allowed;
    },
    /** Forgets what a key has used; for tests. */
    reset: (key: string) => limiter.resetKey(key),
  };
};

export type ContentSearchRateLimiter = ReturnType<
  typeof createContentSearchRateLimiter
>;

/** The limiter the list routes share. */
export const contentSearchRateLimiter = createContentSearchRateLimiter();
