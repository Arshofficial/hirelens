import type { z } from "zod";
import { AppError } from "./errors.js";

/** Zod-parse any input (body, params, query, form fields) into the one typed error format. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new AppError(
      "BAD_REQUEST",
      "Invalid input",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

export async function jsonBody(req: { json: () => Promise<unknown> }): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppError("BAD_REQUEST", "Body must be valid JSON");
  }
}
