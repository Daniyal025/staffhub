declare global {
  namespace Express {
    interface Request {
      /** Query values parsed by the validate middleware (Express 5 makes req.query read-only). */
      validatedQuery?: unknown;
    }
  }
}

export {};
